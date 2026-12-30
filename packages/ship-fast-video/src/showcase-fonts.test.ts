import { describe, it, expect } from 'vite-plus/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { BUNDLED_FONTS, UI_FONT, WORDMARK_FONT } from './showcase-fonts'

// Regression: the reel renders inside a Debian-slim container with ZERO system
// fonts. Any glyph not covered by a bundled font renders as blank space (empty
// PROMPT card, missing "AI Website Builder" pill and "Try yourself for free on"
// CTA line, invisible Hindi/Tamil/... prompts and subtitles).

const here = path.dirname(fileURLToPath(import.meta.url))
const publicDir = path.join(here, '..', 'public')
const compSrc = fs.readFileSync(
  path.join(here, 'GenerationShowcaseVertical.tsx'),
  'utf8',
)
const manifest = JSON.parse(
  fs.readFileSync(
    path.join(publicDir, 'assets', 'reaction-manifest.json'),
    'utf8',
  ),
) as Record<string, unknown>

// ─── Minimal WOFF2 → cmap reader (enough to list covered code points) ───

const WOFF2_KNOWN_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'] // prettier-ignore

const readCmapCodepoints = (file: string): Set<number> => {
  const buf = fs.readFileSync(file)
  expect(buf.toString('latin1', 0, 4), `${file} is not WOFF2`).toBe('wOF2')
  const numTables = buf.readUInt16BE(12)
  let off = 48
  const readBase128 = () => {
    let v = 0
    for (let i = 0; i < 5; i++) {
      const b = buf[off++]
      v = v * 128 + (b & 0x7f)
      if (!(b & 0x80)) return v
    }
    throw new Error('bad UIntBase128')
  }
  const tables: { tag: string; length: number }[] = []
  for (let t = 0; t < numTables; t++) {
    const flags = buf[off++]
    const tag =
      (flags & 0x3f) === 0x3f
        ? buf.toString('latin1', off, (off += 4))
        : WOFF2_KNOWN_TAGS[flags & 0x3f]
    const origLength = readBase128()
    const version = flags >> 6
    const transformed =
      tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0
    tables.push({ tag, length: transformed ? readBase128() : origLength })
  }
  const data = brotliDecompressSync(buf.subarray(off))
  let pos = 0
  let cmap: Buffer | null = null
  for (const t of tables) {
    if (t.tag === 'cmap') cmap = data.subarray(pos, pos + t.length)
    pos += t.length
  }
  if (!cmap) throw new Error(`${file}: no cmap`)
  const cps = new Set<number>()
  const numSub = cmap.readUInt16BE(2)
  for (let i = 0; i < numSub; i++) {
    const subOff = cmap.readUInt32BE(4 + i * 8 + 4)
    const fmt = cmap.readUInt16BE(subOff)
    if (fmt === 4) {
      const segX2 = cmap.readUInt16BE(subOff + 6)
      const ends = subOff + 14
      const starts = ends + segX2 + 2
      for (let s = 0; s < segX2; s += 2) {
        const end = cmap.readUInt16BE(ends + s)
        const start = cmap.readUInt16BE(starts + s)
        for (let c = start; c <= end && c !== 0xffff; c++) cps.add(c)
      }
    } else if (fmt === 12) {
      const n = cmap.readUInt32BE(subOff + 12)
      for (let g = 0; g < n; g++) {
        const start = cmap.readUInt32BE(subOff + 16 + g * 12)
        const end = cmap.readUInt32BE(subOff + 16 + g * 12 + 4)
        for (let c = start; c <= end; c++) cps.add(c)
      }
    }
  }
  return cps
}

const fontPath = (file: string) => path.join(publicDir, file)
const coverage = new Map(
  BUNDLED_FONTS.map((f) => [f.family, readCmapCodepoints(fontPath(f.file))]),
)
const stackFamilies = (stack: string) =>
  stack.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, ''))

// One sample per reel language, written in the script that language is
// actually typed in. Every manifest language must be listed here.
const LANGUAGE_SAMPLES: Record<string, string> = {
  en: 'Try yourself for free on',
  hi: 'एक बोल्ड ईकॉमर्स होमपेज बनाओ', // Devanagari
  mr: 'माझी वेबसाइट', // Devanagari
  ne: 'मेरो वेबसाइट', // Devanagari
  sa: 'संस्कृतम्', // Devanagari
  kok: 'म्हजी वेबसायट', // Devanagari
  doi: 'मेरी वैबसाइट', // Devanagari
  brx: 'आंनि वेबसाइट', // Devanagari
  mai: 'हमर वेबसाइट', // Devanagari
  sd: 'منهنجي ويب سائيٽ', // Perso-Arabic (Sindhi)
  ur: 'میری ویب سائٹ', // Perso-Arabic (Urdu)
  bn: 'আমার ওয়েবসাইট', // Bengali
  as: 'মোৰ ৱেবছাইট', // Bengali-Assamese (incl. ৰ ৱ)
  mni: 'ꯑꯩꯒꯤ ꯋꯦꯕꯁꯥꯏꯠ মণিপুরী', // Meitei Mayek + Bengali
  pa: 'ਮੇਰੀ ਵੈੱਬਸਾਈਟ', // Gurmukhi
  gu: 'મારી વેબસાઇટ', // Gujarati
  or: 'ମୋର ୱେବସାଇଟ୍', // Odia
  ta: 'என் இணையதளம்', // Tamil
  te: 'నా వెబ్‌సైట్', // Telugu
  kn: 'ನನ್ನ ವೆಬ್‌ಸೈಟ್', // Kannada
  ml: 'എന്റെ വെബ്സൈറ്റ്', // Malayalam
  sat: 'ᱤᱧᱟᱜ ᱣᱮᱵᱥᱟᱭᱤᱴ', // Ol Chiki
}

describe('showcase reel fonts', () => {
  it('every bundled font file exists, is WOFF2, and is referenced by the loader', () => {
    expect(compSrc).toMatch(/BUNDLED_FONTS\.map\(/)
    for (const f of BUNDLED_FONTS) {
      expect(fs.existsSync(fontPath(f.file)), f.file).toBe(true)
      expect(coverage.get(f.family)!.size, f.family).toBeGreaterThan(0)
    }
  })

  it('ships the OFL license for every bundled font', () => {
    const fontsDir = path.join(publicDir, 'fonts')
    expect(fs.existsSync(path.join(fontsDir, 'inter-OFL.txt'))).toBe(true)
    const noto = fs.readFileSync(path.join(fontsDir, 'noto-OFL.txt'), 'utf8')
    expect(noto).toContain('SIL Open Font License')
    for (const f of BUNDLED_FONTS.filter((b) => b.family.startsWith('Noto')))
      expect(noto, f.family).toContain(
        `notofonts/${f.family.replace('Noto Sans ', '').toLowerCase().replace(/ /g, '-')}`,
      )
  })

  it('never relies on a system font for any text', () => {
    const families = [...compSrc.matchAll(/fontFamily:\s*([^\n]+?),?\n/g)].map(
      (m) => m[1].trim(),
    )
    expect(families.length).toBeGreaterThan(0)
    for (const fam of families)
      expect(['UI_FONT', 'WORDMARK_FONT'], `fontFamily: ${fam}`).toContain(fam)

    const bundled = new Set(BUNDLED_FONTS.map((f) => f.family))
    for (const stack of [UI_FONT, WORDMARK_FONT]) {
      // Everything before the trailing generic must be bundled.
      const fams = stackFamilies(stack)
      expect(fams.at(-1)).toBe('sans-serif')
      for (const fam of fams.slice(0, -1)) expect(bundled, fam).toContain(fam)
    }
    expect(stackFamilies(UI_FONT)[0]).toBe('Inter')
    expect(stackFamilies(WORDMARK_FONT)[0]).toBe('Manrope')
  })

  it('lists a script sample for every reel language in the manifest', () => {
    expect(Object.keys(manifest).sort()).toEqual(
      Object.keys(LANGUAGE_SAMPLES).sort(),
    )
  })

  it.each(Object.entries(LANGUAGE_SAMPLES))(
    'UI font stack covers every glyph of %s',
    (_lang, sample) => {
      const fams = stackFamilies(UI_FONT).filter((f) => coverage.has(f))
      const missing = [...sample].filter(
        (ch) =>
          ch !== ' ' &&
          !fams.some((f) => coverage.get(f)!.has(ch.codePointAt(0)!)),
      )
      expect(missing.map((c) => `U+${c.codePointAt(0)!.toString(16)}`)).toEqual(
        [],
      )
    },
  )
})
