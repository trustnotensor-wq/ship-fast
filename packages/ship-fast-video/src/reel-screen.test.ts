import { describe, it, expect } from 'vite-plus/test'
import {
  REEL_MIN_SCORE,
  buildReelScreenPrompt,
  parseVisionScore,
  settleAtScrollScript,
} from './reel-screen'

describe('buildReelScreenPrompt', () => {
  const text = buildReelScreenPrompt('website for my momo\n\nrestaurant')

  it('judges the website, not the missing video treatment', () => {
    // The old rubric asked whether still site frames would "STOP A THUMB as a
    // vertical short" and marked every site down for lacking motion.
    expect(text).not.toMatch(/stop a thumb/i)
    expect(text).toMatch(/Judge ONLY the website/)
    expect(text).toMatch(/Do not penalise[^.]*lacking motion/)
  })

  it('anchors the bar score to an explicit band', () => {
    expect(text).toContain(`- ${REEL_MIN_SCORE}-${REEL_MIN_SCORE + 1} strong`)
    expect(text).toMatch(/- 0-2 broken/)
  })

  it('collapses whitespace in the brief and caps it at 200 chars', () => {
    expect(text).toContain('"website for my momo restaurant"')
    const long = buildReelScreenPrompt('x'.repeat(500))
    expect(long).toContain(`"${'x'.repeat(200)}"`)
    expect(long).not.toContain('x'.repeat(201))
  })
})

describe('parseVisionScore', () => {
  it('reads score + note from the JSON reply', () => {
    expect(
      parseVisionScore('{"score": 7, "note": "Elegant, on-brand aesthetic"}'),
    ).toEqual({ score: 7, note: 'Elegant, on-brand aesthetic' })
  })

  it('reads fenced JSON', () => {
    expect(
      parseVisionScore('```json\n{"score": 4.5, "note": "plain"}\n```').score,
    ).toBe(4.5)
  })

  it('clamps to 0..10', () => {
    expect(parseVisionScore('{"score": 14}').score).toBe(10)
    expect(parseVisionScore('{"score": -2}').score).toBe(0)
  })

  it('never turns a bare number in prose into a score', () => {
    expect(parseVisionScore('Frames are 390x844, looks fine').score).toBeNull()
  })
})

describe('settleAtScrollScript', () => {
  it('embeds a non-negative integer target and finishes finite animations', () => {
    const s = settleAtScrollScript(1234.6)
    expect(s).toContain('const y = 1235;')
    expect(settleAtScrollScript(-50)).toContain('const y = 0;')
    expect(s).toContain('getAnimations()')
    expect(s).toContain('iterations !== Infinity')
  })

  it('is a valid async expression', () => {
    // Parses as JS (would throw SyntaxError otherwise); not executed.
    expect(
      () => new Function(`return ${settleAtScrollScript(10)}`),
    ).not.toThrow()
  })
})
