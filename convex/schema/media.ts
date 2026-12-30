import { defineTable } from 'convex/server'
import { v } from 'convex/values'

export const mediaTables = {
  // User-uploaded images for inline image swaps. Stored in Convex file
  // storage (storageId → getUrl) and surfaced alongside stock search results
  // in the ImageSwapPopover.
  userImages: defineTable({
    sessionId: v.id('sessions'),
    storageId: v.id('_storage'),
    // Original filename for display (optional — browsers may not provide one)
    filename: v.optional(v.string()),
    // MIME type of the uploaded file (image/png, image/jpeg, …)
    contentType: v.string(),
    // File size in bytes (for quota / display)
    size: v.number(),
    createdAt: v.number(),
  }).index('by_sessionId', ['sessionId']),

  // One cached public-gallery preview PNG per session. The blob lives in
  // Convex file storage; this row is replaced in-place when session updatedAt
  // changes so storage grows by session count, not by every cache-bust version.
  galleryPreviewImages: defineTable({
    sessionId: v.id('sessions'),
    storageId: v.id('_storage'),
    cacheVersion: v.string(),
    contentType: v.string(),
    size: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_sessionId', ['sessionId']),

  // Pollinations.ai generated image cache. Keyed by a deterministic
  // cacheKey (prompt|w|h|seed|model) so repeated requests for the same
  // alt-text-derived prompt are served from Convex file storage instead of
  // hitting the rate-limited Pollinations API. The blob lives in file storage;
  // this row is upserted in-place by cacheKey.
  pollinationsImageCache: defineTable({
    cacheKey: v.string(),
    storageId: v.id('_storage'),
    contentType: v.string(),
    size: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_cacheKey', ['cacheKey']),

  // Dashboard / published-site preview documents served at
  // `/api/preview-doc/<hash>`. Content-addressed (sha256 of the HTML), so an
  // identical document is stored once and its address keeps resolving across
  // deploys, restarts and browser restores. The blob lives in file storage;
  // rows unused for 30 days are purged by a daily cron.
  previewDocuments: defineTable({
    hash: v.string(),
    storageId: v.id('_storage'),
    size: v.number(),
    createdAt: v.number(),
    // Refreshed at most once a day when the document is served/registered.
    lastUsedAt: v.number(),
  })
    .index('by_hash', ['hash'])
    .index('by_lastUsedAt', ['lastUsedAt']),
}
