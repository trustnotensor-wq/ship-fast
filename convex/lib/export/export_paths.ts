import type { Id } from '../../_generated/dataModel'
import type { ExportTarget } from './export_types.ts'

/**
 * Files an export of `target` contains for a site of `pageCount` pages.
 * HTML writes one `index.html` per page plus README/robots/sitemap/llms.txt;
 * Next writes one `app/<route>/page.tsx` per page; React and Lakebed keep
 * every page in a single route-table module.
 */
export function exportTargetFileCount(
  target: ExportTarget,
  pageCount = 1,
): number {
  switch (target) {
    case 'html':
      return 4 + pageCount
    case 'react':
      return 6
    case 'next':
      return 4 + pageCount
    case 'lakebed':
      return 12
    case 'convex':
      return 5
  }
}

/** A multi-page HTML site downloads as a zip, a single page as one `.html`. */
export function exportArtifactPath(
  target: ExportTarget,
  previewVersion: number,
  pageCount = 1,
) {
  if (target !== 'html') return `preview-${previewVersion}.${target}.zip`
  return pageCount > 1
    ? `preview-${previewVersion}.html.zip`
    : `preview-${previewVersion}.html`
}

export function exportDownloadUrl(
  sessionId: Id<'sessions'>,
  target: ExportTarget,
) {
  return `/api/sessions/${sessionId}/download/${target}`
}
