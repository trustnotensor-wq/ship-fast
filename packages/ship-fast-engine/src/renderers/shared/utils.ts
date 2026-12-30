import { isMixedEnglishIndicCode } from '../../config/languages'

/**
 * Returns a Google Fonts <link> tag for the Noto Sans script matching the
 * India Mode language, plus a CSS snippet that applies it as the body font.
 * Returns empty string when India Mode is not active.
 */
export function getLanguageFontMarkup(indiaMode: any = undefined): string {
  if (!indiaMode || indiaMode.code === 'en') return ''
  const fontFamily = indiaMode.fontFamily || indiaMode.language?.fontFamily
  if (!fontFamily) return ''

  if (isMixedEnglishIndicCode(indiaMode.language?.code)) {
    const scriptFont = fontFamily.split(',')[0].trim().replace(/ /g, '+')
    return `<link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=${scriptFont}:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <style>body, * { font-family: ${fontFamily}; }</style>`
  }
  const googleFontName = fontFamily.split(',')[0].trim().replace(/ /g, '+')
  return `<link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=${googleFontName}:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <style>body, * { font-family: ${fontFamily}; }${indiaMode.isRTL ? ' html { direction: rtl; }' : ''}</style>`
}
export { getLanguageFontMarkup as getIndianFontMarkup }

export function escapeHtml(value: any = ''): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function routeToHtmlFile(route = '/'): string {
  if (route === '/' || route === '') return 'index.html'
  const clean = route
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .split('/')
    .filter(Boolean)
    .join('-')
  return `${clean || 'index'}.html`
}

export function routeToNextSegments(route = '/'): string[] {
  if (route === '/' || route === '') return []
  return route
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .split('/')
    .filter(Boolean)
}

export function pageComponentName(page: any = undefined): string {
  const base = String(page?.name || page?.route || 'Page')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
  return `${base || 'Page'}Page`
}

export function serializeModule(value: any): string {
  return JSON.stringify(value, null, 2)
}

export function slimSiteSpecForBundle(siteSpec: any): any {
  if (!siteSpec?.pages?.length) return siteSpec
  return {
    ...siteSpec,
    pages: siteSpec.pages.map((page: Record<string, unknown>) => {
      if (!page?.renderBlueprint) return page
      const rb = { ...(page.renderBlueprint as Record<string, unknown>) }
      delete rb.originalHtmlDocument
      return { ...page, renderBlueprint: rb }
    }),
  }
}

export function pageUsesExactClone(page: any = undefined): boolean {
  return Boolean(
    page?.renderBlueprint?.exactClone && page?.renderBlueprint?.bodyHtml,
  )
}
