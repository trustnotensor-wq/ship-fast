import { describe, expect, test } from 'bun:test'

import type { BriefAnchor } from './brief-anchor'
import {
  buildBriefContract,
  NON_LATIN_SITEGEN_MODEL,
  resolveOutputLocale,
  selectSitegenModel,
} from './locale-contract'

const anchor = (overrides: Partial<BriefAnchor> = {}): BriefAnchor => ({
  subject: 'tea and momo shop',
  offerings: ['tea', 'momo'],
  placeAsWritten: ['ठमेल'],
  place: 'Thamel, Kathmandu',
  countryCode: 'NP',
  currencyCode: 'NPR',
  photoQuery: 'momo tea shop',
  ...overrides,
})

describe('resolveOutputLocale', () => {
  test('currency format comes from CLDR for the language + country', () => {
    expect(resolveOutputLocale('ne', anchor()).currencySample).toBe('रू २५०')
    expect(resolveOutputLocale('en', anchor()).currencySample).toBe('Rs 250')
    const india = anchor({ countryCode: 'IN', currencyCode: 'INR' })
    expect(resolveOutputLocale('hi', india).currencySample).toBe('₹250')
    expect(resolveOutputLocale('ta', india).currencySample).toBe('₹250')
    expect(
      resolveOutputLocale(
        'bn',
        anchor({ countryCode: 'BD', currencyCode: 'BDT' }),
      ).currencyForms,
    ).toContain('৳')
  })

  test('no anchor → no currency contract', () => {
    const locale = resolveOutputLocale('hi', null)
    expect(locale.currencyCode).toBeNull()
    expect(locale.currencySample).toBeNull()
  })

  test('same-script languages are listed for exclusion, variants are not', () => {
    const locale = resolveOutputLocale('hi', anchor())
    expect(locale.scripts).toEqual(['Devanagari'])
    expect(locale.sameScriptLanguages).toContain('Marathi')
    expect(locale.sameScriptLanguages).toContain('Nepali')
    expect(locale.sameScriptLanguages).not.toContain('Hindi')
    expect(locale.sameScriptLanguages.join()).not.toMatch(/Roman|English/)
  })

  test('romanized variants format numbers with the English locale', () => {
    expect(
      resolveOutputLocale(
        'hinglish',
        anchor({ countryCode: 'IN', currencyCode: 'INR' }),
      ).intlLocale,
    ).toBe('en-IN')
  })
})

describe('buildBriefContract', () => {
  test('pins subject, place spelling, currency and script', () => {
    const contract = buildBriefContract(
      anchor(),
      resolveOutputLocale('ne', anchor()),
    )
    expect(contract).toContain('The business is: tea and momo shop')
    expect(contract).toContain('"ठमेल"')
    expect(contract).toContain('"रू २५०"')
    expect(contract).toContain('Nepali (नेपाली), written in Devanagari script')
    expect(contract).toContain('Hindi')
    expect(contract).toContain('<html lang="ne">')
  })

  test('English output gets the anchor, currency and an explicit language line, no script block', () => {
    const contract = buildBriefContract(
      anchor(),
      resolveOutputLocale('en', anchor()),
    )
    expect(contract).toContain('The business is: tea and momo shop')
    expect(contract).toContain('"Rs 250"')
    expect(contract).toContain('OUTPUT LANGUAGE — English')
    expect(contract).toContain('<html lang="en">')
    expect(contract).not.toContain('script. Write ALL')
  })

  test('without an anchor only the language block remains', () => {
    const contract = buildBriefContract(null, resolveOutputLocale('ta', null))
    expect(contract).not.toContain('BRIEF ANCHOR')
    expect(contract).toContain('Tamil')
  })
})

test('non-Latin scripts route to the non-Latin model; Latin keeps the default', () => {
  expect(selectSitegenModel(resolveOutputLocale('hi', null))).toBe(
    NON_LATIN_SITEGEN_MODEL,
  )
  expect(selectSitegenModel(resolveOutputLocale('bn', null))).toBe(
    NON_LATIN_SITEGEN_MODEL,
  )
  expect(selectSitegenModel(resolveOutputLocale('en', null))).toBeUndefined()
  expect(
    selectSitegenModel(resolveOutputLocale('hinglish', null)),
  ).toBeUndefined()
})
