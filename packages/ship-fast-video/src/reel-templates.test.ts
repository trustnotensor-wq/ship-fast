import { describe, it, expect } from 'vite-plus/test'
import { HOOK_ARCHETYPES } from './viral-brief'
import {
  COMPOSITION_FOR_TEMPLATE,
  PERSON_CLAIM_PATTERN,
  REALTIME_PROMPTS,
  REEL_TEMPLATE_IDS,
  TEMPLATE_BY_ARCHETYPE,
  pickRealtimePrompt,
  povCaption,
  resolveReelTemplate,
  selectReelTemplate,
} from './reel-templates'

const allOn = { realtime: true, tapthrough: true, meme: true }
const allOff = { realtime: false, tapthrough: false, meme: false }

describe('selectReelTemplate (spec → template)', () => {
  it('maps every HackUGC hook archetype explicitly', () => {
    for (const a of HOOK_ARCHETYPES)
      expect(TEMPLATE_BY_ARCHETYPE[a.id], a.id).toBeDefined()
  })

  it('speed and builder hooks get the real-time build', () => {
    expect(selectReelTemplate({ hookArchetypeId: 'instant-result' })).toBe(
      'realtime-build',
    )
    expect(selectReelTemplate({ hookArchetypeId: 'builder-story' })).toBe(
      'realtime-build',
    )
  })

  it('rate-this / side-hustle get the site tap-through, debate the meme', () => {
    expect(selectReelTemplate({ hookArchetypeId: 'rate-this' })).toBe(
      'site-tapthrough',
    )
    expect(selectReelTemplate({ hookArchetypeId: 'side-hustle' })).toBe(
      'site-tapthrough',
    )
    expect(selectReelTemplate({ hookArchetypeId: 'question-debate' })).toBe(
      'meme-label',
    )
    expect(selectReelTemplate({ hookArchetypeId: 'curated-list' })).toBe(
      'showcase',
    )
  })

  it('archetype wins over format; unknown archetype falls to format', () => {
    expect(
      selectReelTemplate({
        hookArchetypeId: 'rate-this',
        formatLabel: 'App Demo',
      }),
    ).toBe('site-tapthrough')
    expect(
      selectReelTemplate({
        hookArchetypeId: 'unknown',
        formatLabel: 'App Demo',
      }),
    ).toBe('realtime-build')
    expect(selectReelTemplate({ formatLabel: 'Silent UGC' })).toBe(
      'site-tapthrough',
    )
    expect(selectReelTemplate({ formatLabel: 'Slideshow' })).toBe('showcase')
    expect(selectReelTemplate(undefined)).toBe('showcase')
  })

  it('is deterministic: same spec, same template', () => {
    const spec = { hookArchetypeId: 'builder-story', formatLabel: 'Hook+Demo' }
    expect(selectReelTemplate(spec)).toBe(selectReelTemplate({ ...spec }))
  })

  it('every template has a composition', () => {
    for (const id of REEL_TEMPLATE_IDS)
      expect(COMPOSITION_FOR_TEMPLATE[id]).toMatch(/Vertical$/)
  })
})

describe('resolveReelTemplate (intent × availability)', () => {
  it('keeps an available intent', () => {
    for (const id of REEL_TEMPLATE_IDS)
      expect(resolveReelTemplate(id, allOn)).toBe(id)
  })

  it('falls back to showcase when the template cannot run', () => {
    for (const id of REEL_TEMPLATE_IDS)
      expect(resolveReelTemplate(id, allOff)).toBe('showcase')
    expect(resolveReelTemplate('meme-label', { ...allOn, meme: false })).toBe(
      'showcase',
    )
    expect(
      resolveReelTemplate('realtime-build', { ...allOn, realtime: false }),
    ).toBe('showcase')
  })

  it('garbage / missing intent → showcase', () => {
    expect(resolveReelTemplate(undefined, allOn)).toBe('showcase')
    expect(resolveReelTemplate('reaction', allOn)).toBe('showcase')
    expect(resolveReelTemplate(3, allOn)).toBe('showcase')
  })
})

describe('real-time prompts', () => {
  it('are claim-safe: no digits, prices, names of people or first person', () => {
    for (const p of REALTIME_PROMPTS) {
      expect(p, p).not.toMatch(/\d|₹|\$|%/)
      expect(p, p).not.toMatch(/\b(i|my|our|we)\b/i)
      expect(p, p).not.toMatch(PERSON_CLAIM_PATTERN)
      expect(p.length, p).toBeLessThanOrEqual(70)
    }
  })

  it('pick is deterministic per seed and skips recent prompts', () => {
    const a = pickRealtimePrompt('2026-10-19T12:00:00.000Z|s1')
    expect(pickRealtimePrompt('2026-10-19T12:00:00.000Z|s1')).toBe(a)
    expect(REALTIME_PROMPTS).toContain(a)
    const next = pickRealtimePrompt('2026-10-19T12:00:00.000Z|s1', [a])
    expect(next).not.toBe(a)
  })

  it('reuses the pool when every prompt was used recently', () => {
    const p = pickRealtimePrompt('seed', [...REALTIME_PROMPTS])
    expect(REALTIME_PROMPTS).toContain(p)
  })

  it('appends extra prompts (gallery / comments) without duplicates', () => {
    const extra = ['website for a bike rental in Goa', REALTIME_PROMPTS[0]]
    const seen = new Set<string>()
    for (let i = 0; i < 400; i++)
      seen.add(pickRealtimePrompt(`s${i}`, [], extra))
    expect(seen.has('website for a bike rental in Goa')).toBe(true)
    expect(seen.size).toBe(REALTIME_PROMPTS.length + 1)
  })
})

describe('povCaption (Cluster A, faceless, claim-safe)', () => {
  const hooks = HOOK_ARCHETYPES.flatMap((a) => a.templates)

  it('frames every hook template as lower-case "pov:"', () => {
    for (const h of hooks) {
      const c = povCaption(h)
      expect(c, h).toMatch(/^pov: /)
      expect(c, h).toBe(c.toLocaleLowerCase('en-US'))
    }
  })

  it('never asserts a real person made it', () => {
    for (const h of hooks)
      expect(povCaption(h), h).not.toMatch(PERSON_CLAIM_PATTERN)
    expect('my sister made this').toMatch(PERSON_CLAIM_PATTERN)
  })

  it('does not double the prefix', () => {
    expect(povCaption('POV: you described a site and got this')).toBe(
      'pov: you described a site and got this',
    )
    expect(povCaption('  ')).toBe('pov: you found this site')
  })
})
