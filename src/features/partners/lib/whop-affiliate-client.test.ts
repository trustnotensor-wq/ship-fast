import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { getEarliestPendingAcquisition } from './acquisition-client'
import {
  captureWhopAffiliateFromUrl,
  markWhopAffiliateRecorded,
  readPendingWhopAffiliate,
} from './whop-affiliate-client'
import { storePendingReferral } from '@/features/referrals/lib/referral-client'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, value),
  }
}

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Whop affiliate ?a= capture', () => {
  it('stores the code and returns the URL without the param', () => {
    const cleaned = captureWhopAffiliateFromUrl(
      'https://ship-fast.ai/?a=creator_one&utm_source=whop',
      1_000,
    )
    expect(cleaned).toBe('https://ship-fast.ai/?utm_source=whop')
    expect(readPendingWhopAffiliate()).toBe('creator_one')
  })

  it('keeps the first code: a later ?a= does not replace it', () => {
    captureWhopAffiliateFromUrl('https://ship-fast.ai/?a=first', 1_000)
    captureWhopAffiliateFromUrl('https://ship-fast.ai/?a=second', 2_000)
    expect(readPendingWhopAffiliate()).toBe('first')
  })

  it('drops an invalid code but still cleans the URL', () => {
    const cleaned = captureWhopAffiliateFromUrl(
      'https://ship-fast.ai/pricing?a=%3Cscript%3E',
    )
    expect(cleaned).toBe('https://ship-fast.ai/pricing')
    expect(readPendingWhopAffiliate()).toBeNull()
  })

  it('leaves URLs without ?a= alone', () => {
    expect(captureWhopAffiliateFromUrl('https://ship-fast.ai/?ref=ABC')).toBe(
      null,
    )
  })
})

describe('first touch across acquisition sources', () => {
  it('a Whop affiliate link seen first wins over a later referral', () => {
    captureWhopAffiliateFromUrl('https://ship-fast.ai/?a=creator_one', 1_000)
    storePendingReferral('REF12345', 2_000)
    expect(getEarliestPendingAcquisition()).toEqual({
      capturedAt: 1_000,
      source: 'whop_affiliate',
      sourceKey: 'creator_one',
    })
  })

  it('a referral seen first wins over a later Whop affiliate link', () => {
    storePendingReferral('REF12345', 1_000)
    captureWhopAffiliateFromUrl('https://ship-fast.ai/?a=creator_one', 2_000)
    expect(getEarliestPendingAcquisition()).toMatchObject({
      source: 'native_referral',
      sourceKey: 'REF12345',
    })
  })

  it('nothing is pending once the Whop attribution is recorded', () => {
    captureWhopAffiliateFromUrl('https://ship-fast.ai/?a=creator_one', 1_000)
    storePendingReferral('REF12345', 2_000)
    markWhopAffiliateRecorded()
    expect(getEarliestPendingAcquisition()).toBeNull()
  })
})
