import { JSDOM } from 'jsdom'
import { describe, it, expect } from 'vite-plus/test'
import {
  SESSION_MASK_SCRIPT,
  looksLikeAppTimerBadge,
  looksLikeSessionText,
} from './session-mask'
import { buildAudioBedExpression } from './audio-bed'

describe('session mask', () => {
  it('matches session paths and bare ids', () => {
    expect(looksLikeSessionText('ship-fast.ai/generate/k57abc123def456')).toBe(
      true,
    )
    expect(looksLikeSessionText('/api/sessions/j9x2kq81mz7tbe4w0p')).toBe(true)
    expect(looksLikeSessionText('k5732hd0w9e8r7t6y5u4i3o2p1')).toBe(true)
  })

  it('leaves ordinary UI text alone', () => {
    for (const t of [
      'Generate',
      'website for a momo restaurant in Kathmandu',
      'Built with Ship Fast · 17.4s',
      'abcdefghijklmnopqrstuvwxyz', // long word, no digit
      'ship-fast.ai',
    ])
      expect(looksLikeSessionText(t), t).toBe(false)
  })

  it("masks the app's own timer badge (a different metric)", () => {
    expect(looksLikeAppTimerBadge('Built with Ship Fast · 17.4s')).toBe(true)
    expect(looksLikeAppTimerBadge('Built with Ship Fast')).toBe(false)
  })

  it('is a self-contained, parseable script', () => {
    expect(() => new Function(SESSION_MASK_SCRIPT)).not.toThrow()
  })

  it('blurs the timer badge but never the container holding the preview iframe', async () => {
    const dom = new JSDOM(
      `<body><div id="preview"><iframe></iframe><div id="badge">Built with Ship Fast · 8.8s</div></div></body>`,
      { runScripts: 'outside-only', pretendToBeVisual: true },
    )
    dom.window.eval(SESSION_MASK_SCRIPT)
    await new Promise((resolve) => dom.window.addEventListener('load', resolve))
    const doc = dom.window.document
    expect(doc.getElementById('badge')?.dataset.sfMasked).toBe('1')
    expect(doc.getElementById('preview')?.dataset.sfMasked).toBeUndefined()
  })
})

describe('audio bed expression', () => {
  it('has a beat, and ticks / chime only when asked', () => {
    const base = buildAudioBedExpression({ durationSeconds: 10 })
    expect(base).toMatch(/sin\(2\*PI/)
    expect(base).not.toMatch(/2600/)
    const full = buildAudioBedExpression({
      durationSeconds: 10,
      tickWindows: [[2, 6]],
      chimeAt: 6,
    })
    expect(full).toMatch(/between\(t,2,6\)/)
    expect(full).toMatch(/between\(t,6,6\+1\.4\)/)
  })

  it('ignores empty tick windows; has no quotes or commas outside calls', () => {
    const e = buildAudioBedExpression({
      durationSeconds: 5,
      tickWindows: [[3, 3]],
    })
    expect(e).not.toMatch(/between\(t,3,3\)/)
    expect(e).not.toMatch(/'/)
  })
})
