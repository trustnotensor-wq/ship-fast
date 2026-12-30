import { afterAll, beforeAll, expect, mock, test } from 'bun:test'
import type { ComponentProps, ReactNode } from 'react'
import { JSDOM } from 'jsdom'
import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { getPreviewIdentityKey } from '@/features/dashboard/lib/preview-identity-key'

// The dashboard mounts the preview through PreviewSurface; its React `key`
// decides whether an AI edit (previewVersion bump) tears the iframe down.
// This renders the real PreviewSurface -> SessionGeneratedPreview ->
// GeneratedModulePreview chain and drives the edit flow: v1 shown, scrolled,
// edit lands (new source + key inputs, as Dashboard computes them), v2 swaps in.

void mock.module('@/features/billing/components/ShipFastPreviewBadge', () => ({
  ShipFastPreviewBadge: () => null,
  default: () => null,
}))

const { PreviewSurface } =
  await import('@/features/dashboard/components/PreviewSurface')

// The preview resolves its document URL through TanStack Query; the app always
// provides a QueryClient via the router (src/router.tsx).
const withQueryClient = () => {
  const client = new QueryClient()
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const g = globalThis as Record<string, unknown>
const saved: Record<string, unknown> = {}
const KEYS = [
  'window',
  'document',
  'navigator',
  'fetch',
  'HTMLElement',
  'HTMLIFrameElement',
  'MutationObserver',
  'localStorage',
  'Node',
  'getComputedStyle',
]

beforeAll(() => {
  for (const key of KEYS) saved[key] = g[key]
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.HTMLElement = dom.window.HTMLElement
  g.HTMLIFrameElement = dom.window.HTMLIFrameElement
  g.MutationObserver = dom.window.MutationObserver
  g.localStorage = dom.window.localStorage
  g.Node = dom.window.Node
  g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window)
  g.IS_REACT_ACT_ENVIRONMENT = true
  g.fetch = (_input: unknown, init?: { body?: string }) => {
    const label = /<main>(.*?)<\/main>/.exec(init?.body ?? '')?.[1] ?? 'x'
    return Promise.resolve(
      new Response(JSON.stringify({ url: `/api/preview-doc/${label}` }), {
        status: 200,
      }),
    )
  }
})

afterAll(async () => {
  // Let React's scheduler drain while `window` still exists.
  await new Promise((resolve) => setTimeout(resolve, 50))
  for (const key of KEYS) g[key] = saved[key]
})

const htmlDoc = (label: string) =>
  `<!doctype html><html><head><title>${label}</title></head><body><main>${label}</main></body></html>`

type Props = ComponentProps<typeof PreviewSurface>

const surfaceProps = (source: string, previewIdentityKey: string): Props => ({
  effectivePreviewSource: source,
  previewIdentityKey,
  homeModule: { source } as Props['homeModule'],
  clonePageNav: { isClone: false },
  commerceConfig: null,
  siteSpecJson: null,
  prompt: 'bakery',
  selectedBrandLogo: null,
  imageOverrides: {},
  styleOverrides: [],
  textOverrides: [],
  isDark: false,
  themeStyles: null,
  deviceMode: 'desktop',
  editMode: false,
  sessionId: 's1',
  preferredLanguage: 'en',
  activeSessionId: 's1',
  resolvedSessionId: 's1',
  onPreviewSelect: () => undefined,
  onTextChange: () => undefined,
  onImageChange: () => undefined,
  onElementActivate: () => undefined,
  onCommitText: () => undefined,
  onSectionSelect: () => undefined,
  onPreviewReady: () => undefined,
  onEditContextChange: () => undefined,
  isPreviewRenderable: true,
  onCrashedSourceSet: () => undefined,
})

const frames = (container: HTMLElement) =>
  [
    ...container.querySelectorAll('iframe[data-inline-edit-bridge-id]'),
  ] as HTMLIFrameElement[]

const message = (data: Record<string, unknown>, source: Window | null) =>
  new dom.window.MessageEvent('message', { data, source })

test('identity key ignores previewVersion', () => {
  // Dashboard derives it from session/page/locale only; there is no version
  // input, so a bump cannot change it.
  expect(getPreviewIdentityKey('s1', 'home', 'en')).toBe(
    getPreviewIdentityKey('s1', 'home', 'en'),
  )
  expect(getPreviewIdentityKey('s1', 'home', 'en')).not.toBe(
    getPreviewIdentityKey('s1', 'shop', 'en'),
  )
})

test('AI edit (previewVersion bump) keeps the iframe mounted and swaps in place', async () => {
  const identity = getPreviewIdentityKey('s1', 'home', 'en')
  const view = render(
    <PreviewSurface {...surfaceProps(htmlDoc('v1'), identity)} />,
    { wrapper: withQueryClient() },
  )
  await waitFor(() => expect(frames(view.container).length).toBe(1))
  const original = frames(view.container)[0]!
  expect(original.getAttribute('src')).toBe('/api/preview-doc/v1')
  const bridgeId = original.getAttribute('data-inline-edit-bridge-id')

  // User scrolls to the footer.
  act(() => {
    dom.window.dispatchEvent(
      message(
        { bridgeId, type: 'ship-fast-preview-scroll', x: 0, y: 664 },
        original.contentWindow,
      ),
    )
  })

  // Edit lands: previewVersion 3 -> 4 gives new source, same surface identity.
  view.rerender(<PreviewSurface {...surfaceProps(htmlDoc('v2'), identity)} />)
  await waitFor(() => expect(frames(view.container).length).toBe(2))
  // The visible iframe is the SAME node the user was scrolling: never torn down.
  expect(frames(view.container)[0]).toBe(original)
  expect(original.isConnected).toBe(true)
  expect(original.getAttribute('src')).toBe('/api/preview-doc/v1')

  const pending = frames(view.container)[1]!
  expect(pending.getAttribute('src')).toBe('/api/preview-doc/v2')
  const sent: Array<Record<string, unknown>> = []
  Object.defineProperty(pending.contentWindow!, 'postMessage', {
    configurable: true,
    value: (data: Record<string, unknown>) => sent.push(data),
  })
  // Last pushed report is stale (664); the visible frame answers the live
  // read with where the user actually is (1487).
  Object.defineProperty(original.contentWindow!, 'postMessage', {
    configurable: true,
    value: (data: Record<string, unknown>) => {
      if (data.type !== 'ship-fast-preview-get-scroll') return
      dom.window.dispatchEvent(
        message(
          {
            bridgeId,
            type: 'ship-fast-preview-scroll',
            x: 0,
            y: 1487,
            requestId: data.requestId,
          },
          original.contentWindow,
        ),
      )
    },
  })
  act(() => {
    pending.dispatchEvent(new dom.window.Event('load'))
  })
  await waitFor(() =>
    expect(
      sent.find((m) => m.type === 'ship-fast-preview-restore-scroll')?.y,
    ).toBe(1487),
  )

  act(() => {
    dom.window.dispatchEvent(
      message(
        { bridgeId, type: 'ship-fast-preview-scroll-restored', x: 0, y: 1487 },
        pending.contentWindow,
      ),
    )
  })
  await waitFor(() => expect(frames(view.container).length).toBe(1))
  expect(frames(view.container)[0]).toBe(pending)
  expect(original.isConnected).toBe(false)
})

test('negative control: a version-bearing key (the old behavior) remounts the iframe', async () => {
  const view = render(
    <PreviewSurface
      {...surfaceProps(
        htmlDoc('v1'),
        `3:${getPreviewIdentityKey('s1', 'home', 'en')}`,
      )}
    />,
    { wrapper: withQueryClient() },
  )
  await waitFor(() => expect(frames(view.container).length).toBe(1))
  const original = frames(view.container)[0]!
  view.rerender(
    <PreviewSurface
      {...surfaceProps(
        htmlDoc('v2'),
        `4:${getPreviewIdentityKey('s1', 'home', 'en')}`,
      )}
    />,
  )
  await waitFor(() => expect(original.isConnected).toBe(false))
})
