import type { Doc } from '../../_generated/dataModel'

export function isLikelyGeneratedSource(source: string | undefined): boolean {
  if (source === undefined) return false
  const trimmed = source.trim()
  if (!trimmed) return false
  if (/^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) {
    return true
  }
  if (/(?:^|\n)\s*root\s*=/.test(trimmed)) return true
  // Raw HTML fragments may contain route state or section bindings.
  return /\{#(?:if|each|await|key)\b/.test(trimmed)
}

export function isHtmlDocumentSource(source: string): boolean {
  const trimmed = source.trim()
  return /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)
}

export function readGeneratedSourceFromSiteSpec(
  siteSpec: Doc<'siteSpecs'> | null,
): string | undefined {
  const candidates = [siteSpec?.specJson, siteSpec?.spec]

  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue

    try {
      const parsed: unknown = JSON.parse(candidate)
      if (
        parsed !== null &&
        typeof parsed === 'object' &&
        'pages' in parsed &&
        parsed.pages !== null &&
        typeof parsed.pages === 'object' &&
        'home' in parsed.pages
      ) {
        const home = parsed.pages.home
        if (typeof home === 'string' && isLikelyGeneratedSource(home))
          return home
      }
    } catch {
      if (isLikelyGeneratedSource(candidate)) return candidate
    }
  }

  return undefined
}

export function resolveExportGeneratedSource(
  preview: Doc<'previews'> | null,
  homeModule: Doc<'generatedModules'> | null,
  siteSpec: Doc<'siteSpecs'> | null,
): string {
  return (
    (homeModule &&
    homeModule.source &&
    isLikelyGeneratedSource(homeModule.source)
      ? homeModule.source
      : undefined) ??
    readGeneratedSourceFromSiteSpec(siteSpec) ??
    (preview &&
    preview.generatedSource &&
    isLikelyGeneratedSource(preview.generatedSource)
      ? preview.generatedSource
      : undefined) ??
    (preview && preview.html && isLikelyGeneratedSource(preview.html)
      ? preview.html
      : undefined) ??
    ''
  )
}
