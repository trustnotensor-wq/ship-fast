import { afterAll, beforeAll, expect, mock, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

// The badge needs a Convex client; it is irrelevant to frame swapping.
void mock.module('@/features/billing/components/ShipFastPreviewBadge', () => ({
  ShipFastPreviewBadge: () => null,
  default: () => null,
}))

const { GeneratedModulePreview } =
  await import('@/features/generation/components/GeneratedModulePreview')

// Version swap, driven end to end through the real component + hooks:
// the old frame must stay visible (and mounted) while the new document loads
// hidden; the new frame gets the user's scroll offset and replaces the old one
// only after it acknowledges the restore.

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
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'DOMRect',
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
})

afterAll(() => {
  for (const key of KEYS) g[key] = saved[key]
})

const htmlDoc = (label: string) =>
  `<!doctype html><html><head><title>${label}</title></head><body><main>${label}</main></body></html>`

test('keeps the old frame until the new one restores scroll, then swaps', async () => {
  g.fetch = (_input: unknown, init?: { body?: string }) => {
    const label = /<main>(.*?)<\/main>/.exec(init?.body ?? '')?.[1] ?? 'x'
    return Promise.resolve(
      new Response(JSON.stringify({ url: `/api/preview-doc/${label}` }), {
        status: 200,
      }),
    )
  }

  const view = render(
    <GeneratedModulePreview source={htmlDoc('v1')} sessionId="s1" />,
    { wrapper: withQueryClient() },
  )
  const frames = () =>
    [...view.container.querySelectorAll('iframe')] as HTMLIFrameElement[]
  await waitFor(() => expect(frames().length).toBe(1))
  expect(frames()[0]?.getAttribute('src')).toBe('/api/preview-doc/v1')
  const first = frames()[0]!

  view.rerender(
    <GeneratedModulePreview source={htmlDoc('v2')} sessionId="s1" />,
  )
  await waitFor(() => expect(frames().length).toBe(2))

  // Old stays visible and mounted; the new one is hidden behind it.
  const [active, pending] = frames()
  expect(active).toBe(first)
  expect(active?.getAttribute('src')).toBe('/api/preview-doc/v1')
  expect(active?.getAttribute('data-preview-frame')).toBe('active')
  expect(pending?.getAttribute('src')).toBe('/api/preview-doc/v2')
  expect(pending?.getAttribute('data-preview-frame')).toBe('pending')
  expect(pending?.className).toContain('invisible')
  expect(active?.className).not.toContain('invisible')

  // Capture what the dashboard tells the new frame once it loads.
  const sent: Array<Record<string, unknown>> = []
  const pendingWin = pending!.contentWindow as Window
  Object.defineProperty(pendingWin, 'postMessage', {
    configurable: true,
    value: (data: Record<string, unknown>) => sent.push(data),
  })
  const bridgeId = pending!.getAttribute('data-inline-edit-bridge-id')

  // The visible frame reports the user's scroll position.
  const activeWin = active!.contentWindow as Window
  act(() => {
    dom.window.dispatchEvent(
      new dom.window.MessageEvent('message', {
        data: { bridgeId, type: 'ship-fast-preview-scroll', x: 0, y: 664 },
        source: activeWin,
      }),
    )
  })

  // The last pushed report (664) is stale. The visible frame's LIVE offset is
  // 1840: the swap must ask for it instead of trusting the pushed value.
  Object.defineProperty(activeWin, 'postMessage', {
    configurable: true,
    value: (data: Record<string, unknown>) => {
      if (data.type !== 'ship-fast-preview-get-scroll') return
      dom.window.dispatchEvent(
        new dom.window.MessageEvent('message', {
          data: {
            bridgeId,
            type: 'ship-fast-preview-scroll',
            x: 0,
            y: 1840,
            requestId: data.requestId,
          },
          source: activeWin,
        }),
      )
    },
  })

  act(() => {
    pending!.dispatchEvent(new dom.window.Event('load'))
  })
  await waitFor(() =>
    expect(
      sent.find((m) => m.type === 'ship-fast-preview-restore-scroll')?.y,
    ).toBe(1840),
  )
  // Not swapped yet: no ack from the new document.
  expect(frames().length).toBe(2)

  act(() => {
    dom.window.dispatchEvent(
      new dom.window.MessageEvent('message', {
        data: {
          bridgeId,
          type: 'ship-fast-preview-scroll-restored',
          x: 0,
          y: 1840,
        },
        source: pendingWin,
      }),
    )
  })
  await waitFor(() => expect(frames().length).toBe(1))
  // Same DOM node as the hidden one: promoted in place, not reloaded.
  expect(frames()[0]).toBe(pending!)
  expect(frames()[0]?.getAttribute('data-preview-frame')).toBe('active')
  expect(frames()[0]?.className).not.toContain('invisible')
})
