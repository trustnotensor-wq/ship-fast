import { afterAll, beforeAll, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { usePreviewDocumentUrl } from '@/features/generation/hooks/usePreviewDocumentUrl'
import {
  emptyPreviewStorage,
  previewDocumentQueryKey,
  type PreviewDocumentInput,
} from '@/features/generation/lib/preview-document-query'

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
})
const g = globalThis as Record<string, unknown>
const saved: Record<string, unknown> = {}

beforeAll(() => {
  for (const key of ['window', 'document', 'navigator', 'fetch'])
    saved[key] = g[key]
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  for (const key of Object.keys(saved)) g[key] = saved[key]
})

const docResponse = (body: string) =>
  new Response(JSON.stringify({ url: `/api/preview-doc/${body}` }), {
    status: 200,
  })

const input = (
  previewSource: string,
  storage = emptyPreviewStorage('bridge'),
): PreviewDocumentInput => ({ previewSource, bridgeId: 'bridge', storage })

// The "built" document is just the source, so POST bodies name the version.
const buildHtml = (value: PreviewDocumentInput) => value.previewSource

const renderWithClient = (
  initial: PreviewDocumentInput | null,
  queryClient = new QueryClient(),
) =>
  renderHook(
    ({ doc }: { doc: PreviewDocumentInput | null }) =>
      usePreviewDocumentUrl(doc, buildHtml),
    {
      initialProps: { doc: initial },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  )

test('keeps the previous url while the next document registers, then swaps', async () => {
  const release: Array<() => void> = []
  g.fetch = (_input: unknown, init?: { body?: string }) =>
    new Promise<Response>((resolve) => {
      const body = init?.body ?? ''
      release.push(() => resolve(docResponse(body)))
    })

  const { result, rerender } = renderWithClient(input('v1'))
  expect(result.current.url).toBeNull()
  await waitFor(() => expect(release.length).toBe(1))
  release.shift()!()
  await waitFor(() => expect(result.current.url).toBe('/api/preview-doc/v1'))

  rerender({ doc: input('v2') })
  // v2 registration is still in flight: v1 must stay mounted.
  expect(result.current.url).toBe('/api/preview-doc/v1')
  await waitFor(() => expect(release.length).toBe(1))
  release.shift()!()
  await waitFor(() => expect(result.current.url).toBe('/api/preview-doc/v2'))
})

test('clears the url when the document goes away', async () => {
  g.fetch = (_input: unknown, init?: { body?: string }) =>
    Promise.resolve(docResponse(init?.body ?? ''))
  const { result, rerender } = renderWithClient(input('v1'))
  await waitFor(() => expect(result.current.url).toBe('/api/preview-doc/v1'))
  rerender({ doc: null })
  expect(result.current.url).toBeNull()
})

test('reuses a server-registered document without building or POSTing', async () => {
  let posts = 0
  g.fetch = () => {
    posts += 1
    return Promise.resolve(docResponse('client'))
  }
  const queryClient = new QueryClient()
  queryClient.setQueryData(
    previewDocumentQueryKey(input('ssr')),
    '/api/preview-doc/from-server',
  )
  const { result } = renderWithClient(input('ssr'), queryClient)
  expect(result.current.url).toBe('/api/preview-doc/from-server')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(posts).toBe(0)
})

test('hydrates on the server document, then swaps to this tab’s restored-storage document', async () => {
  g.fetch = (_input: unknown, init?: { body?: string }) =>
    Promise.resolve(docResponse(`${init?.body ?? ''}-with-storage`))
  const queryClient = new QueryClient()
  queryClient.setQueryData(
    previewDocumentQueryKey(input('ssr')),
    '/api/preview-doc/from-server',
  )
  const restored = input('ssr', {
    bridgeId: 'bridge',
    localStorage: { cart: '[1]' },
    sessionStorage: {},
  })
  const { result } = renderWithClient(restored, queryClient)
  // First render must match the server markup.
  expect(result.current.url).toBe('/api/preview-doc/from-server')
  await waitFor(() =>
    expect(result.current.url).toBe('/api/preview-doc/ssr-with-storage'),
  )
})

test('a server document serves the pending frame and only its own source, never a later one', async () => {
  const posts: string[] = []
  g.fetch = (_input: unknown, init?: { body?: string }) => {
    posts.push(init?.body ?? '')
    return Promise.resolve(docResponse(init?.body ?? ''))
  }
  const serverUrl = '/api/site-doc/site'
  const queryClient = new QueryClient()
  const { result, rerender } = renderHook(
    ({ doc }: { doc: PreviewDocumentInput | null }) =>
      usePreviewDocumentUrl(doc, buildHtml, serverUrl),
    {
      initialProps: { doc: null as PreviewDocumentInput | null },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  )
  // Source not in the browser yet: the frame shows the server document.
  expect(result.current.url).toBe(serverUrl)

  // The first source is the one the server document was built from: adopted.
  rerender({ doc: input('home') })
  expect(result.current.url).toBe(serverUrl)
  await waitFor(() =>
    expect(
      queryClient.getQueryData(previewDocumentQueryKey(input('home'))),
    ).toBe(serverUrl),
  )
  expect(posts).toEqual([])

  // A later source (subpage, edit) registers its own document.
  rerender({ doc: input('about') })
  await waitFor(() => expect(result.current.url).toBe('/api/preview-doc/about'))
  expect(posts).toEqual(['about'])
})
