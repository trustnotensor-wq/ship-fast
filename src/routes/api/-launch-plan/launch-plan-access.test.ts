import { describe, expect, test } from 'bun:test'

import { isLaunchPlanAccessAllowed } from './launch-plan-access'

const base = {
  host: 'staging.ship-fast.ai',
  providedToken: '',
  expectedToken: 'secret-token',
  isDev: false,
}

describe('isLaunchPlanAccessAllowed', () => {
  test('staging without a token is refused', () => {
    expect(isLaunchPlanAccessAllowed(base)).toBe(false)
  })

  test('a spoofed localhost Host header on a built (non-dev) server is refused', () => {
    expect(isLaunchPlanAccessAllowed({ ...base, host: 'localhost' })).toBe(
      false,
    )
    expect(isLaunchPlanAccessAllowed({ ...base, host: '127.0.0.1' })).toBe(
      false,
    )
  })

  test('wrong token is refused, right token is allowed', () => {
    expect(isLaunchPlanAccessAllowed({ ...base, providedToken: 'nope' })).toBe(
      false,
    )
    expect(
      isLaunchPlanAccessAllowed({ ...base, providedToken: 'secret-token' }),
    ).toBe(true)
  })

  test('no configured token refuses everything off local dev', () => {
    expect(
      isLaunchPlanAccessAllowed({
        ...base,
        expectedToken: undefined,
        providedToken: 'anything',
      }),
    ).toBe(false)
  })

  test('local dev server allows tokenless localhost only', () => {
    expect(
      isLaunchPlanAccessAllowed({ ...base, host: 'localhost', isDev: true }),
    ).toBe(true)
    expect(isLaunchPlanAccessAllowed({ ...base, isDev: true })).toBe(false)
  })
})
