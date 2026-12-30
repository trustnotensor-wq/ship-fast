import { describe, expect, it } from 'vite-plus/test'

import {
  createDocumentStatusRecorder,
  previewNavigationError,
} from './capture-navigation'

const url = 'https://staging.ship-fast.ai/api/sessions/abc/preview-raw'

const documentResponse = (status: number, frameId = 'main') => ({
  type: 'Document',
  frameId,
  response: { url, status },
})

describe('previewNavigationError', () => {
  it('names the HTTP status and URL for a non-2xx document', () => {
    expect(previewNavigationError(404, url)?.message).toBe(
      `preview-raw returned HTTP 404 for ${url}`,
    )
    expect(previewNavigationError(500, url)?.message).toBe(
      `preview-raw returned HTTP 500 for ${url}`,
    )
    expect(previewNavigationError(302, url)?.message).toBe(
      `preview-raw returned HTTP 302 for ${url}`,
    )
  })

  it('passes 2xx and unobserved statuses through to the content check', () => {
    expect(previewNavigationError(200, url)).toBeNull()
    expect(previewNavigationError(204, url)).toBeNull()
    expect(previewNavigationError(undefined, url)).toBeNull()
  })
})

describe('createDocumentStatusRecorder', () => {
  it('records the main-frame document status and ignores subresources', () => {
    const recorder = createDocumentStatusRecorder('main')
    recorder.onResponseReceived({
      type: 'Script',
      frameId: 'main',
      response: { url: `${url}/app.js`, status: 500 },
    })
    recorder.onResponseReceived(documentResponse(404))
    recorder.onResponseReceived(documentResponse(200, 'iframe'))
    expect(recorder.status()).toBe(404)
  })

  it('ignores iframe documents when the main frame id is known', () => {
    const recorder = createDocumentStatusRecorder('main')
    recorder.onResponseReceived(documentResponse(404, 'iframe'))
    recorder.onResponseReceived(documentResponse(200))
    expect(recorder.status()).toBe(200)
  })

  it('takes the first document when the main frame id is unknown', () => {
    const recorder = createDocumentStatusRecorder()
    recorder.onResponseReceived(documentResponse(404, 'x'))
    recorder.onResponseReceived(documentResponse(200, 'y'))
    expect(recorder.status()).toBe(404)
  })

  it('reset starts a fresh navigation', () => {
    const recorder = createDocumentStatusRecorder('main')
    recorder.onResponseReceived(documentResponse(404))
    recorder.reset()
    expect(recorder.status()).toBeUndefined()
    recorder.onResponseReceived(documentResponse(200))
    expect(recorder.status()).toBe(200)
  })

  it('ignores malformed events', () => {
    const recorder = createDocumentStatusRecorder('main')
    recorder.onResponseReceived({ type: 'Document' })
    recorder.onResponseReceived({
      type: 'Document',
      response: { status: '404' },
    })
    expect(recorder.status()).toBeUndefined()
  })
})
