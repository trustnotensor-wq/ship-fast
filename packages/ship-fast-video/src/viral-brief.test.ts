import { describe, it, expect, vi } from 'vite-plus/test'
import fixture from './__fixtures__/hackugc-intelligence.json'
import {
  HOOK_ARCHETYPES,
  buildViralBrief,
  buildViralCaptionGuidance,
  fetchViralBrief,
  isRelevantVideo,
  matchHookArchetypes,
  parseIntelligence,
  type HackUgcIntelligence,
} from './viral-brief'

// Fixture: 12 real videos hand-picked from the 2026-04-04 HackUGC payload —
// 2 off-niche (CBS news, "search for code" wallpaper spam) + 10 in-niche.
const SOURCE_UPDATED_AT = Date.parse('2026-04-04T23:16:16.985Z')
const DAY_MS = 24 * 60 * 60 * 1000

const intel = (): HackUgcIntelligence => {
  const parsed = parseIntelligence(fixture)
  if (!parsed) throw new Error('fixture failed to parse')
  return parsed
}

const byHandle = (handle: string) => {
  const video = intel().videos.find((v) => v.handle === handle)
  if (!video) throw new Error(`no fixture video ${handle}`)
  return video
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

describe('HOOK_ARCHETYPES templates', () => {
  // Hooks are auto-posted publicly: no invented numbers, prices or counts.
  const templates = HOOK_ARCHETYPES.flatMap((a) => a.templates)

  it('has templates to check', () => {
    expect(templates.length).toBeGreaterThan(0)
  })

  it.each(templates)('"%s" contains no digit or currency symbol', (t) => {
    expect(t).not.toMatch(/[0-9]|\p{Sc}/u)
  })

  // A prompt can be several sentences (random-prompt asks for 1–2), so
  // "one sentence" is not always true; "one prompt" is.
  it.each(templates)('"%s" never claims "one sentence"', (t) => {
    expect(t).not.toMatch(/\bsentence\b/i)
  })

  // Secret / hidden framing is the lowest-engagement HackUGC pattern (~2%).
  it('has no secret / hidden / might-have-missed archetype', () => {
    expect(HOOK_ARCHETYPES.map((a) => a.id)).not.toContain('secret-hidden')
    for (const t of templates) expect(t).not.toMatch(/secret|hidden|missed|🤫/i)
  })
})

describe('parseIntelligence', () => {
  it('coerces string engRate to a number and keeps every valid video', () => {
    const parsed = intel()
    expect(parsed.videos).toHaveLength(12)
    expect(parsed.lastUpdated).toBe('2026-04-04T23:16:16.985Z')
    expect(byHandle('@bookowlapp').engRate).toBe(18.35)
  })

  it('rejects payloads without videos or a valid lastUpdated', () => {
    expect(parseIntelligence(null)).toBeNull()
    expect(parseIntelligence({ lastUpdated: '2026-04-04' })).toBeNull()
    expect(parseIntelligence({ lastUpdated: 'nope', videos: [] })).toBeNull()
  })

  it('drops videos with non-numeric views or engRate', () => {
    const parsed = parseIntelligence({
      lastUpdated: '2026-04-04T00:00:00Z',
      videos: [
        { views: 'lots', engRate: '1.0' },
        { views: 10, engRate: '2.5', caption: 'ok' },
      ],
    })
    expect(parsed?.videos).toHaveLength(1)
    expect(parsed?.videos[0]?.engRate).toBe(2.5)
  })
})

describe('isRelevantVideo', () => {
  it('excludes news and "search for code" wallpaper spam', () => {
    expect(isRelevantVideo(byHandle('@cbsnews'))).toBe(false)
    expect(isRelevantVideo(byHandle('@xwei289'))).toBe(false)
  })

  it('keeps side-hustle, builder, AI-tools-list and vibe-coding videos', () => {
    for (const handle of [
      '@createwithfar',
      '@bookowlapp',
      '@newfactsai',
      '@masondoesugc',
      '@hayls_world',
    ]) {
      expect(isRelevantVideo(byHandle(handle))).toBe(true)
    }
  })

  it('maps videos onto hook archetypes', () => {
    expect(matchHookArchetypes(byHandle('@hayls_world'))).toContain(
      'question-debate',
    )
    expect(matchHookArchetypes(byHandle('@createwithfar'))).toContain(
      'side-hustle',
    )
    expect(matchHookArchetypes(byHandle('@newfactsai'))).toContain(
      'curated-list',
    )
    expect(matchHookArchetypes(byHandle('@macaronai1'))).toContain(
      'instant-result',
    )
  })
})

describe('buildViralBrief', () => {
  const now = Date.parse('2026-10-19T12:00:00Z')

  it('ranks hooks by view-weighted engagement, best first', () => {
    const brief = buildViralBrief(intel(), { now })
    expect(brief).not.toBeNull()
    if (!brief) return
    expect(brief.relevantCount).toBe(10)
    expect(brief.totalCount).toBe(12)
    expect(brief.hooks.length).toBeGreaterThan(0)
    expect(brief.hooks.length).toBeLessThanOrEqual(5)
    const scores = brief.hooks.map((h) => h.score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    for (const hook of brief.hooks) {
      expect(hook.templates.length).toBeGreaterThan(0)
      expect(hook.sampleSize).toBeGreaterThan(0)
    }
    // Feature-first "built in 30 seconds" (0.31% eng at 1.6M views) must not lead.
    expect(brief.hooks[0]?.id).not.toBe('instant-result')
  })

  it('shrinks a lone high-engagement sample toward the mean', () => {
    const brief = buildViralBrief(intel(), { now })
    const question = brief?.hooks.find((h) => h.id === 'question-debate')
    // Single 8.45% sample — shrunk, so its score sits below the raw rate.
    expect(question?.sampleSize).toBe(1)
    expect(question?.score).toBeLessThan(8.45)
  })

  it('flags stale source data but still produces a brief', () => {
    const brief = buildViralBrief(intel(), { now })
    expect(brief?.sourceUpdatedAt).toBe(SOURCE_UPDATED_AT)
    expect(brief?.ageDays).toBe(197)
    expect(brief?.stale).toBe(true)
    const fresh = buildViralBrief(intel(), { now: SOURCE_UPDATED_AT + DAY_MS })
    expect(fresh?.stale).toBe(false)
    expect(fresh?.ageDays).toBe(1)
  })

  it('only ranks formats with at least three samples', () => {
    const brief = buildViralBrief(intel(), { now })
    for (const f of brief?.formats ?? []) {
      expect(f.sampleSize).toBeGreaterThanOrEqual(3)
    }
  })

  it('keeps niche learnings with markdown stripped', () => {
    const brief = buildViralBrief(intel(), { now })
    expect(brief?.learnings.length).toBeGreaterThan(0)
    expect(brief?.learnings.some((l) => /side hustle/i.test(l))).toBe(true)
    // Builder-niche learning (B2B / side hustle / no-code) ranks first.
    expect(brief?.learnings[0]).toMatch(/^B2B apps escape collapse/)
    expect(brief?.learnings.every((l) => !l.includes('**'))).toBe(true)
  })

  it('returns null when nothing is niche-relevant', () => {
    const offNiche = {
      ...intel(),
      videos: [byHandle('@cbsnews'), byHandle('@xwei289')],
    }
    expect(buildViralBrief(offNiche, { now })).toBeNull()
  })
})

describe('fetchViralBrief', () => {
  const now = Date.parse('2026-10-19T12:00:00Z')

  it('returns the brief on a good response', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(fixture))
    const result = await fetchViralBrief({
      fetchImpl: fetchImpl,
      now,
    })
    expect(result.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://www.hackugc.com/api/intelligence',
      expect.anything(),
    )
  })

  it.each([
    ['http error', () => jsonResponse({}, 503), 'http_503'],
    [
      'empty videos',
      () => jsonResponse({ lastUpdated: fixture.lastUpdated, videos: [] }),
      'empty_videos',
    ],
    [
      'invalid payload',
      () => jsonResponse({ hello: 'world' }),
      'invalid_payload',
    ],
  ])('fails soft on %s', async (_label, respond, reason) => {
    const result = await fetchViralBrief({
      fetchImpl: async () => respond(),
      now,
    })
    expect(result).toEqual({ ok: false, reason })
  })

  it('fails soft when fetch throws', async () => {
    const result = await fetchViralBrief({
      fetchImpl: async () => {
        throw new Error('ECONNRESET')
      },
      now,
    })
    expect(result).toEqual({ ok: false, reason: 'fetch_failed: ECONNRESET' })
  })
})

describe('buildViralCaptionGuidance', () => {
  it('names the on-screen hook, top patterns and staleness', () => {
    const brief = buildViralBrief(intel(), {
      now: Date.parse('2026-10-19T12:00:00Z'),
    })
    if (!brief) throw new Error('no brief')
    const guidance = buildViralCaptionGuidance(brief, 'Rate this site 👇')
    expect(guidance).toContain('"Rate this site 👇"')
    expect(guidance).toContain(brief.hooks[0]?.label ?? 'missing')
    expect(guidance).toContain('197 days old')
    expect(guidance).toMatch(/Never lead with a feature list/)
  })
})
