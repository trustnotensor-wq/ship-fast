import { afterEach, describe, expect, test } from 'bun:test'

import {
  captureFirstTouchUtm,
  parseUtmFromSearch,
  readFirstTouchUtm,
  sanitizeUtm,
  UTM_STORAGE_KEY,
} from '@/features/attribution/lib/utm'
import { toSessionCreateRequestInit } from '@/features/session/services/session-create-payload'

const memoryStorage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  }
}

const SEARCH = '?utm_source=instagram&utm_medium=social&utm_campaign=comment_dm'
const IG = { source: 'instagram', medium: 'social', campaign: 'comment_dm' }

describe('utm capture', () => {
  test('parses and persists the landing URL params', () => {
    const storage = memoryStorage()
    expect(captureFirstTouchUtm(SEARCH, storage)).toEqual(IG)
    expect(JSON.parse(storage.getItem(UTM_STORAGE_KEY)!)).toEqual(IG)
    expect(readFirstTouchUtm(storage)).toEqual(IG)
  })

  test('first touch wins', () => {
    const storage = memoryStorage()
    captureFirstTouchUtm(SEARCH, storage)
    captureFirstTouchUtm('?utm_source=tiktok', storage)
    expect(readFirstTouchUtm(storage)).toEqual(IG)
  })

  test('no utm_source -> nothing stored', () => {
    const storage = memoryStorage()
    expect(captureFirstTouchUtm('?utm_medium=social', storage)).toBeNull()
    expect(storage.getItem(UTM_STORAGE_KEY)).toBeNull()
  })

  test('throwing storage is swallowed', () => {
    const boom = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(captureFirstTouchUtm(SEARCH, boom)).toBeNull()
    expect(readFirstTouchUtm(boom)).toBeNull()
  })

  test('sanitizes untrusted values', () => {
    expect(
      parseUtmFromSearch(
        '?utm_source=<b>IG!</b>&utm_campaign=' + 'a'.repeat(99),
      ),
    ).toEqual({ source: 'bigb', campaign: 'a'.repeat(40) })
    expect(sanitizeUtm({ source: 5 })).toBeNull()
    expect(sanitizeUtm(null)).toBeNull()
  })
})

describe('utm attached to session-create request', () => {
  const g = globalThis as unknown as { window?: unknown }
  const original = g.window
  afterEach(() => {
    g.window = original
  })
  const payload = { prompt: 'p', workspace: 'w' } as never

  test('body carries stored utm', () => {
    const storage = memoryStorage()
    captureFirstTouchUtm(SEARCH, storage)
    g.window = { localStorage: storage }
    const { body } = toSessionCreateRequestInit(payload)
    expect(JSON.parse(body).utm).toEqual(IG)
  })

  test('body has no utm when none stored', () => {
    g.window = { localStorage: memoryStorage() }
    expect(
      JSON.parse(toSessionCreateRequestInit(payload).body),
    ).not.toHaveProperty('utm')
  })
})
