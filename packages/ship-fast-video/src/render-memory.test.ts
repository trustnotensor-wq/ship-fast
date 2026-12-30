import { describe, expect, it } from 'vite-plus/test'
import {
  type HostMemory,
  isRenderBrowserCrash,
  parseMeminfo,
  readHostMemory,
  waitForRenderMemory,
  withHostMemoryContext,
} from './render-memory.ts'

// Shape of /proc/meminfo on the prod VPS when the 2026-11-06 render crashed.
const SQUEEZED_MEMINFO = `MemTotal:        7930880 kB
MemFree:          614400 kB
MemAvailable:     789504 kB
Buffers:           12345 kB
SwapTotal:       4193280 kB
SwapFree:           3072 kB
`

const mem = (availableMb: number): HostMemory => ({
  availableMb,
  swapFreeMb: 0,
  swapTotalMb: 4095,
})

/** Fake clock + sleep so the wait loop runs instantly. */
function fakeTime() {
  let t = 0
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms
    },
  }
}

describe('parseMeminfo', () => {
  it('reads MemAvailable and swap in MB', () => {
    expect(parseMeminfo(SQUEEZED_MEMINFO)).toEqual({
      availableMb: 771,
      swapFreeMb: 3,
      swapTotalMb: 4095,
    })
  })

  it('returns null without MemAvailable', () => {
    expect(parseMeminfo('MemTotal: 100 kB\n')).toBeNull()
  })
})

describe('readHostMemory', () => {
  it('returns null when /proc/meminfo cannot be read', async () => {
    const read = async () => {
      throw new Error('ENOENT')
    }
    expect(await readHostMemory(read)).toBeNull()
  })
})

describe('waitForRenderMemory', () => {
  it('is ready immediately when enough memory is free', async () => {
    const time = fakeTime()
    const result = await waitForRenderMemory({
      minAvailableMb: 1200,
      readMemory: async () => mem(2000),
      ...time,
    })
    expect(result).toEqual({ ready: true, memory: mem(2000), waitedMs: 0 })
  })

  it('waits until memory frees up', async () => {
    const time = fakeTime()
    const readings = [mem(700), mem(900), mem(1500)]
    const result = await waitForRenderMemory({
      minAvailableMb: 1200,
      pollMs: 5000,
      timeoutMs: 60_000,
      readMemory: async () => readings.shift() ?? mem(1500),
      ...time,
    })
    expect(result).toEqual({ ready: true, memory: mem(1500), waitedMs: 10_000 })
  })

  it('gives up after the timeout and reports the last reading', async () => {
    const time = fakeTime()
    const result = await waitForRenderMemory({
      minAvailableMb: 1200,
      pollMs: 5000,
      timeoutMs: 15_000,
      readMemory: async () => mem(800),
      ...time,
    })
    expect(result).toEqual({ ready: false, memory: mem(800), waitedMs: 15_000 })
  })

  it('does not block when memory cannot be measured', async () => {
    const result = await waitForRenderMemory({
      readMemory: async () => null,
      ...fakeTime(),
    })
    expect(result).toEqual({ ready: true, memory: null, waitedMs: 0 })
  })
})

describe('isRenderBrowserCrash', () => {
  it.each([
    'Page crashed!',
    'Protocol error: Target closed',
    'Could not take a screenshot because Google Chrome ran out of memory or disk space. Decrease the concurrency to use less RAM.',
  ])('treats %s as a browser crash', (message) => {
    expect(isRenderBrowserCrash(new Error(message))).toBe(true)
  })

  it('does not retry ordinary render bugs', () => {
    expect(
      isRenderBrowserCrash(
        new Error('Composition GenerationShowcaseVertical not found'),
      ),
    ).toBe(false)
  })
})

describe('withHostMemoryContext', () => {
  it('keeps the original message and adds the memory reading', () => {
    const err = withHostMemoryContext(new Error('Page crashed!'), mem(771))
    expect(err.message).toBe(
      "Page crashed! (host MemAvailable=771MB, swap free 0/4095MB — the host's OOM guard likely killed the render browser)",
    )
  })
})
