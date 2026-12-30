import { describe, it, expect } from 'vite-plus/test'
import fixture from './__fixtures__/hackugc-intelligence.json'
import {
  BRAND_HASHTAG,
  KEYWORD_HASHTAG,
  METADATA_KEYWORD,
  YOUTUBE_TITLE_MAX,
  applySiteLinkCtaToCaption,
  applySiteLinkCtaToPlatformMetadata,
  buildPlatformMetadata,
  formatMetadataForSlack,
  selectViralWindowSpec,
  windowStartFor,
  type ViralWindowSpec,
} from './platform-metadata'
import {
  HOOK_ARCHETYPES,
  buildViralBrief,
  extractHashtags,
  parseIntelligence,
  rankViralHashtags,
  type ViralBrief,
} from './viral-brief'
import { SUBJECT_KEYWORD_WINDOW, titleArmFor } from './title-arms'

const HOUR = 60 * 60 * 1000
const NOW = Date.parse('2026-10-19T10:30:00.000Z')

const brief = (): ViralBrief => {
  const parsed = parseIntelligence(fixture)
  if (!parsed) throw new Error('fixture failed to parse')
  const b = buildViralBrief(parsed, { now: NOW })
  if (!b) throw new Error('fixture has no relevant videos')
  return b
}

const spec = (
  overrides: Partial<{
    windowStart: number
    sessionId: string
    recent: string[]
    language: string
    prompt: string
    buildSeconds: number
  }> = {},
): ViralWindowSpec => {
  const s = selectViralWindowSpec({
    brief: brief(),
    windowStart: overrides.windowStart ?? windowStartFor(NOW, 3),
    sessionId: overrides.sessionId ?? 'session-a',
    recentHookTexts: overrides.recent ?? [],
    language: overrides.language ?? 'en',
    siteUrl: 'acme.ship-fast.ai',
    prompt: overrides.prompt,
    buildSeconds: overrides.buildSeconds,
  })
  if (!s) throw new Error('no spec')
  return s
}

/** Baseline posts keep the comment CTA; a direct link requires the admin flag. */
const NO_LINK = /ship-fast\.ai|https?|www\./i

describe('windowStartFor', () => {
  it('aligns to fixed UTC windows', () => {
    expect(new Date(windowStartFor(NOW, 3)).toISOString()).toBe(
      '2026-10-19T09:00:00.000Z',
    )
    expect(windowStartFor(NOW + HOUR, 3)).toBe(windowStartFor(NOW, 3))
  })
})

describe('selectViralWindowSpec', () => {
  it('is deterministic for the same seed', () => {
    expect(spec()).toEqual(spec())
  })

  it('seeds from window start + session id', () => {
    const s = spec()
    expect(s.seed).toBe('2026-10-19T09:00:00.000Z|session-a')
    const hooks = new Set(
      Array.from(
        { length: 12 },
        (_, i) =>
          spec({ windowStart: windowStartFor(NOW, 3) + i * 3 * HOUR }).hookText,
      ),
    )
    // Different windows explore more than one hook.
    expect(hooks.size).toBeGreaterThan(1)
  })

  it('never repeats a recent winner hook', () => {
    const history: string[] = []
    for (let w = 0; w < 15; w++) {
      const s = spec({
        windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR,
        recent: history.slice(0, 5),
      })
      expect(history.slice(0, 5)).not.toContain(s.hookText)
      history.unshift(s.hookText)
    }
  })

  it('labels the hook with its archetype and a ranked format', () => {
    const s = spec()
    const b = brief()
    const archetype = b.hooks.find((h) => h.id === s.hookArchetypeId)
    expect(archetype?.templates).toContain(s.hookText)
    expect(b.formats.map((f) => f.format)).toContain(s.formatLabel)
  })
})

describe('buildPlatformMetadata', () => {
  it('is deterministic for the same spec', () => {
    expect(buildPlatformMetadata(spec())).toEqual(buildPlatformMetadata(spec()))
  })

  it('Instagram: keyword on line 1, exactly 5 hashtags, regional tag', () => {
    const en = buildPlatformMetadata(spec()).instagram
    expect(en.caption.split('\n')[0]).toContain(METADATA_KEYWORD)
    expect(en.hashtags).toHaveLength(5)
    expect(new Set(en.hashtags).size).toBe(5)
    expect(en.caption.match(/#\S+/g)).toHaveLength(5)
    expect(en.hashtags).toContain('startupindia')
    expect(en.hashtags).toContain(BRAND_HASHTAG)
    const hi = buildPlatformMetadata(spec({ language: 'hi' })).instagram
    expect(hi.hashtags).toContain('वेबसाइट')
    expect(hi.hashtags).toHaveLength(5)
  })

  it('YouTube control: #shorts title within 100 chars, 3 description hashtags', () => {
    for (let w = 0; w < 10; w++) {
      const yt = buildPlatformMetadata(
        spec({ windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR }),
      ).youtube
      expect(yt.title.length).toBeLessThanOrEqual(YOUTUBE_TITLE_MAX)
      expect(yt.title.endsWith('#shorts')).toBe(true)
      expect(yt.title).toContain(METADATA_KEYWORD)
      expect(yt.hashtags).toHaveLength(3)
      expect(yt.description.match(/#\S+/g)).toHaveLength(3)
    }
  })

  it('YouTube: trims long hooks to fit the title limit', () => {
    const long = {
      ...spec(),
      titleArm: 'A' as const,
      hookText: 'Would you use this '.repeat(10),
    }
    const yt = buildPlatformMetadata(long).youtube
    expect(yt.title.length).toBeLessThanOrEqual(YOUTUBE_TITLE_MAX)
    expect(yt.title.endsWith(`— ${METADATA_KEYWORD} #shorts`)).toBe(true)
  })

  it('TikTok: keyword first, 3–5 hashtags, no branded content / auto music', () => {
    const tt = buildPlatformMetadata(spec()).tiktok
    expect(tt.caption.slice(0, 80)).toContain(METADATA_KEYWORD)
    expect(tt.hashtags.length).toBeGreaterThanOrEqual(3)
    expect(tt.hashtags.length).toBeLessThanOrEqual(5)
    expect(tt.caption.match(/#\S+/g)?.length).toBe(tt.hashtags.length)
    expect(tt.commercialContentOwnBrand).toBe(false)
    expect(tt.commercialContentThirdParty).toBe(false)
    expect(tt.autoAddMusic).toBe(false)
  })

  it('always carries the keyword + brand tags and no banned / numeric tags', () => {
    for (let w = 0; w < 10; w++) {
      const m = buildPlatformMetadata(
        spec({ windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR }),
      )
      for (const tags of [
        m.instagram.hashtags,
        m.youtube.hashtags,
        m.tiktok.hashtags,
      ]) {
        expect(tags).toContain(KEYWORD_HASHTAG)
        expect(tags).toContain(BRAND_HASHTAG)
        for (const t of tags) {
          expect(t).not.toMatch(/[0-9]/)
          expect(['fyp', 'foryou', 'viral', 'lovable']).not.toContain(t)
        }
      }
    }
  })

  it('uses the Comment "SITE" DM CTA on every platform', () => {
    for (let w = 0; w < 20; w++) {
      const m = buildPlatformMetadata(
        spec({ windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR }),
      )
      for (const text of [
        m.instagram.caption,
        m.youtube.description,
        m.tiktok.caption,
      ]) {
        expect(text).toContain('Comment "SITE" 👇')
        expect(text).toContain("we'll DM you the link")
      }
    }
  })

  it('uses Hinglish CTA copy for Hindi sessions', () => {
    const m = buildPlatformMetadata(spec({ language: 'hi' }))
    for (const text of [
      m.instagram.caption,
      m.youtube.description,
      m.tiktok.caption,
    ]) {
      expect(text).toContain('Comment karo "SITE" 👇')
      expect(text).toContain('link DM mein milega')
    }
  })

  it('metadata never contains a link or the site domain', () => {
    for (const language of ['en', 'hi']) {
      for (let w = 0; w < 20; w++) {
        const m = buildPlatformMetadata(
          spec({
            language,
            windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR,
          }),
        )
        for (const text of [
          m.instagram.caption,
          m.youtube.title,
          m.youtube.description,
          m.tiktok.caption,
        ]) {
          expect(text).not.toMatch(NO_LINK)
        }
      }
    }
  })

  it('hooks stay claim-safe: no digits or currency', () => {
    for (const a of HOOK_ARCHETYPES) {
      for (const t of a.templates) expect(t).not.toMatch(/[0-9]|\p{Sc}/u)
    }
    for (let w = 0; w < 10; w++) {
      const s = spec({ windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR })
      expect(s.hookText).not.toMatch(/[0-9]|\p{Sc}/u)
    }
  })
})

describe('YouTube title A/B', () => {
  const PROMPT = 'website for my momo restaurant in Kathmandu'
  const windows = (n: number, extra: Parameters<typeof spec>[0] = {}) =>
    Array.from({ length: n }, (_, w) =>
      spec({
        windowStart: windowStartFor(NOW, 3) + w * 3 * HOUR,
        prompt: PROMPT,
        ...extra,
      }),
    )

  it('assigns arm = hash(render id) % 2 and records it on the spec', () => {
    const specs = windows(40)
    for (const s of specs) expect(s.titleArm).toBe(titleArmFor(s.seed))
    const b = specs.filter((s) => s.titleArm === 'B').length
    // Both arms get traffic.
    expect(b).toBeGreaterThan(8)
    expect(b).toBeLessThan(32)
  })

  it('arm B names the subject: "{subject} website" in the first 40 chars, ≤ 70', () => {
    const bs = windows(40).filter((s) => s.titleArm === 'B')
    expect(bs.length).toBeGreaterThan(0)
    for (const s of bs) {
      const title = buildPlatformMetadata(s).youtube.title
      expect(s.titleSubject).toBe('momo restaurant')
      expect(title.length).toBeLessThanOrEqual(70)
      const i = title.toLowerCase().indexOf('momo restaurant website')
      expect(i).toBeGreaterThanOrEqual(0)
      expect(i + 'momo restaurant website'.length).toBeLessThanOrEqual(
        SUBJECT_KEYWORD_WINDOW,
      )
      expect(title).not.toContain('#shorts')
    }
  })

  it('arm A keeps the control template', () => {
    for (const s of windows(20).filter((x) => x.titleArm === 'A')) {
      expect(s.titleFrame).toBe('control')
      const title = buildPlatformMetadata(s).youtube.title
      expect(title.endsWith('#shorts')).toBe(true)
      expect(title).toContain(METADATA_KEYWORD)
    }
  })

  it('never shows build seconds unless they were measured', () => {
    for (const s of windows(40)) {
      expect(buildPlatformMetadata(s).youtube.title).not.toMatch(
        /\d+(\.\d)?s\b/,
      )
    }
    const measured = windows(40, { buildSeconds: 9.8 }).filter(
      (s) => s.titleArm === 'B' && /in 9\.8s/.test(s.subjectTitle ?? ''),
    )
    for (const s of measured)
      expect(buildPlatformMetadata(s).youtube.title).toContain('9.8s')
  })

  it('falls back to control when the prompt has no readable subject', () => {
    const bs = windows(40, { prompt: 'मो:मो रेस्टुरेन्टको लागि वेबसाइट' }).filter(
      (s) => s.titleArm === 'B',
    )
    expect(bs.length).toBeGreaterThan(0)
    for (const s of bs) {
      expect(s.titleFrame).toBe('control-fallback')
      expect(buildPlatformMetadata(s).youtube.title.endsWith('#shorts')).toBe(
        true,
      )
    }
  })

  it('never repeats the keyword when the hook already contains it', () => {
    const s = {
      ...spec(),
      titleArm: 'A' as const,
      hookText: 'An AI website builder worth a look',
    }
    const m = buildPlatformMetadata(s)
    const count = (t: string) =>
      t.toLowerCase().split(METADATA_KEYWORD.toLowerCase()).length - 1
    expect(count(m.youtube.title)).toBe(1)
    expect(count(m.instagram.caption.split('\n')[0]!)).toBe(1)
    expect(count(m.tiktok.title)).toBe(1)
  })

  it('Slack summary records the arm and does not present the format label', () => {
    const s = windows(1)[0]!
    const text = formatMetadataForSlack(s, buildPlatformMetadata(s))
    expect(text).toContain(`title arm ${s.titleArm}`)
    expect(text).not.toMatch(/\bformat\b/i)
  })
})

describe('HackUGC hashtags', () => {
  it('extracts lowercase letter-only tags', () => {
    expect(
      extractHashtags('go #AI #Top10 #vibeCode text #nocode #nocode'),
    ).toEqual(['ai', 'vibecode', 'nocode'])
  })

  it('keeps niche tags, drops off-niche and banned ones', () => {
    const ranked = rankViralHashtags([
      {
        views: 100_000,
        engRate: 10,
        format: 'Hook+Demo',
        industry: 'x',
        hook: '',
        insight: '',
        caption: '#sidehustle #fyp #goldcoast #lovable #aitools',
        handle: 'a',
      },
      {
        views: 1_000,
        engRate: 2,
        format: 'Hook+Demo',
        industry: 'x',
        hook: '',
        insight: '',
        caption: '#aitools #booktok',
        handle: 'b',
      },
    ]).map((h) => h.tag)
    expect(ranked).toEqual(['aitools', 'sidehustle'])
  })

  it('brief carries ranked hashtags from the fixture', () => {
    const tags = brief().hashtags ?? []
    expect(tags.length).toBeGreaterThan(0)
    for (let i = 1; i < tags.length; i++) {
      expect(tags[i - 1]!.score).toBeGreaterThanOrEqual(tags[i]!.score)
    }
  })
})

describe('site-link CTA (flag on)', () => {
  const subdomain = 'create-an-agentic-os-f978.ship-fast.ai'

  it('puts the brand link in every caption, never the site subdomain', () => {
    const meta = buildPlatformMetadata(spec())
    const out = applySiteLinkCtaToPlatformMetadata(meta, 'en', subdomain, true)
    for (const text of [
      out.instagram.caption,
      out.youtube.description,
      out.tiktok.caption,
    ]) {
      expect(text).toContain('https://ship-fast.ai')
      expect(text).not.toContain(subdomain)
      expect(text).not.toContain('Comment "SITE"')
    }
  })

  it('plain caption gets the brand link appended', () => {
    const out = applySiteLinkCtaToCaption('Look at this', 'en', subdomain, true)
    expect(out).toBe('Look at this\n\nhttps://ship-fast.ai')
  })

  it('flag off keeps the comment CTA untouched', () => {
    const meta = buildPlatformMetadata(spec())
    expect(
      applySiteLinkCtaToPlatformMetadata(meta, 'en', subdomain, false),
    ).toEqual(meta)
  })
})
