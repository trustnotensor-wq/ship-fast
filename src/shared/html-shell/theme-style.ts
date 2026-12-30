import type {
  ThemeStyles,
  ThemeStyleProps,
} from '@ship-fast/engine/theme-presets.js'
import { DEFAULT_THEME_VARS } from './theme.ts'

/** Convert ThemeStyleProps to CSS var declarations string. */
export function themePropsToCssVars(props: Partial<ThemeStyleProps>): string {
  return Object.entries(props)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `  --${k}: ${v};`)
    .join('\n')
}

/** Build a `<style>` block with theme CSS vars for :root.
 *  If themeStyles + isDark provided, bakes the actual theme.
 *  Otherwise falls back to DEFAULT_THEME_VARS. */
export function buildThemeStyleTag(
  themeStyles?: ThemeStyles | null,
  isDark?: boolean,
): string {
  if (!themeStyles) {
    return `<style>
:root {
${DEFAULT_THEME_VARS}
}
body { margin: 0; font-family: var(--font-sans, system-ui, sans-serif); }
</style>`
  }

  const props = isDark ? themeStyles.dark : themeStyles.light
  const vars = themePropsToCssVars(props)
  const darkClass = isDark ? 'dark' : ''

  return `<style>
:root {
${vars}
}
body { margin: 0; font-family: var(--font-sans, system-ui, sans-serif); }
${darkClass ? `html.${darkClass} { color-scheme: dark; }\n` : ''}
</style>`
}

/** Build inline style attributes for <html> from theme props.
 *  Inline styles override any CSS rule, matching what the postMessage
 *  theme listener does at runtime. */
export function buildThemeInlineStyles(
  themeStyles?: ThemeStyles | null,
  isDark?: boolean,
): string {
  if (!themeStyles) return ''
  const props = isDark ? themeStyles.dark : themeStyles.light
  const entries = Object.entries(props).filter(([, v]) => v != null)
  if (entries.length === 0) return ''
  return entries.map(([k, v]) => `--${k}: ${v}`).join('; ')
}

/** Build Google Fonts link tags for non-system fonts in the theme. */
export function buildThemeFontLinks(themeStyles: ThemeStyles): string {
  const families: string[] = []
  const variants = [themeStyles.light, themeStyles.dark]
  for (const variant of variants) {
    for (const key of ['font-sans', 'font-serif', 'font-mono']) {
      const raw = (variant as Record<string, string>)[key]
      if (typeof raw !== 'string') continue
      const first = raw
        .split(',')[0]
        .trim()
        .replace(/^["']|["']$/g, '')
      if (
        first &&
        !/^(ui-|system|-apple|blinkmac|segoe|roboto$|helvetica|arial|sans-serif|serif|monospace|menlo|consolas|courier|georgia|cambria|times)/i.test(
          first,
        )
      ) {
        if (!families.includes(first)) families.push(first)
      }
    }
  }
  if (families.length === 0) return ''
  const params = families
    .map(
      (f) =>
        'family=' +
        encodeURIComponent(f).replace(/%20/g, '+') +
        ':wght@400;500;600;700;800;900',
    )
    .join('&')
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${params}&display=swap" data-theme-font />`
}
