import type { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { createLogger } from '@/lib/logger'
import { captureSiteScreens } from './html-ssr-capture'
import { previewImageContentType } from './preview-image-content-type'

const logger = createLogger('gallery.preview.generation')

type PreviewGenerationClient = Pick<ConvexHttpClient, 'mutation'> &
  Partial<Pick<ConvexHttpClient, 'setAuth'>>

const pendingGenerations = new Map<
  string,
  Promise<GalleryPreviewImageGenerationResult>
>()

export type GalleryPreviewImageGenerationInput = {
  anonymousOwnerSecret?: string
  bearerToken?: string
  cacheVersion: string
  sessionId: string
}

export type GalleryPreviewImageGenerationResult =
  | { status: 'stored' }
  | { status: 'stale' }
  | { status: 'not_found' }
  | { status: 'forbidden' }
  | { status: 'failed' }

export type GalleryPreviewImageGenerationDeps = {
  /**
   * server-side, building the same HTML shell as the dashboard preview,
   * deps load via CDN;
   */
  capturePng?: (sessionId: string) => Promise<Uint8Array>
  client?: PreviewGenerationClient
  fetch?: typeof fetch
}

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

/**
 * The stored preview image is the thumbnail of the one settled site capture
 * (`captureSiteScreens`): the first 1280×800 screen of the page after its
 * loader left, as an 800×500 JPEG — the same picture Slack and the vision
 * judge see.
 */
export const captureGalleryPreviewPng = async (
  sessionId: string,
): Promise<Uint8Array> => {
  const screens = await captureSiteScreens(sessionId)
  if (screens !== null) return screens.thumbnail

  throw new Error(
    'Gallery capture failed: Browserless screenshot unavailable. Ensure the session has htmlSource and BROWSERLESS_TOKEN is configured.',
  )
}

const errorResult = (
  error: unknown,
  input: GalleryPreviewImageGenerationInput,
): GalleryPreviewImageGenerationResult => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('STALE_PREVIEW_VERSION')) return { status: 'stale' }
  if (message.includes('FORBIDDEN')) return { status: 'forbidden' }
  if (message.includes('NOT_FOUND')) return { status: 'not_found' }
  logger.error('preview generation failed', {
    sessionId: input.sessionId,
    cacheVersion: input.cacheVersion,
    error: message,
    name: error instanceof Error ? error.name : undefined,
  })
  return { status: 'failed' }
}

const readStorageId = (value: unknown): Id<'_storage'> | null =>
  value !== null &&
  typeof value === 'object' &&
  'storageId' in value &&
  typeof value.storageId === 'string'
    ? (value.storageId as Id<'_storage'>)
    : null

const generatePreviewImage = async (
  input: GalleryPreviewImageGenerationInput,
  deps: GalleryPreviewImageGenerationDeps,
): Promise<GalleryPreviewImageGenerationResult> => {
  const client = deps.client ?? createRuntimeConvexHttpClient(30_000)
  // Do NOT set the bearer token on the Convex client here. The server-side
  // generation path uses verifyServerSecret (GALLERY_PREVIEW_MUTATION_SECRET)
  // for authorization, not Clerk identity. Setting an invalid/expired bearer
  // token causes Convex to reject the mutation before verifyServerSecret even
  // runs, turning every POST fallback into a 503 "failed".
  const sessionId = input.sessionId as Id<'sessions'>
  const secret = process.env.GALLERY_PREVIEW_MUTATION_SECRET
  if (typeof secret !== 'string' || secret.length === 0) {
    logger.error(
      'GALLERY_PREVIEW_MUTATION_SECRET missing — generation forbidden',
    )
    return { status: 'forbidden' }
  }
  const mutationArgs = {
    cacheVersion: input.cacheVersion,
    secret,
    sessionId,
  }

  try {
    // Prove the version is current before spending renderer time. The write
    // path is server-only (secret above): generate-on-miss must work for any
    // gallery visitor, so ownership cannot be the gate here.
    const uploadUrl = await client.mutation(
      api.gallery_preview_images.generateUploadUrl,
      mutationArgs,
    )
    const png = await (deps.capturePng ?? captureGalleryPreviewPng)(
      input.sessionId,
    )
    if (png === null || png.byteLength === 0) {
      logger.error('capture returned empty png', {
        sessionId: input.sessionId,
        cacheVersion: input.cacheVersion,
      })
      return { status: 'failed' }
    }
    const contentType = previewImageContentType(png)
    const upload = await (deps.fetch ?? fetch)(uploadUrl, {
      body: new Blob([toArrayBuffer(png)], { type: contentType }),
      headers: { 'Content-Type': contentType },
      method: 'POST',
    })
    if (!upload.ok) {
      logger.error('storage upload non-ok', {
        sessionId: input.sessionId,
        status: upload.status,
        statusText: upload.statusText,
      })
      return { status: 'failed' }
    }
    const storageId = readStorageId(await upload.json())
    if (storageId === null) {
      logger.error('storage upload returned no storageId', {
        sessionId: input.sessionId,
      })
      return { status: 'failed' }
    }
    const committed = await client.mutation(api.gallery_preview_images.commit, {
      ...mutationArgs,
      contentType,
      size: png.byteLength,
      storageId,
    })
    return committed.status === 'stale'
      ? { status: 'stale' }
      : { status: 'stored' }
  } catch (error) {
    return errorResult(error, input)
  }
}

/**
 * Generate and persist a screenshot only from a dashboard save/revision event.
 * GET consumers intentionally never call this worker.
 */
export const generateGalleryPreviewImage = async (
  input: GalleryPreviewImageGenerationInput,
  deps: GalleryPreviewImageGenerationDeps = {},
): Promise<GalleryPreviewImageGenerationResult> => {
  const key = `${input.sessionId}:${input.cacheVersion}`
  const pending = pendingGenerations.get(key)
  if (pending) return await pending
  const generation = generatePreviewImage(input, deps).finally(() => {
    pendingGenerations.delete(key)
  })
  pendingGenerations.set(key, generation)
  return await generation
}
