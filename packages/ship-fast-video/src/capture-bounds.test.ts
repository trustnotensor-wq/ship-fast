import { describe, it, expect } from 'vite-plus/test'
import {
  CREDIT_MARGIN_PX,
  CREDIT_TOP_PROBE,
  captureScrollEnd,
} from './capture-bounds'

describe('captureScrollEnd', () => {
  it('scrolls to the page end when there is no credit strip', () => {
    expect(captureScrollEnd(5000, 844, null)).toBe(4156)
    expect(captureScrollEnd(5000, 844, undefined)).toBe(4156)
  })

  it('stops with the viewport bottom above the credit strip', () => {
    // Strip at y=4900 on a 5000px page: viewport must end at 4900 - margin.
    const end = captureScrollEnd(5000, 844, 4900)
    expect(end).toBe(4900 - CREDIT_MARGIN_PX - 844)
    expect(end + 844).toBeLessThanOrEqual(4900 - CREDIT_MARGIN_PX)
  })

  it('never scrolls past the real end or above the top', () => {
    expect(captureScrollEnd(5000, 844, 99999)).toBe(4156)
    expect(captureScrollEnd(900, 844, 300)).toBe(0)
    expect(captureScrollEnd(500, 844, null)).toBe(0)
  })
})

describe('CREDIT_TOP_PROBE', () => {
  it('targets the generation-runner marker and the Pexels/Unsplash text', () => {
    expect(CREDIT_TOP_PROBE).toContain('[data-stock-media-attribution]')
    expect(CREDIT_TOP_PROBE).toContain('(Pexels|Unsplash)')
  })

  it('is a valid JS expression', () => {
    expect(() => new Function(`return ${CREDIT_TOP_PROBE}`)).not.toThrow()
  })
})
