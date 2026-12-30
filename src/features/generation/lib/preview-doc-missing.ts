/**
 * A registered preview document (`/api/preview-doc/<id>`) lives in one
 * server process's memory for 15 minutes. A deploy or restart, the expiry,
 * or a browser restoring an iframe's previous URL on reload (Safari does)
 * leaves a frame pointing at a document the server no longer holds.
 *
 * Instead of a dead-end "not found" text, the server answers with this tiny
 * dark page, which tells the embedding dashboard which document is missing;
 * the dashboard re-registers it (or puts the frame back on the document it
 * should show) — see `GeneratedModulePreview`.
 */
export const PREVIEW_DOC_MISSING_MESSAGE = 'ship-fast-preview-doc-missing'

export type PreviewDocMissingMessage = {
  type: typeof PREVIEW_DOC_MISSING_MESSAGE
  docId: string
}

export const isPreviewDocMissingMessage = (
  value: unknown,
): value is PreviewDocMissingMessage =>
  typeof value === 'object' &&
  value !== null &&
  'type' in value &&
  value.type === PREVIEW_DOC_MISSING_MESSAGE &&
  'docId' in value &&
  typeof value.docId === 'string'

/** The 404 page: dark (no white flash), and it reports itself to the parent. */
export const previewDocMissingPage = (docId: string): string => {
  // JSON.stringify of a route param, with `<` escaped so it cannot close the
  // script element.
  const message = JSON.stringify({
    type: PREVIEW_DOC_MISSING_MESSAGE,
    docId,
  }).replace(/</g, '\\u003c')
  return `<!doctype html><html style="background:#09090b"><head><meta charset="utf-8"><title></title></head><body><script>try{parent.postMessage(${message},'*')}catch(e){}</script></body></html>`
}
