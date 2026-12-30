import { resolveThemeStyles } from '@ship-fast/engine/theme-apply.js'
import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'

/**
 * Read the AI-chosen theme name from siteSpecJson.
 * Mirrors `readSiteThemeName` in Dashboard.tsx — kept here so the export
 * path doesn't depend on the dashboard component.
 */
function readSiteThemeName(specJson: string | null | undefined): string | null {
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

/**
 * Resolve theme styles for a session using the EXACT same priority chain as
 * the dashboard preview (Dashboard.tsx lines 1162-1172):
 *
 * 1. If themeOverride (user-selected preset) is set → resolveThemeStyles(themeOverride)
 * 2. If no themeOverride AND aiTheme exists in siteSpecJson → use aiTheme (raw CSS vars)
 * 3. If no themeOverride AND no aiTheme → resolveThemeStyles(aiThemeName from siteSpecJson)
 * 4. null (caller falls back to DEFAULT_THEME_VARS)
 *
 * This is the single source of truth for session theme resolution.
 * Gallery screenshot capture, HTML export all call this.
 * The dashboard's own resolution is duplicated here as the canonical chain —
 * any change to one MUST be reflected in the other.
 */
export function resolveSessionThemeStyles(input: {
  /** Named preset name from session.themeOverride (user-selected). */
  themeOverride?: string | null
  /** Site spec JSON containing `aiTheme` and `themeName`. */
  siteSpecJson?: string | null
  /** Dark mode flag from session.themeMode ('light' → false, else true). */
  isDark?: boolean
}): { themeStyles: ThemeStyles | null; isDark: boolean } {
  const isDark = input.isDark ?? true

  // 1. User-selected preset takes priority
  if (input.themeOverride) {
    const resolved = resolveThemeStyles(input.themeOverride)
    if (resolved) return { themeStyles: resolved, isDark }
  }

  // 2. AI-generated custom theme (when no user preset selected)
  const aiTheme = extractAiThemeFromSpecJson(input.siteSpecJson)
  if (aiTheme) {
    return { themeStyles: aiTheme as unknown as ThemeStyles, isDark }
  }

  // 3. Named preset from site spec (AI-chosen theme name)
  const aiThemeName = readSiteThemeName(input.siteSpecJson)
  if (aiThemeName) {
    const resolved = resolveThemeStyles(aiThemeName)
    if (resolved) return { themeStyles: resolved, isDark }
  }

  return { themeStyles: null, isDark }
}

/** Default dark theme CSS vars — used when no theme is provided. */
export const DEFAULT_THEME_VARS = `  --background: #0a0a0a;
  --foreground: #fafafa;
  --card: #171717;
  --card-foreground: #fafafa;
  --popover: #171717;
  --popover-foreground: #fafafa;
  --primary: #3b82f6;
  --primary-foreground: #ffffff;
  --secondary: #262626;
  --secondary-foreground: #fafafa;
  --muted: #1a1a1a;
  --muted-foreground: #a3a3a3;
  --accent: #1e3a8a;
  --accent-foreground: #bfdbfe;
  --destructive: #ef4444;
  --destructive-foreground: #ffffff;
  --border: #262626;
  --input: #262626;
  --ring: #3b82f6;
  --radius: 0.5rem;
  --font-sans: Inter, system-ui, sans-serif;
  --font-serif: Georgia, serif;
  --font-mono: ui-monospace, monospace;`

/** All CSS var keys that can be set by a theme. */
export const THEME_VAR_KEYS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'sidebar',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-accent',
  'sidebar-accent-foreground',
  'sidebar-border',
  'sidebar-ring',
  'font-sans',
  'font-serif',
  'font-mono',
  'radius',
  'shadow-color',
  'shadow-opacity',
  'shadow-blur',
  'shadow-spread',
  'shadow-offset-x',
  'shadow-offset-y',
  'letter-spacing',
  'spacing',
] as const

/** Extract AI-generated theme from siteSpecJson.
 *
 *  The AI generates `:root { --bg: ...; }` and `.dark { --bg: ...; }` in
 *  `<style>`. The engine extracts these and stores them as `aiTheme` in the
 *  site spec JSON. This function reads them back.
 *
 *  Used by gallery, export, and dashboard as the fallback when no named
 *  preset or user override is selected — i.e. the "Default" theme.
 *
 *  If the AI didn't generate dark vars, falls back to DEFAULT_THEME_VARS
 *  so dark mode still works.
 */
export function extractAiThemeFromSpecJson(
  specJson: string | null | undefined,
): { light: Record<string, string>; dark: Record<string, string> } | null {
  if (!specJson) return null
  try {
    const parsed = JSON.parse(specJson) as {
      aiTheme?: { light?: unknown; dark?: unknown }
    }
    if (
      parsed.aiTheme?.light &&
      typeof parsed.aiTheme.light === 'object' &&
      parsed.aiTheme?.dark &&
      typeof parsed.aiTheme.dark === 'object'
    ) {
      const light = parsed.aiTheme.light as Record<string, string>
      const dark = parsed.aiTheme.dark as Record<string, string>
      // If dark vars are empty, fall back to defaults
      const hasDarkVars = Object.keys(dark).length > 0
      return {
        light,
        dark: hasDarkVars ? dark : parseDefaultThemeVars(),
      }
    }
    return null
  } catch {
    return null
  }
}

/** Parse DEFAULT_THEME_VARS string into a Record. */
export function parseDefaultThemeVars(): Record<string, string> {
  const vars: Record<string, string> = {}
  const re = /--([a-z0-9-]+)\s*:\s*([^;]+)\s*;/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(DEFAULT_THEME_VARS))) {
    vars[m[1]] = m[2].trim()
  }
  return vars
}
