import { escapeHtml } from './escape.ts'

/** Tailwind v3 config mapping CSS vars to Tailwind color tokens. */
export const HTML_TAILWIND_CONFIG = {
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        card: { DEFAULT: 'var(--card)', foreground: 'var(--card-foreground)' },
        popover: {
          DEFAULT: 'var(--card)',
          foreground: 'var(--card-foreground)',
        },
        primary: {
          DEFAULT: 'var(--primary)',
          foreground: 'var(--primary-foreground)',
        },
        secondary: {
          DEFAULT: 'var(--secondary)',
          foreground: 'var(--secondary-foreground)',
        },
        muted: {
          DEFAULT: 'var(--muted)',
          foreground: 'var(--muted-foreground)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          foreground: 'var(--accent-foreground)',
        },
        destructive: {
          DEFAULT: 'var(--destructive)',
          foreground: 'var(--destructive-foreground)',
        },
        border: 'var(--border)',
        input: 'var(--input)',
        ring: 'var(--primary)',
      },
      fontFamily: {
        sans: ['var(--font-sans, system-ui, sans-serif)'],
        serif: ['var(--font-serif, Georgia, serif)'],
        mono: ['var(--font-mono, ui-monospace, monospace)'],
      },
      borderRadius: {
        DEFAULT: 'var(--radius, 0.375rem)',
      },
    },
  },
}

const DEFAULT_TAILWIND_SCRIPT_SRC = '/scripts/tailwind-browser.js'

/** Styling substrate a generated artifact was authored against. The default
 *  (undefined) is the legacy Tailwind Play CDN v3 shell; 'daisy5' renders with
 *  DaisyUI 5 + the Tailwind v4 browser compiler. Pinned versions: DaisyUI 4
 *  and 5 use incompatible theme variable names, so an unpinned major bump
 *  silently breaks every generated custom [data-theme] block. */
export type HtmlFormatContract = 'daisy5'

export const DAISY5_CSS_HREF =
  'https://cdn.jsdelivr.net/npm/daisyui@5.7.21/daisyui.css'
export const TAILWIND_BROWSER_SCRIPT_SRC =
  'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.3'

export const buildDaisy5HeadTags = (): string =>
  `<link href="${DAISY5_CSS_HREF}" rel="stylesheet" />
<script src="${TAILWIND_BROWSER_SCRIPT_SRC}"></script>`

/** Read the styling contract out of a persisted composition spec
 *  (`compositionSpecJson` on the session's preview). The world lane writes
 *  `formatContract: 'daisy5'` into composition-spec.json; every render path
 *  (dashboard preview, public raw preview, gallery capture, HTML export)
 *  resolves the flag through this ONE helper so the DaisyUI 5 shell is
 *  applied consistently. A missing spec, missing field, or invalid JSON all
 *  return undefined — legacy sessions keep the Tailwind v3 Play CDN shell. */
export const resolveFormatContract = (
  compositionSpecJson: string | null | undefined,
): HtmlFormatContract | undefined => {
  if (!compositionSpecJson) return undefined
  try {
    const parsed: unknown = JSON.parse(compositionSpecJson)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
      return undefined
    const contract = (parsed as Record<string, unknown>).formatContract
    return contract === 'daisy5' ? 'daisy5' : undefined
  } catch {
    return undefined
  }
}

/** Script tag that loads Tailwind v3 + applies the shared preview config. */
export const buildHtmlTailwindScript = (
  scriptSrc = DEFAULT_TAILWIND_SCRIPT_SRC,
): string => `<script src="${escapeHtml(scriptSrc)}"></script>
<script>
tailwind.config = ${JSON.stringify(HTML_TAILWIND_CONFIG)};
</script>`

export const HTML_TAILWIND_SCRIPT = buildHtmlTailwindScript()

export const HTML_LUCIDE_SCRIPT = `<script async data-ship-fast-lucide src="https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js"></script>`

/** Self-hosted Tailwind v3.4.17 JIT browser engine (CDN-free).
 *  Served from /public/scripts/tailwind-browser.js — replaces the
 *  cdn.tailwindcss.com Play CDN which logs a production warning. */
export const SELF_HOSTED_TAILWIND_PATH = '/scripts/tailwind-browser.js'

/** Rewrite cdn.tailwindcss.com script references to a self-hosted URL.
 *  The LLM generates HTML with the Play CDN script tag (per prompt
 *  instructions); this rewrites it to the vendored same-origin asset
 *  so no external CDN is hit and the production warning is suppressed.
 *  Pass an absolute URL for cross-origin contexts (Browserless
 *  screenshots, downloaded exports); omit for same-origin (dashboard
 *  srcdoc, raw preview). */
export const rewriteTailwindCdn = (
  html: string,
  selfHostedUrl: string = SELF_HOSTED_TAILWIND_PATH,
): string => html.replaceAll('https://cdn.tailwindcss.com', selfHostedUrl)
