import type { CSSProperties } from 'react'
import { resolveThemeStyles } from '@ship-fast/engine/theme-apply.js'

export function editAppliesToLocale(edit: object, locale: string): boolean {
  const normalizedLocale = locale.trim().toLowerCase()
  return (
    !('locale' in edit) ||
    typeof edit.locale !== 'string' ||
    edit.locale.trim().toLowerCase() === normalizedLocale
  )
}

export function formatThemeName(
  name: string | { styles?: unknown } | null | undefined,
): string {
  if (!name) return 'Default'
  // An on-the-fly cloned theme is a preset OBJECT (not a catalog name string).
  if (typeof name !== 'string') return 'Cloned Theme'

  return name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

export function themeButtonStyle(
  styles: ReturnType<typeof resolveThemeStyles>,
  isDark: boolean,
): CSSProperties | undefined {
  if (!styles) return undefined
  const palette = styles[isDark ? 'dark' : 'light']
  const stops = [
    palette.primary,
    palette.secondary,
    palette.accent,
    palette['chart-1'],
    palette['chart-2'],
    palette['chart-3'],
  ].filter(Boolean)

  if (stops.length === 0) return undefined

  const paletteGradient = `linear-gradient(110deg, ${stops.join(', ')})`

  return {
    backgroundImage: [
      'linear-gradient(90deg, rgba(8,10,18,0.86), rgba(8,10,18,0.58) 44%, rgba(8,10,18,0.74))',
      'radial-gradient(circle at 88% 18%, rgba(255,255,255,0.22), transparent 34%)',
      paletteGradient,
    ].join(', '),
    backgroundBlendMode: 'normal, soft-light, normal',
    borderColor: palette.primary ?? palette.accent ?? 'rgba(255,255,255,0.16)',
    boxShadow: `inset 0 1px 0 rgba(255,255,255,0.16), 0 16px 34px -24px ${palette.primary ?? 'rgba(255,255,255,0.45)'}`,
    backdropFilter: 'blur(18px) saturate(1.35)',
    WebkitBackdropFilter: 'blur(18px) saturate(1.35)',
  }
}

export function readSiteThemeName(specJson: string | undefined): string | null {
  if (!specJson) return null
  try {
    const parsed = JSON.parse(specJson) as {
      theme?: unknown
      themeName?: unknown
    }
    const theme = parsed.themeName ?? parsed.theme
    return typeof theme === 'string' ? theme : null
  } catch {
    return null
  }
}
