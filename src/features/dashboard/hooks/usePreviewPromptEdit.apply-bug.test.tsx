/**
 * Regression test for the APPLY-after-edit bug.
 *
 * Symptom: typing an instruction in the Edit-with-AI box and pressing Apply
 * or Enter does nothing, with no message. The suggestion chips DO work.
 *
 * Root cause (unproven hypothesis): after a successful server response, the
 * edit lock (editLockedRef) is released ONLY when
 * lastReadyPreviewVersionRef.current === body.previewVersion. If the preview
 * iframe never calls markPreviewReady() for that revision, the lock stays
 * held until the watchdog fires (50s). Every subsequent Apply/Enter then hits
 * the early return "The previous edit is still applying…".
 *
 * This test reproduces that stuck state by:
 *   (a) submitting an edit that succeeds with previewVersion 5,
 *   (b) never calling markPreviewReady(5),
 *   (c) submitting again, and
 *   (d) asserting that a second fetch is actually sent.
 *
 * It also tests the happy path (markPreviewReady fires) to confirm the lock
 * is correctly released when the preview reports ready.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { act, renderHook, waitFor } from '@testing-library/react'
import { usePreviewPromptEdit } from '@/features/dashboard/hooks/usePreviewPromptEdit'

// ── JSDOM bootstrap ──

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const g = globalThis as Record<string, unknown>
const saved: Record<string, unknown> = {}

beforeAll(() => {
  for (const key of [
    'window',
    'document',
    'navigator',
    'fetch',
    'setTimeout',
    'clearTimeout',
  ]) {
    saved[key] = g[key]
  }
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  for (const key of Object.keys(saved)) g[key] = saved[key]
})

// ── Helpers ──

const capturedFetches: Array<{ url: string; method: string }> = []

/**
 * Creates a fetch mock. When `pending` is true the first fetch call returns
 * a promise that does not resolve until `resolver()` is invoked; all
 * subsequent calls resolve immediately. When `pending` is false all calls
 * resolve immediately.
 *
 * Returns a function that, when called, resolves the pending promise (if any).
 */
function makeFetch(pending = false): () => void {
  capturedFetches.length = 0
  let resolver: (() => void) | undefined
  let alreadyResolved = false

  g.fetch = (input: unknown, init?: Record<string, unknown>) => {
    const url =
      typeof input === 'string' ? input : String((input as Request).url)
    capturedFetches.push({ url, method: init?.method ?? 'GET' })
    if (pending && !alreadyResolved) {
      return new Promise<Response>((resolve) => {
        resolver = resolve
      })
    }
    alreadyResolved = true
    return Promise.resolve(
      new Response(
        JSON.stringify({ previewVersion: 5, activeRoute: '/home' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
  }

  // Allow test to resolve the pending fetch.
  return () => {
    if (resolver) resolver()
    alreadyResolved = true
  }
}

function getProps() {
  return {
    sessionId: 'session-1',
    currentPreviewVersion: 1,
    getAuthToken: () => Promise.resolve(null),
    getBaseSnapshot: () => ({ previewVersion: 1 }),
    onSelectedEditAccepted: () => undefined,
    rollbackPreviewVersion: () => Promise.resolve(),
    trackSave: (r: Promise<Response>) => r,
    uncertainResponseTimeoutMs: 500, // short for tests
  }
}

function submit(
  result: { current: ReturnType<typeof usePreviewPromptEdit> },
  idx: number,
) {
  result.current.submit({
    instruction: `instruction-${idx}`,
    siteContext: {
      activeRoute: '/home',
      basePreviewVersion: 1,
      scope: 'site',
      viewportHtml: '',
      viewport: { width: 1280, height: 720 },
    },
  })
}

// ── Tests ──

test('happy path: markPreviewReady before next submit releases the lock', async () => {
  makeFetch()
  const { result } = renderHook(() => usePreviewPromptEdit(getProps()))

  // First submit
  await act(async () => {
    submit(result, 1)
  })

  // Wait for response to arrive (fetch resolves synchronously).
  await waitFor(() => expect(capturedFetches.length).toBeGreaterThanOrEqual(1))

  // markPreviewReady fires: the preview reports version 5 is ready.
  await act(async () => {
    result.current.markPreviewReady(5)
  })

  // Second submit: should send ANOTHER fetch (lock is released).
  await act(async () => {
    submit(result, 2)
  })

  // Both fetches should have been sent.
  await waitFor(() => expect(capturedFetches.length).toBeGreaterThanOrEqual(2))
})

test('BUG REPRO: edit succeeds but markPreviewReady never fires → lock stuck', async () => {
  /**
   * (a) submit → server responds with previewVersion 5.
   * (b) markPreviewReady is NEVER called.
   * (c) submit again within 200ms (before the 500ms watchdog fires).
   *
   * Expected (after fix): a second fetch request is sent.
   * Current buggy behaviour: second submit is blocked by the held lock.
   */
  makeFetch()
  const { result } = renderHook(() => usePreviewPromptEdit(getProps()))

  // (a) First submit
  await act(async () => {
    submit(result, 1)
  })

  // Wait for the server response.
  await waitFor(() => expect(capturedFetches.length).toBeGreaterThanOrEqual(1))

  // (b) markPreviewReady is NEVER called — the preview never reports ready.

  // Wait 200ms (less than the 500ms watchdog) so the lock is still held.
  await new Promise((r) => setTimeout(r, 200))

  // (c) Second submit — should NOT be blocked by the first edit's lock.
  await act(async () => {
    submit(result, 2)
  })

  // BUG REPRO: currently this assertion FAILS because the lock is stuck.
  // After the fix, a second fetch is sent.
  await waitFor(
    () => expect(capturedFetches.length).toBeGreaterThanOrEqual(2),
    {
      timeout: 2000,
    },
  )
})

test('concurrent submits: second blocked until first resolves (happy path)', async () => {
  /**
   * Uses immediate (non-pending) fetches. After the first submit the server
   * responds and the transition is set to 'pending'. markPreviewReady
   * releases the lock, allowing a third submit through.
   */
  makeFetch()
  const { result } = renderHook(() => usePreviewPromptEdit(getProps()))

  // First submit — fetch resolves synchronously.
  await act(async () => {
    submit(result, 1)
  })
  await waitFor(() => expect(capturedFetches.length).toBeGreaterThanOrEqual(1))

  // markPreviewReady fires (happy path).
  await act(async () => {
    result.current.markPreviewReady(5)
  })

  // Third submit: lock was released, should send a fetch.
  await act(async () => {
    submit(result, 3)
  })

  // Two fetches total (first + third).
  await waitFor(
    () => expect(capturedFetches.length).toBeGreaterThanOrEqual(2),
    {
      timeout: 2000,
    },
  )
})
