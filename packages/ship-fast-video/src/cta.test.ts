import { describe, expect, it } from 'bun:test'

import { generateCaption } from './linkedin-client'
import { generateSocialCaption, type RankingCandidate } from './ranking'
import { siteCta, siteCtaVideo } from './cta'

const NO_LINK = /ship-fast\.ai|https?|www\./i

const candidate = {
  sessionId: 's1',
  prompt: 'A landing page for a bakery',
  brandName: 'Bakery',
  generationMs: 6800,
  deploymentSlug: 'bakery',
  deploymentUrl: 'https://bakery.ship-fast.ai',
} as unknown as RankingCandidate

describe('siteCta', () => {
  it('English copy', () => {
    expect(siteCta('en')).toEqual({
      line: 'Comment "SITE" 👇',
      sub: "we'll DM you the link",
    })
  })
  it('Hinglish copy for hi', () => {
    expect(siteCta('hi')).toEqual({
      line: 'Comment karo "SITE" 👇',
      sub: 'link DM mein milega',
    })
  })
  it('video variant drops the emoji only', () => {
    expect(siteCtaVideo('en').line).toBe('Comment "SITE"')
    expect(siteCtaVideo('hi').line).toBe('Comment karo "SITE"')
  })
})

describe('generated captions carry no link', () => {
  for (const language of ['en', 'hi']) {
    it(`social caption (${language})`, () => {
      const text = generateSocialCaption(candidate, 'r', 'Hook', language)
      expect(text).not.toMatch(NO_LINK)
      expect(text).toContain(siteCta(language).line)
      expect(text).toContain(siteCta(language).sub)
    })
    it(`linkedin caption (${language})`, () => {
      const text = generateCaption(
        'A bakery site',
        'bakery.ship-fast.ai',
        'Bakery',
        language,
      )
      expect(text).not.toMatch(NO_LINK)
      expect(text).toContain(siteCta(language).line)
    })
  }
})
