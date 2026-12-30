import { expect, test } from 'bun:test'

import { shouldNotifyBalance } from './balanceAlertState'

const DAY = 24 * 60 * 60 * 1000

test('healthy balance never notifies', () => {
  expect(shouldNotifyBalance(null, false, DAY)).toBe(false)
  expect(
    shouldNotifyBalance({ isLow: false, lastNotifiedAt: 0 }, false, DAY),
  ).toBe(false)
  expect(
    shouldNotifyBalance({ isLow: true, lastNotifiedAt: 0 }, false, DAY),
  ).toBe(false)
})

test('LOW notifies on entry, then once per day', () => {
  expect(shouldNotifyBalance(null, true, DAY)).toBe(true)
  expect(
    shouldNotifyBalance({ isLow: false, lastNotifiedAt: 0 }, true, DAY),
  ).toBe(true)
  expect(
    shouldNotifyBalance(
      { isLow: true, lastNotifiedAt: DAY },
      true,
      DAY + 3_600_000,
    ),
  ).toBe(false)
  expect(
    shouldNotifyBalance({ isLow: true, lastNotifiedAt: DAY }, true, 2 * DAY),
  ).toBe(true)
})
