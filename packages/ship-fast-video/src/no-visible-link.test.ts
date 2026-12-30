import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (rel: string) => readFileSync(join(import.meta.dir, rel), 'utf8')

describe('videos show no visible link', () => {
  it('browser chrome renders no URL text and templates default to no domain', () => {
    const showcase = read('GenerationShowcaseVertical.tsx')
    const frame = showcase.slice(
      showcase.indexOf('export const BrowserFrame'),
      showcase.indexOf('// ─── Main composition'),
    )
    expect(frame).not.toContain('siteUrl')
    expect(frame).not.toContain('ship-fast.ai')
    for (const file of [
      'templates/shared.tsx',
      'templates/RealtimeBuildVertical.tsx',
      'templates/SiteTapThroughVertical.tsx',
      'templates/MemeLabelVertical.tsx',
    ]) {
      const src = read(file)
      expect(src).not.toContain('ship-fast.ai')
      expect(src).not.toMatch(/\{\s*siteUrl[^}]*\}/)
      expect(src).not.toContain('<Pill fontSize={30}>{siteUrl')
    }
  })

  it('site-link CTA shows the brand domain, never the deployment subdomain', () => {
    const showcase = read('GenerationShowcaseVertical.tsx')
    expect(showcase).toContain(
      '{showSiteLinkCta ? VIDEO_SITE_DOMAIN : cta.line}',
    )
    expect(showcase).not.toMatch(/\{\s*siteUrl[^}]*\}/)
  })

  it('templates get the brand link, never the deployment subdomain', () => {
    for (const rel of [
      '../scripts/render-for-session.ts',
      '../scripts/verify-metricool-publish-live.ts',
    ]) {
      const src = read(rel)
      expect(src).toContain(
        'siteLinkUrl: siteLinkCtaEnabled ? SITE_LINK : undefined',
      )
      expect(src).not.toMatch(/siteLinkUrl:[^\n]*siteUrl/)
    }
  })
})
