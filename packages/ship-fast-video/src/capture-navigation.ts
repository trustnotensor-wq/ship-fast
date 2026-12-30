/**
 * Main-document HTTP status for the capture browser's navigations.
 *
 * `CdpTarget.navigate` only waits for `document.readyState`; it never looks at
 * the HTTP status. A preview-raw 404 body therefore reached the blank-page
 * check and surfaced as the misleading "Page has no visible content" (staging,
 * October). The capture listens to `Network.responseReceived`, records the
 * main frame's document response, and fails with the real status instead.
 */

type ResponseReceivedParams = Record<string, unknown>

const readDocumentResponse = (
  params: ResponseReceivedParams,
): { frameId?: string; status: number; url: string } | null => {
  if (params.type !== 'Document') return null
  const response = params.response
  if (typeof response !== 'object' || response === null) return null
  if (!('status' in response) || typeof response.status !== 'number')
    return null
  const url =
    'url' in response && typeof response.url === 'string' ? response.url : ''
  const frameId =
    typeof params.frameId === 'string' ? params.frameId : undefined
  return { frameId, status: response.status, url }
}

export type DocumentStatusRecorder = {
  /** Forget the previous navigation's status (call before each navigate). */
  reset: () => void
  /** `Network.responseReceived` handler. */
  onResponseReceived: (params: ResponseReceivedParams) => void
  /** Main-document status of the latest navigation, if one was observed. */
  status: () => number | undefined
}

/**
 * Records the first `Document` response of each navigation. When the main
 * frame id is known only that frame counts (iframes are ignored); otherwise
 * the first document response wins, which is the top-level document because
 * subframes cannot load before their parent document arrives.
 */
export const createDocumentStatusRecorder = (
  mainFrameId?: string,
): DocumentStatusRecorder => {
  let recorded: number | undefined
  return {
    reset: () => {
      recorded = undefined
    },
    onResponseReceived: (params) => {
      if (recorded !== undefined) return
      const doc = readDocumentResponse(params)
      if (!doc) return
      if (mainFrameId && doc.frameId && doc.frameId !== mainFrameId) return
      recorded = doc.status
    },
    status: () => recorded,
  }
}

/**
 * The error a non-2xx main-document status should fail the capture with, or
 * null when the status is 2xx or was not observed (the blank-content check
 * still applies then).
 */
export const previewNavigationError = (
  status: number | undefined,
  url: string,
): Error | null =>
  status === undefined || (status >= 200 && status < 300)
    ? null
    : new Error(`preview-raw returned HTTP ${status} for ${url}`)
