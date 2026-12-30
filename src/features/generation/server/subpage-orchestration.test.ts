import { describe, it, expect } from 'vite-plus/test'
import { planSubpages, unionPagePlans } from './subpage-orchestration'

describe('planSubpages', () => {
  it('returns [] for a prompt with no multipage signal', () => {
    expect(planSubpages('a hero design for a fitness studio')).toEqual([])
  })

  it('detects named pages', () => {
    expect(
      planSubpages('a site with about, contact, and pricing pages'),
    ).toEqual(['/about', '/contact', '/pricing'])
  })

  it('caps at 3 pages', () => {
    const pages = planSubpages(
      'a site with about, contact, pricing, blog, and shop pages',
    )
    expect(pages.length).toBe(3)
  })

  it('defaults to about + contact when "pages" is mentioned but no named pages', () => {
    expect(planSubpages('a website with multiple pages')).toEqual([
      '/about',
      '/contact',
    ])
  })
})

describe('unionPagePlans', () => {
  it('prioritizes nav routes, then regex, then LLM pages', () => {
    const navRoutes = ['/users', '/keys', '/logs']
    const regexPages = ['/about', '/contact']
    const llmPages = ['/pricing']
    expect(unionPagePlans(navRoutes, regexPages, llmPages)).toEqual([
      '/users',
      '/keys',
      '/logs',
      '/about',
      '/contact',
    ])
  })

  it('deduplicates across all sources', () => {
    const navRoutes = ['/about', '/users']
    const regexPages = ['/about', '/contact']
    const llmPages = ['/about', '/pricing']
    expect(unionPagePlans(navRoutes, regexPages, llmPages)).toEqual([
      '/about',
      '/users',
      '/contact',
      '/pricing',
    ])
  })

  it('caps at MAX_PAGES (5)', () => {
    const navRoutes = ['/a', '/b', '/c']
    const regexPages = ['/d', '/e']
    const llmPages = ['/f', '/g']
    expect(unionPagePlans(navRoutes, regexPages, llmPages)).toEqual([
      '/a',
      '/b',
      '/c',
      '/d',
      '/e',
    ])
  })

  it('handles empty inputs', () => {
    expect(unionPagePlans([], [], [])).toEqual([])
  })

  it('handles empty nav routes (falls back to regex + LLM)', () => {
    expect(unionPagePlans([], ['/about'], ['/pricing'])).toEqual([
      '/about',
      '/pricing',
    ])
  })

  it('nav routes can fill all 5 slots', () => {
    const navRoutes = ['/users', '/keys', '/logs', '/policies', '/about']
    expect(unionPagePlans(navRoutes, ['/contact'], ['/pricing'])).toEqual([
      '/users',
      '/keys',
      '/logs',
      '/policies',
      '/about',
    ])
  })
})
