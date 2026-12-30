/**
 * Identity of the preview *surface*: which session / page / locale it shows.
 *
 * Deliberately excludes previewVersion. Keying the mounted preview (or its
 * readiness gate) on the version tears the iframe down on every AI edit — a
 * blank flash and a scroll reset to the top. A new version of the same
 * surface is a prop change: GeneratedModulePreview loads it in a hidden
 * second frame and swaps after restoring route + scroll.
 */
export const getPreviewIdentityKey = (
  activeSessionId: string | undefined,
  activePreviewPage: string | null | undefined,
  activePreviewLocale: string | null | undefined,
): string =>
  JSON.stringify([activeSessionId, activePreviewPage, activePreviewLocale])
