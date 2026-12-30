import { describe, expect, test } from 'bun:test'

import {
  BRIEF_ANCHOR_MODEL,
  LATIN_BRIEF_ANCHOR_MODEL,
  briefAnchorModel,
  parseBriefAnchor,
  validCountryCode,
  validCurrencyCode,
} from './brief-anchor'

describe('parseBriefAnchor', () => {
  const prompt = 'ठमेलमा चिया र मोमो पसल'

  test('keeps validated facts', () => {
    const anchor = parseBriefAnchor(
      JSON.stringify({
        subject: 'tea and momo dumpling shop',
        offerings: ['tea', 'momo'],
        placeAsWritten: ['ठमेल'],
        place: 'Thamel, Kathmandu',
        countryCode: 'np',
        currencyCode: 'npr',
        photoQuery: 'Momo dumplings & tea cafe',
      }),
      prompt,
    )
    expect(anchor).toEqual({
      subject: 'tea and momo dumpling shop',
      offerings: ['tea', 'momo'],
      placeAsWritten: ['ठमेल'],
      place: 'Thamel, Kathmandu',
      countryCode: 'NP',
      currencyCode: 'NPR',
      // stock is mood only (user decision 2026-11-01): the offering "momo" leaves the query
      photoQuery: 'dumplings tea cafe',
    })
  })

  test('the photo query never names what the business sells', () => {
    const anchor = parseBriefAnchor(
      JSON.stringify({
        subject: 'modular desk lamp brand',
        offerings: ['modular desk lamps'],
        placeAsWritten: [],
        place: null,
        countryCode: null,
        currencyCode: null,
        photoQuery: 'modular desk lamp evening workspace',
      }),
      'Launch page for a modular desk lamp',
    )
    expect(anchor?.photoQuery).toBe('modular desk evening workspace')
  })

  test('a display left empty by the stripped offering is no setting', () => {
    const anchor = parseBriefAnchor(
      JSON.stringify({
        subject: 'limited-edition sneaker store',
        offerings: ['limited-edition sneakers'],
        placeAsWritten: [],
        place: null,
        countryCode: null,
        currencyCode: null,
        photoQuery: 'sneaker collection display shelf',
      }),
      'Online store for limited-edition sneakers',
    )
    expect(anchor?.photoQuery).toBe('')
  })

  test('a re-spelled place name is dropped — it must occur verbatim in the brief', () => {
    const anchor = parseBriefAnchor(
      JSON.stringify({
        subject: 'tea shop',
        offerings: [],
        placeAsWritten: ['ममेल', 'ठमेल'],
        place: null,
        countryCode: null,
        currencyCode: null,
        photoQuery: 'tea shop',
      }),
      prompt,
    )
    expect(anchor?.placeAsWritten).toEqual(['ठमेल'])
  })

  test('invalid country/currency codes become null instead of reaching the contract', () => {
    const anchor = parseBriefAnchor(
      JSON.stringify({
        subject: 'bakery',
        offerings: [],
        placeAsWritten: [],
        place: 'Pokhara',
        countryCode: 'Nepal',
        currencyCode: 'RUPEES',
        photoQuery: 'bakery',
      }),
      'पोखरामा बेकरी',
    )
    expect(anchor?.countryCode).toBeNull()
    expect(anchor?.currencyCode).toBeNull()
  })

  test('no subject or malformed JSON → null (callers keep the pre-anchor path)', () => {
    expect(parseBriefAnchor('{"subject":""}', prompt)).toBeNull()
    expect(parseBriefAnchor('not json', prompt)).toBeNull()
  })
})

describe('code validation uses CLDR, not a hand-written list', () => {
  test.each([
    ['IN', 'IN'],
    ['np', 'NP'],
    ['BD', 'BD'],
    ['XX', null],
    ['IND', null],
  ])('country %s → %s', (input, expected) => {
    expect(validCountryCode(input)).toBe(expected)
  })

  test.each([
    ['INR', 'INR'],
    ['npr', 'NPR'],
    ['BDT', 'BDT'],
    ['RUP', null],
  ])('currency %s → %s', (input, expected) => {
    expect(validCurrencyCode(input)).toBe(expected)
  })
})

describe('briefAnchorModel', () => {
  test('Latin-script briefs use the fast model', () => {
    expect(briefAnchorModel('momo restaurant in thamel kathmandu')).toBe(
      LATIN_BRIEF_ANCHOR_MODEL,
    )
    expect(briefAnchorModel('café à Paris, menu 12€')).toBe(
      LATIN_BRIEF_ANCHOR_MODEL,
    )
  })

  test('any other script keeps the measured-correct model', () => {
    expect(briefAnchorModel('ठमेलमा चिया र मोमो पसल')).toBe(BRIEF_ANCHOR_MODEL)
    expect(briefAnchorModel('momo shop ठमेल')).toBe(BRIEF_ANCHOR_MODEL)
    expect(briefAnchorModel('2024 !!!')).toBe(BRIEF_ANCHOR_MODEL)
  })
})
