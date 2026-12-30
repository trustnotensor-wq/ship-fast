import { afterAll, beforeAll, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { act, renderHook } from '@testing-library/react'
import { usePreviewFrameSwap } from '@/features/generation/hooks/usePreviewFrameSwap'

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
})
const g = globalThis as Record<string, unknown>
const saved: Record<string, unknown> = {}

beforeAll(() => {
  for (const key of ['window', 'document', 'navigator']) saved[key] = g[key]
  g.window = dom.window
  g.document = dom.window.document
  g.navigator = dom.window.navigator
  g.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  for (const key of Object.keys(saved)) g[key] = saved[key]
})

const A = '/api/preview-doc/a'
const B = '/api/preview-doc/b'
const C = '/api/preview-doc/c'

const setup = (url: string | null) =>
  renderHook(({ url }) => usePreviewFrameSwap(url), {
    initialProps: { url },
  })

test('first url is active immediately with nothing pending', () => {
  const { result } = setup(A)
  expect(result.current.activeUrl).toBe(A)
  expect(result.current.pendingUrl).toBeNull()
})

test('url that arrives after mount becomes active, not pending', () => {
  const { result, rerender } = setup(null)
  expect(result.current.activeUrl).toBeNull()
  rerender({ url: A })
  expect(result.current.activeUrl).toBe(A)
  expect(result.current.pendingUrl).toBeNull()
})

test('new url stays pending (old stays active) until promoted', () => {
  const { result, rerender } = setup(A)
  rerender({ url: B })
  expect(result.current.activeUrl).toBe(A)
  expect(result.current.pendingUrl).toBe(B)
  act(() => result.current.promote())
  expect(result.current.activeUrl).toBe(B)
  expect(result.current.pendingUrl).toBeNull()
})

test('a newer url replaces the pending one; promote picks the latest', () => {
  const { result, rerender } = setup(A)
  rerender({ url: B })
  rerender({ url: C })
  expect(result.current.activeUrl).toBe(A)
  expect(result.current.pendingUrl).toBe(C)
  act(() => result.current.promote())
  expect(result.current.activeUrl).toBe(C)
})

test('returning to the active url drops pending; promote is a no-op', () => {
  const { result, rerender } = setup(A)
  rerender({ url: B })
  rerender({ url: A })
  expect(result.current.pendingUrl).toBeNull()
  act(() => result.current.promote())
  expect(result.current.activeUrl).toBe(A)
})

test('null url clears both frames', () => {
  const { result, rerender } = setup(A)
  rerender({ url: B })
  rerender({ url: null })
  expect(result.current.activeUrl).toBeNull()
  expect(result.current.pendingUrl).toBeNull()
})
