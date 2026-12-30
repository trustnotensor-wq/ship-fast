import { describe, expect, test } from 'bun:test'

import { mergeLanguageCatalog } from './language-catalog'
import {
  constrainToPromptScript,
  dominantScript,
  languageScripts,
} from './prompt-script'

const catalog = mergeLanguageCatalog([])
const entry = (code: string) => {
  const found = catalog.find((language) => language.code === code)
  if (!found) throw new Error(`missing catalog entry ${code}`)
  return found
}

describe('dominantScript', () => {
  test.each([
    ['पोखरामा बेकरी', 'Devanagari'],
    ['লখনউতে চায়ের দোকান', 'Bengali'],
    ['மதுரையில் மல்லிகைப் பூ கடை', 'Tamil'],
    ['chiya and momo shop in thamel', 'Latin'],
  ])('%s → %s', (text, script) => {
    expect(dominantScript(text)).toBe(script)
  })

  test('code-mixed text has no dominant script', () => {
    expect(dominantScript('चाय की टपरी tea stall')).toBeNull()
  })

  test('no letters → null', () => {
    expect(dominantScript('123 !!')).toBeNull()
  })
})

describe('languageScripts', () => {
  test('pure languages use their native script', () => {
    expect(languageScripts(entry('hi'))).toEqual(['Devanagari'])
    expect(languageScripts(entry('ne'))).toEqual(['Devanagari'])
    expect(languageScripts(entry('ta'))).toEqual(['Tamil'])
    expect(languageScripts(entry('en'))).toEqual(['Latin'])
  })

  test('romanized variants and Hinglish are Latin even though their native names quote the native script', () => {
    expect(languageScripts(entry('hi-latn'))).toEqual(['Latin'])
    expect(languageScripts(entry('hinglish'))).toEqual(['Latin'])
  })

  test('English code-mixes use the base script plus Latin', () => {
    expect(languageScripts(entry('ne-en'))).toEqual(['Devanagari', 'Latin'])
  })
})

describe('constrainToPromptScript', () => {
  test('a Devanagari prompt drops the Latin variants that diluted the real answer (measured: hi 0.65 → resolved to English)', () => {
    const result = constrainToPromptScript(
      'लखनऊ में चाय की टपरी, मेनू और व्हाट्सएप',
      catalog,
      [
        { code: 'hi', probability: 0.65 },
        { code: 'hinglish', probability: 0.21 },
        { code: 'hi-latn', probability: 0.14 },
      ],
    )
    expect(result?.code).toBe('hi')
    expect(result?.confidence).toBeCloseTo(1)
  })

  test('same-script competitors stay in the distribution', () => {
    const result = constrainToPromptScript('पोखरामा बेकरी', catalog, [
      { code: 'ne', probability: 0.68 },
      { code: 'hi', probability: 0.15 },
      { code: 'ne-latn', probability: 0.12 },
      { code: 'en', probability: 0.05 },
    ])
    expect(result?.code).toBe('ne')
    expect(result?.confidence).toBeGreaterThan(0.75)
    expect(result?.candidates.map((c) => c.code)).toEqual(['ne', 'hi'])
  })

  test('Latin prompts are left to the classifier', () => {
    expect(
      constrainToPromptScript('momo shop in thamel', catalog, [
        { code: 'en', probability: 0.5 },
        { code: 'ne-latn', probability: 0.5 },
      ]),
    ).toBeNull()
  })

  test('a script used by exactly one pure language resolves even with no probability mass on it', () => {
    const result = constrainToPromptScript('மல்லிகைப் பூ கடை', catalog, [
      { code: 'en', probability: 1 },
    ])
    expect(result?.code).toBe('ta')
  })

  test('a shared script with no mass stays unresolved instead of guessing', () => {
    expect(
      constrainToPromptScript('पोखरामा बेकरी', catalog, [
        { code: 'en', probability: 1 },
      ]),
    ).toBeNull()
  })
})
