import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vite-plus/test'
import {
  REACTION_LINES,
  SUBTITLE_LINE1,
  SUBTITLE_LINE2,
} from './reaction-lines'

/**
 * "Seconds" in every manifest language (the words the old lines used, plus
 * common variants). The voice-over must never state a time: it cannot know
 * the measured build time, and a posted reel said "5 seconds" over an
 * on-screen 7.5s.
 */
const SECONDS_WORDS: Record<string, RegExp> = {
  en: /\bsec(ond)?s?\b|\bseconds?\b/i,
  hi: /सेकं?ड|सेकेंड|सेकेन्ड/,
  bn: /সেকেন্ড|সেকেণ্ড/,
  te: /సెకన|సెకండ/,
  mr: /सेकंद|सेकंड/,
  ta: /வினாடி|செகண்ட்/,
  ur: /سیکنڈ|سیکنڈز/,
  gu: /સેકન્ડ|સેકંડ/,
  kn: /ಸೆಕೆಂಡ್|ಕ್ಷಣ/,
  or: /ସେକେଣ୍ଡ|ସେକେଣ୍ଡ/,
  pa: /ਸਕਿੰਟ|ਸੈਕਿੰਡ/,
  ml: /സെക്കൻഡ|സെക്കന്റ/,
  as: /ছেকেণ্ড|চেকেণ্ড|ছেকেন্ড/,
  sa: /क्षण|सेकण्ड/,
  ne: /सेकेन्ड|सेकेण्ड|सेकंड/,
  sd: /سيڪنڊ|سيڪنڊن/,
  kok: /सेकंद|सेकंड/,
  mni: /ꯁꯦꯀꯦꯟꯗ/,
  doi: /सेकंड|सकिंट/,
  brx: /सेकेन्द|सेकेंड/,
  sat: /ᱥᱮᱠᱮᱱᱰ/,
  mai: /सेकेंड|सेकंड/,
}

/** Any decimal digit in any script (ASCII, Devanagari, Bengali, …). */
const ANY_DIGIT = /\p{Nd}/u

const here = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(
  fs.readFileSync(
    path.join(here, '..', 'public', 'assets', 'reaction-manifest.json'),
    'utf8',
  ),
) as Record<string, { subtitleLine1?: string; subtitleLine2?: string }>

describe('reaction lines are claim-safe', () => {
  it('cover every manifest language and have a seconds-word list for each', () => {
    const codes = REACTION_LINES.map((l) => l.code).sort()
    expect(codes).toEqual(Object.keys(manifest).sort())
    for (const c of codes) expect(SECONDS_WORDS[c]).toBeDefined()
  })

  it.each(REACTION_LINES)(
    '$code: no digit or seconds word in either line',
    (l) => {
      for (const text of [l.line1, l.line2]) {
        expect(text).not.toMatch(ANY_DIGIT)
        expect(text).not.toMatch(SECONDS_WORDS[l.code]!)
        // English number words would be the next way to sneak a time in.
        expect(text).not.toMatch(SECONDS_WORDS.en!)
      }
    },
  )

  it('subtitles (source + manifest) carry no digit or seconds word', () => {
    const subs = [
      SUBTITLE_LINE1,
      SUBTITLE_LINE2,
      ...Object.values(manifest).flatMap((m) => [
        m.subtitleLine1 ?? '',
        m.subtitleLine2 ?? '',
      ]),
    ]
    for (const s of subs) {
      expect(s).not.toMatch(ANY_DIGIT)
      expect(s).not.toMatch(SECONDS_WORDS.en!)
      expect(s).not.toMatch(
        /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+sec/i,
      )
    }
  })

  it('English line says "one prompt", never a time', () => {
    const en = REACTION_LINES.find((l) => l.code === 'en')!
    expect(en.line1).toContain('one prompt')
    expect(en.line1).not.toMatch(/\b(five|seconds?)\b/i)
  })
})
