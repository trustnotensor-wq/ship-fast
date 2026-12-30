import { expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { injectIframeInlineEditRuntime } from '@/features/generation/components/GeneratedModulePreview'

// Runs the real in-iframe bridge runtime inside JSDOM (no layout engine, so
// document height / scrollTo are stubbed) and drives it over postMessage the
// way the dashboard does when it swaps in a new preview version.

const BRIDGE = 'bridge-test'

type Call = { left: number; top: number; behavior: string }
type Harness = {
  run: <T>(code: string) => T
  scrollCalls: Call[]
  messages: Array<Record<string, unknown>>
}

const bootRuntime = (documentHeight: number): Harness => {
  const dom = new JSDOM(
    '<!doctype html><html><body><main>x</main></body></html>',
    {
      url: 'http://localhost/',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    },
  )
  // Under bun, JSDOM rejects `window.method()` on the VM global proxy ("not a
  // valid instance of EventTarget") but accepts the same call made bare. Run
  // the runtime with a `window` shim that forwards every call bare.
  const run = <T>(code: string): T => dom.window.eval(code) as T
  run(`
    window.__scrollCalls = []; window.__msgs = []; window.__y = 0; window.__h = ${documentHeight};
    Object.defineProperty(document.documentElement, 'scrollHeight',
      { configurable: true, get: function () { return window.__h; } });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: function () { return window.__y; } });
    window.scrollTo = function (o) { window.__scrollCalls.push(o); window.__y = o.top; };
    addEventListener('message', function (e) {
      if (e.data && e.data.bridgeId === ${JSON.stringify(BRIDGE)}) window.__msgs.push(e.data);
    });
  `)
  run(`
    window.__shim = new Proxy({}, {
      get: function (_t, key) {
        var v = globalThis[key];
        if (v === globalThis) return window.__shim;
        return typeof v === 'function'
          ? function () { return v.apply(undefined, arguments); }
          : v;
      },
      set: function (_t, key, value) { globalThis[key] = value; return true; }
    });
  `)
  const injected = injectIframeInlineEditRuntime(
    '<html><body></body></html>',
    BRIDGE,
  )
  for (const script of injected.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))
    run(`(function (window) {${script[1]}\n})(window.__shim)`)
  return {
    run,
    get scrollCalls() {
      return run<Call[]>('window.__scrollCalls')
    },
    get messages() {
      return run<Array<Record<string, unknown>>>('window.__msgs')
    },
  }
}

const waitFor = async (predicate: () => boolean, ms = 1500) => {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const post = (h: Harness, data: Record<string, unknown>) =>
  h.run(
    `postMessage(Object.assign({ bridgeId: ${JSON.stringify(BRIDGE)} }, ${JSON.stringify(data)}), '*')`,
  )

test('reports scroll offset to the parent (throttled, bridge-tagged)', async () => {
  const h = bootRuntime(3000)
  h.run(`window.__y = 640; dispatchEvent(new Event('scroll'))`)
  await waitFor(() =>
    h.messages.some((m) => m.type === 'ship-fast-preview-scroll'),
  )
  const report = h.messages.find((m) => m.type === 'ship-fast-preview-scroll')
  expect(report?.y).toBe(640)
})

test('restores the requested offset instantly and acknowledges', async () => {
  const h = bootRuntime(3000)
  post(h, { type: 'ship-fast-preview-restore-scroll', x: 0, y: 1200 })
  await waitFor(() =>
    h.messages.some((m) => m.type === 'ship-fast-preview-scroll-restored'),
  )
  expect(h.scrollCalls.length).toBeGreaterThan(0)
  for (const call of h.scrollCalls) {
    expect(call.top).toBe(1200)
    expect(call.behavior).toBe('instant')
  }
  const ack = h.messages.find(
    (m) => m.type === 'ship-fast-preview-scroll-restored',
  )
  expect(ack?.y).toBe(1200)
})

test('clamps the restored offset to the new document height', async () => {
  // 1500px tall doc, 800px viewport -> max scroll 700
  const h = bootRuntime(1500)
  post(h, { type: 'ship-fast-preview-restore-scroll', x: 0, y: 5000 })
  await waitFor(() =>
    h.messages.some((m) => m.type === 'ship-fast-preview-scroll-restored'),
  )
  expect(h.scrollCalls.every((c) => c.top === 700)).toBe(true)
})

test('ignores restore requests carrying a different bridge id', async () => {
  const h = bootRuntime(3000)
  h.run(
    `postMessage({ bridgeId: 'other', type: 'ship-fast-preview-restore-scroll', y: 900 }, '*')`,
  )
  await new Promise((r) => setTimeout(r, 100))
  expect(h.scrollCalls.length).toBe(0)
})

const lastReportY = (h: Harness) => {
  const reports = h.messages.filter(
    (m) => m.type === 'ship-fast-preview-scroll',
  )
  return reports[reports.length - 1]?.y
}

test('trailing edge: a scroll inside the throttle window still reports the final offset', async () => {
  const h = bootRuntime(3000)
  // First event queues the rAF-throttled report; the final jump and its
  // event both land before that report is emitted.
  h.run(`window.__y = 664; dispatchEvent(new Event('scroll'))`)
  h.run(`window.__y = 1487; dispatchEvent(new Event('scroll'))`)
  await waitFor(() => lastReportY(h) !== undefined)
  await new Promise((r) => setTimeout(r, 80))
  expect(lastReportY(h)).toBe(1487)
})

test('get-scroll returns the live offset even when no scroll event fired', async () => {
  const h = bootRuntime(3000)
  h.run(`window.__y = 1487`) // programmatic jump, event never delivered
  post(h, { type: 'ship-fast-preview-get-scroll', requestId: 'r1' })
  await waitFor(() =>
    h.messages.some(
      (m) => m.requestId === 'r1' && m.type === 'ship-fast-preview-scroll',
    ),
  )
  const reply = h.messages.find(
    (m) => m.requestId === 'r1' && m.type === 'ship-fast-preview-scroll',
  )
  expect(reply?.type).toBe('ship-fast-preview-scroll')
  expect(reply?.y).toBe(1487)
})

test('a browser clamp from a transiently shorter document is not the user scrolling', async () => {
  const h = bootRuntime(3000)
  h.run(`window.__y = 1487; dispatchEvent(new Event('scroll'))`)
  // The edit momentarily shrinks the page: scrollY clamps to the new bottom.
  h.run(
    `window.__h = 1464; window.__y = 664; dispatchEvent(new Event('scroll'))`,
  )
  post(h, { type: 'ship-fast-preview-get-scroll', requestId: 'r2' })
  await waitFor(() =>
    h.messages.some(
      (m) => m.requestId === 'r2' && m.type === 'ship-fast-preview-scroll',
    ),
  )
  expect(
    h.messages.find(
      (m) => m.requestId === 'r2' && m.type === 'ship-fast-preview-scroll',
    )?.y,
  ).toBe(1487)
})

test('the same drop after real user input is honoured', async () => {
  const h = bootRuntime(3000)
  h.run(`window.__y = 1487; dispatchEvent(new Event('scroll'))`)
  h.run(
    `dispatchEvent(new Event('wheel')); window.__h = 1464; window.__y = 664; dispatchEvent(new Event('scroll'))`,
  )
  post(h, { type: 'ship-fast-preview-get-scroll', requestId: 'r3' })
  await waitFor(() =>
    h.messages.some(
      (m) => m.requestId === 'r3' && m.type === 'ship-fast-preview-scroll',
    ),
  )
  expect(
    h.messages.find(
      (m) => m.requestId === 'r3' && m.type === 'ship-fast-preview-scroll',
    )?.y,
  ).toBe(664)
})

test('restore keeps re-applying while the new document is still growing', async () => {
  // Starts 1500 tall (max scroll 700), grows to 2400 (max 1600) after restore.
  const h = bootRuntime(1500)
  post(h, { type: 'ship-fast-preview-restore-scroll', x: 0, y: 1487 })
  await new Promise((r) => setTimeout(r, 60))
  expect(h.run<number>('window.__y')).toBe(700)
  h.run(`window.__h = 2400`)
  await waitFor(() => h.run<number>('window.__y') === 1487)
  await waitFor(() =>
    h.messages.some((m) => m.type === 'ship-fast-preview-scroll-restored'),
  )
  const ack = h.messages.find(
    (m) => m.type === 'ship-fast-preview-scroll-restored',
  )
  expect(ack?.y).toBe(1487)
})
