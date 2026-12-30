/**
 * Fonts bundled with the showcase reel (public/fonts).
 *
 * The render container has NO system fonts (Debian slim, no fontconfig), so
 * every glyph the reel can draw must come from one of these files. Prompts and
 * subtitles can be in any of the 22 Indian scheduled languages, so the UI
 * stack is Inter (Latin) followed by one Noto Sans face per script; Chrome
 * falls back per glyph and shapes each script run with its own font.
 *
 * Kept free of Remotion imports so it can be unit-tested in Node
 * (showcase-fonts.test.ts checks real cmap coverage of every file).
 */
export type BundledFont = {
  family: string
  file: string
  weight: string
}
export const BUNDLED_FONTS: BundledFont[] = [
  { family: 'Manrope', file: 'fonts/manrope-800.woff2', weight: '800' },
  { family: 'Inter', file: 'fonts/inter-variable.woff2', weight: '100 900' },
  // Devanagari: Hindi, Marathi, Nepali, Sanskrit, Konkani, Dogri, Bodo, Maithili, Sindhi (IN)
  {
    family: 'Noto Sans Devanagari',
    file: 'fonts/noto-sans-devanagari.woff2',
    weight: '500 700',
  },
  // Bengali-Assamese: Bengali, Assamese, Manipuri (Bengali script)
  {
    family: 'Noto Sans Bengali',
    file: 'fonts/noto-sans-bengali.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Gurmukhi',
    file: 'fonts/noto-sans-gurmukhi.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Gujarati',
    file: 'fonts/noto-sans-gujarati.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Oriya',
    file: 'fonts/noto-sans-oriya.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Tamil',
    file: 'fonts/noto-sans-tamil.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Telugu',
    file: 'fonts/noto-sans-telugu.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Kannada',
    file: 'fonts/noto-sans-kannada.woff2',
    weight: '500 700',
  },
  {
    family: 'Noto Sans Malayalam',
    file: 'fonts/noto-sans-malayalam.woff2',
    weight: '500 700',
  },
  // Perso-Arabic: Urdu, Kashmiri, Sindhi
  {
    family: 'Noto Sans Arabic',
    file: 'fonts/noto-sans-arabic.woff2',
    weight: '500 700',
  },
  // Santali
  {
    family: 'Noto Sans Ol Chiki',
    file: 'fonts/noto-sans-ol-chiki.woff2',
    weight: '500 700',
  },
  // Manipuri (Meitei Mayek)
  {
    family: 'Noto Sans Meetei Mayek',
    file: 'fonts/noto-sans-meetei-mayek.woff2',
    weight: '500 700',
  },
]
/** Font stack for all non-wordmark text. Every family is bundled; the browser
 *  falls back per glyph, so mixed "English + हिन्दी" prompts shape correctly.
 *  The trailing generic is only for local previews. */
export const UI_FONT = [
  'Inter',
  ...BUNDLED_FONTS.filter((f) => f.family.startsWith('Noto')).map(
    (f) => `'${f.family}'`,
  ),
  'sans-serif',
].join(', ')
export const WORDMARK_FONT = `Manrope, ${UI_FONT}`
