const SHIP_FAST_BADGE_MARKER = 'data-ship-fast-export-badge="1"'
const SHIP_FAST_BADGE_RE =
  /\s*<a\b[^>]*data-ship-fast-export-badge="1"[\s\S]*?<\/a>/i
const SHIP_FAST_BADGE_STYLE_RE =
  /\s*<style\b[^>]*data-ship-fast-badge-style[^>]*>[\s\S]*?<\/style>/i
const SHIP_FAST_BADGE_LOGO_PNG =
  '<img src="https://ship-fast.ai/favicon-32x32.png" width="16" height="16" alt="" aria-hidden="true" style="width:16px;height:16px;object-fit:contain"/>'
const URL_ATTRIBUTE_PATTERN =
  /(\s+)(href|src|action|formaction)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'`=<>]+)/gi
const SAFE_DATA_IMAGE_PATTERN =
  /^data:image\/(?:avif|gif|jpe?g|png|webp)(?:;|,)/i

const decodeUrlEntities = (value: string): string =>
  value
    .replace(/&(?:colon|tab|newline);?/gi, (entity) => {
      const name = entity.replace(/[&;]/g, '').toLowerCase()
      if (name === 'colon') return ':'
      return name === 'tab' ? '\t' : '\n'
    })
    .replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (entity, hex, decimal) => {
      const codePoint = Number.parseInt(hex ?? decimal ?? '', hex ? 16 : 10)
      if (!Number.isSafeInteger(codePoint) || codePoint > 0x10ffff)
        return entity
      return String.fromCodePoint(codePoint)
    })

const stripUrlControls = (value: string): string =>
  [...value]
    .filter((character) => {
      const codePoint = character.codePointAt(0)
      return (
        codePoint !== undefined &&
        codePoint > 0x20 &&
        (codePoint < 0x7f || codePoint > 0x9f)
      )
    })
    .join('')

const isExecutableUrl = (value: string): boolean => {
  const normalized = stripUrlControls(decodeUrlEntities(value)).toLowerCase()
  if (normalized.startsWith('javascript:')) return true
  if (normalized.startsWith('vbscript:')) return true
  return (
    normalized.startsWith('data:') && !SAFE_DATA_IMAGE_PATTERN.test(normalized)
  )
}

const removeExecutableUrlAttributes = (html: string): string =>
  html.replace(
    URL_ATTRIBUTE_PATTERN,
    (_attribute, whitespace, name, separator, encodedValue) => {
      const value = /^(['"])/.test(encodedValue)
        ? encodedValue.slice(1, -1)
        : encodedValue
      return isExecutableUrl(value)
        ? ''
        : `${whitespace}${name}${separator}${encodedValue}`
    },
  )

export interface HtmlExportOptions {
  includeBadge?: boolean
  canonicalUrl?: string
  buildDurationMs?: number
}

export function injectCanonicalUrl(html: string, canonicalUrl: string): string {
  const clean = String(html || '')
  const canonicalTag = `<link rel="canonical" href="${canonicalUrl}" />`

  if (/<head>/i.test(clean)) {
    return clean.replace(/(<head>)/i, `$1${canonicalTag}`)
  }

  return `${canonicalTag}${clean}`
}

const formatBuildDuration = (durationMs: number | undefined): string => {
  if (durationMs === undefined || !Number.isFinite(durationMs)) return ''
  return ` · ${(Math.max(0, durationMs) / 1000).toFixed(1)}s`
}

export function injectShipFastBadge(
  html: string,
  buildDurationMs?: number,
): string {
  const clean = String(html || '')
    .replace(SHIP_FAST_BADGE_RE, '')
    .replace(SHIP_FAST_BADGE_STYLE_RE, '')
  const badgeStyle = `<style data-ship-fast-badge-style>@media(max-width:600px){a[${SHIP_FAST_BADGE_MARKER}]{width:36px!important;height:36px!important;box-sizing:border-box!important;padding:9px!important;gap:0!important;justify-content:center!important}a[${SHIP_FAST_BADGE_MARKER}]>span:last-child{display:none!important}}</style>`
  const badgeLabel = `Built with Ship Fast${formatBuildDuration(buildDurationMs)}`
  const badge = `${badgeStyle}<a ${SHIP_FAST_BADGE_MARKER} aria-label="${badgeLabel}" href="https://ship-fast.ai" target="_blank" rel="noopener noreferrer" style="position:fixed;right:16px;bottom:16px;z-index:2147483000;display:inline-flex;align-items:center;gap:6px;padding:8px 10px;border-radius:999px;background:rgba(8,10,18,.86);color:#fff;font:600 12px/1.1 Inter,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;text-decoration:none;box-shadow:0 10px 30px rgba(0,0,0,.22);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)"><span style="display:inline-grid;width:16px;height:16px;place-items:center;border-radius:50%;background:#fff;color:#0b0d12">${SHIP_FAST_BADGE_LOGO_PNG}</span><span>${badgeLabel}</span></a>`
  if (/<\/body>/i.test(clean))
    return clean.replace(/<\/body>/i, `${badge}</body>`)
  return `${clean}${badge}`
}

export function buildHtmlExport(
  previewHtml: string,
  options: HtmlExportOptions = {},
): string {
  const { includeBadge = true, canonicalUrl, buildDurationMs } = options
  let html = previewHtml

  if (canonicalUrl) {
    html = injectCanonicalUrl(html, canonicalUrl)
  }

  if (includeBadge) {
    html = injectShipFastBadge(html, buildDurationMs)
  }

  return removeExecutableUrlAttributes(html)
}
