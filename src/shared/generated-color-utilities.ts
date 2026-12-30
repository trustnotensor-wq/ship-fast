import { parseHTML } from 'linkedom'

const isLiteralColor = (value: string): boolean =>
  /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ||
  /^(?:rgba?|hsla?|oklch|oklab|lch|lab|color)\([^{};]+\)$/i.test(value)

const isBuiltInUtility = (kind: string, token: string): boolean =>
  /^(?:black|white|transparent|current|inherit)$/.test(token) ||
  /^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)$/.test(
    token,
  ) ||
  (kind === 'text' &&
    /^(?:xs|sm|base|lg|xl|left|center|right|justify|start|end|ellipsis|clip|wrap|nowrap|balance|pretty)$/.test(
      token,
    )) ||
  (kind === 'bg' &&
    /^(?:fixed|local|scroll|auto|cover|contain|bottom|center|left|right|top|none)$/.test(
      token,
    ))

const topLevelCssRules = (
  css: string,
): Array<{ selector: string; body: string }> => {
  const rules: Array<{ selector: string; body: string }> = []
  let depth = 0
  let start = 0
  let bodyStart = 0
  let selector = ''
  let quote = ''
  for (let index = 0; index < css.length; index++) {
    const character = css[index]
    if (character === '\\') {
      index++
      continue
    }
    if (quote) {
      if (character === quote) quote = ''
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (character === '{') {
      if (depth === 0) {
        selector = css.slice(start, index).trim()
        bodyStart = index + 1
      }
      depth++
    } else if (character === '}') {
      depth--
      if (depth === 0) {
        rules.push({ selector, body: css.slice(bodyStart, index) })
        start = index + 1
      }
    } else if (character === ';' && depth === 0) start = index + 1
  }
  return rules
}

/**
 * Repair a missing plain color utility using the document's own literal root
 * token. No palette inference, variants, opacity modifiers, or JS config
 * interpretation. Authored rules and explicit Tailwind mappings take priority.
 */
export const repairDeclaredColorUtilities = (
  html: string,
): {
  html: string
  repairs: string[]
} => {
  const { document } = parseHTML(html)
  const styleText = [...document.querySelectorAll('style')]
    .map((style) => style.textContent ?? '')
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  if (!styleText || /\btailwind\s*\.\s*config\s*=/.test(html))
    return { html, repairs: [] }

  const rootColors = new Set<string>()
  // A deliberately narrow top-level rule shape avoids promoting theme-specific
  // or media-query-only tokens into unconditional global utilities.
  for (const rule of topLevelCssRules(styleText)) {
    if (rule.selector !== ':root' && rule.selector !== 'html') continue
    for (const declaration of rule.body.matchAll(
      /(?:^|;)\s*--([a-z][a-z0-9-]*)\s*:\s*([^;]+)(?=;|$)/g,
    )) {
      if (isLiteralColor(declaration[2].trim())) rootColors.add(declaration[1])
    }
  }
  if (rootColors.size === 0) return { html, repairs: [] }

  const selectors = [...styleText.matchAll(/([^{}]+)\{[^{}]*\}/g)]
    .map((match) => match[1])
    .join('\n')
  const candidates = new Set(
    [...document.querySelectorAll('[class]')].flatMap((element) =>
      (element.getAttribute('class') ?? '').split(/\s+/),
    ),
  )
  const rules: string[] = []
  const repairs: string[] = []
  for (const candidate of candidates) {
    const match = candidate.match(/^(bg|text|border)-([a-z][a-z0-9-]*)$/)
    if (!match) continue
    const [, kind, token] = match
    if (!rootColors.has(token) || isBuiltInUtility(kind, token)) continue
    if (new RegExp(`--color-${token}\\s*:`).test(styleText)) continue
    // Include compound/pseudo selectors and class-attribute selectors. False
    // negatives are preferable to replacing an authored design decision.
    if (
      new RegExp(
        `\\.${candidate}(?![\\w-])|\\[class[^\\]]*\\b${candidate}\\b`,
      ).test(selectors)
    )
      continue
    const property =
      kind === 'bg'
        ? 'background-color'
        : kind === 'text'
          ? 'color'
          : 'border-color'
    rules.push(`.${candidate}{${property}:var(--${token})}`)
    repairs.push(`custom_color_utility:${candidate}`)
  }
  if (rules.length === 0) return { html, repairs }

  const style = document.createElement('style')
  style.setAttribute('data-ship-fast-color-utilities', '')
  // An ordinary class rule is necessary for legacy Tailwind's unlayered
  // button reset. A layered fallback loses to that reset regardless of class
  // specificity. Put these rules first; explicit class rules were excluded
  // above, and later same-specificity authored rules retain precedence.
  style.textContent = rules.join('')
  const head = document.querySelector('head')
  if (!head) return { html, repairs: [] }
  head.insertBefore(style, head.firstChild)
  return { html: document.toString(), repairs }
}
