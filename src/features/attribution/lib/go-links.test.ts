import { describe, expect, test } from 'bun:test'

import {
  createGoRedirectResponse,
  resolveGoRedirect,
} from '@/features/attribution/lib/go-links'

const utm = (source: string, campaign = 'bio') =>
  `/?utm_source=${source}&utm_medium=social&utm_campaign=${campaign}`

describe('/go/$platform mapping', () => {
  test.each([
    ['ig', 'instagram'],
    ['fb', 'facebook'],
    ['tt', 'tiktok'],
    ['yt', 'youtube'],
  ])('%s -> %s', (platform, source) => {
    expect(resolveGoRedirect(platform)).toBe(utm(source))
  })

  test.each(['x', '', 'IG', 'constructor', '__proto__', 'toString'])(
    'unknown %p -> /',
    (platform) => {
      expect(resolveGoRedirect(platform)).toBe('/')
    },
  )

  test('response is a 302 with Location', () => {
    const res = createGoRedirectResponse('ig')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(utm('instagram'))
    expect(createGoRedirectResponse('nope').headers.get('location')).toBe('/')
  })

  test('bio link and DM bot link are counted apart', () => {
    expect(resolveGoRedirect('ig')).toBe(utm('instagram', 'bio'))
    expect(resolveGoRedirect('ig', '?via=dm')).toBe(
      utm('instagram', 'comment_dm'),
    )
    expect(resolveGoRedirect('ig', '?via=other')).toBe(utm('instagram', 'bio'))
    expect(resolveGoRedirect('ig', '?via=dm&a=creator_1')).toBe(
      `${utm('instagram', 'comment_dm')}&a=creator_1`,
    )
  })
})
