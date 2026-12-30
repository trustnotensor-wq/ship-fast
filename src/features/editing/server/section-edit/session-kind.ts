import type { GenerationViewSnapshot } from './types.ts'

function isHtmlDocumentSource(source: string | undefined): boolean {
  const normalized = source?.trim()
  if (!normalized) return false

  return (
    /^<!doctype\s+html\b/i.test(normalized) ||
    /^<html(?:\s|>)/i.test(normalized)
  )
}

/** Determine whether the persisted artifact contains a full HTML document. */
export function isHtmlSession(snapshot: GenerationViewSnapshot): boolean {
  // Generated sites also retain rendered HTML in their preview. The persisted
  // artifact kind is therefore authoritative whenever it is available; using
  // the preview shape first incorrectly routes generated sites through the
  // legacy HTML-only editing branch.
  if (snapshot.artifactKind === 'generated') return false
  if (snapshot.artifactKind === 'html') return true

  const preview = snapshot.latestPreview
  if (
    [preview?.generatedSource, preview?.html, snapshot.homeModule?.source].some(
      isHtmlDocumentSource,
    )
  ) {
    return true
  }
  if (
    preview?.generatedSource?.trim() &&
    preview.generatedSource !== preview.html
  ) {
    return false
  }
  return Boolean(preview?.html?.trim())
}
