import { describe, it, expect } from 'vite-plus/test'
import { TIKTOK_AUTOPOST_ENABLED, buildMetricoolPosts } from './metricool-posts'
import type { PlatformMetadata } from './platform-metadata'

const META: PlatformMetadata = {
  instagram: { caption: 'IG caption', hashtags: [] },
  youtube: {
    title: 'YT title #shorts',
    description: 'YT description',
    hashtags: [],
    tags: ['ai website builder'],
  },
  tiktok: {
    title: 'TT title',
    caption: 'TT caption',
    hashtags: [],
    commercialContentOwnBrand: false,
    commercialContentThirdParty: false,
    autoAddMusic: false,
  },
}

const ALL = {
  tiktokData: 'x',
  youtubeData: 'x',
  instagramData: 'x',
  twitterData: 'x',
  linkedinData: 'x',
}

describe('buildMetricoolPosts', () => {
  it('gives IG / YT / TikTok their own captions, shares the rest', () => {
    const { posts } = buildMetricoolPosts({
      connected: ALL,
      fallbackCaption: 'fallback',
      fallbackTitle: 'title',
      metadata: META,
      tiktokAutopost: true,
    })
    const byNet = Object.fromEntries(posts.map((p) => [p.networks.join(), p]))
    expect(Object.keys(byNet)).toEqual([
      'tiktok',
      'youtube',
      'instagram',
      'twitter,linkedin',
    ])
    expect(byNet.tiktok!.text).toBe('TT caption')
    expect(byNet.tiktok!.fields.tiktokData).toMatchObject({
      title: 'TT title',
      autoAddMusic: false,
      commercialContentOwnBrand: false,
      commercialContentThirdParty: false,
    })
    expect(byNet.youtube!.text).toBe('YT description')
    expect(byNet.youtube!.fields.youtubeData).toMatchObject({
      title: 'YT title #shorts',
      type: 'short',
      tags: ['ai website builder'],
    })
    expect(byNet.instagram!.text).toBe('IG caption')
    expect(byNet['twitter,linkedin']!.text).toBe('IG caption')
    expect(byNet.tiktok!.fields.providers).toEqual([{ network: 'tiktok' }])
  })

  it('without metadata keeps one shared post, still no branded flag / music', () => {
    const { posts } = buildMetricoolPosts({
      connected: ALL,
      fallbackCaption: 'fallback',
      fallbackTitle: 'title',
      tiktokAutopost: true,
    })
    expect(posts).toHaveLength(1)
    expect(posts[0]!.text).toBe('fallback')
    expect(posts[0]!.fields.tiktokData).toMatchObject({
      autoAddMusic: false,
      commercialContentOwnBrand: false,
    })
  })

  it('TikTok autopost is off: tiktok excluded from every post (metadata still built)', () => {
    expect(TIKTOK_AUTOPOST_ENABLED).toBe(false)
    for (const metadata of [META, undefined]) {
      const { posts, skipped } = buildMetricoolPosts({
        connected: ALL,
        fallbackCaption: 'fallback',
        fallbackTitle: 'title',
        metadata,
      })
      for (const p of posts) {
        expect(p.networks).not.toContain('tiktok')
        expect(p.fields.providers).not.toContainEqual({ network: 'tiktok' })
        expect(p.fields).not.toHaveProperty('tiktokData')
      }
      expect(posts.length).toBeGreaterThan(0)
      expect(skipped.some((s) => s.startsWith('tiktok'))).toBe(true)
    }
    // TikTok metadata stays ready to flip on.
    expect(META.tiktok.caption).toBe('TT caption')
  })

  it('skips X when the shared caption is too long', () => {
    const { posts, skipped } = buildMetricoolPosts({
      connected: { twitterData: 'x' },
      fallbackCaption: 'x'.repeat(281),
      fallbackTitle: 't',
    })
    expect(posts).toHaveLength(0)
    expect(skipped[0]).toContain('twitter')
  })
})
