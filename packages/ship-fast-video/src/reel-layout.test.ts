import { describe, it, expect } from 'vite-plus/test'
import { HOOK_ARCHETYPES } from './viral-brief'
import {
  BROWSER_WIDTH,
  FRAME,
  HOOK_BAND,
  HOOK_LINE_HEIGHT,
  PHONE,
  PHONE_SCREEN,
  displayHook,
  hookFontSize,
} from './reel-layout'

const hooks = HOOK_ARCHETYPES.flatMap((a) => a.templates)

describe('reel layout', () => {
  it('site preview is at least 80% of the frame width', () => {
    expect(PHONE.width / FRAME.width).toBeGreaterThanOrEqual(0.8)
    expect(BROWSER_WIDTH / FRAME.width).toBeGreaterThanOrEqual(0.8)
  })

  it('reserves the hook band above the phone — no overlap with the site', () => {
    expect(HOOK_BAND.top + HOOK_BAND.height).toBeLessThanOrEqual(PHONE.top)
  })

  it('phone fits inside the frame', () => {
    const phoneBottom = PHONE.top + PHONE_SCREEN.height + PHONE.padding * 2
    expect(phoneBottom).toBeLessThanOrEqual(FRAME.height)
    expect(PHONE_SCREEN.height).toBeGreaterThan(PHONE_SCREEN.width)
  })

  it('three lines of the largest hook size fit the band', () => {
    const largest = Math.max(...hooks.map(hookFontSize))
    expect(3 * largest * HOOK_LINE_HEIGHT).toBeLessThanOrEqual(HOOK_BAND.height)
  })

  it.each(hooks)('hook "%s" renders at ≥ 64px', (h) => {
    expect(hookFontSize(h)).toBeGreaterThanOrEqual(64)
  })

  it('long hooks never drop below 64px', () => {
    expect(hookFontSize('x'.repeat(200))).toBeGreaterThanOrEqual(64)
  })
})

describe('displayHook', () => {
  it('person style is lower-case creator text, emoji kept', () => {
    expect(displayHook('Is this cheating? 🤔')).toBe('is this cheating? 🤔')
    expect(displayHook('Built from one prompt', 'person')).toBe(
      'built from one prompt',
    )
  })

  it('as-written keeps the template casing', () => {
    expect(displayHook('Rate this site 👇', 'as-written')).toBe(
      'Rate this site 👇',
    )
  })
})
