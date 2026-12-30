export type ExportTarget = 'html' | 'react' | 'next' | 'lakebed' | 'convex'

// v3/v32: every page of a multi-page site ships (html/react/next/lakebed).
const exportGeneratorRevisions: Record<ExportTarget, string> = {
  html: 'html-export-v3',
  react: 'react-export-v3',
  next: 'next-export-v3',
  lakebed: 'lakebed-export-v32',
  convex: 'convex-export-v1',
}

export function exportGeneratorRevision(target: ExportTarget): string {
  return exportGeneratorRevisions[target]
}
