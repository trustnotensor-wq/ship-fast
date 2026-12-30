/**
 * Media evidence observability — typed events, quota diagnostics, and
 * placement-specific session-linked evidence.
 *
 * Every content-bearing media placement emits a structured event at each
 * pipeline stage: intent creation, provider search, validation, selection,
 * rejection, omission, and regeneration. The events are logged via the
 * project's structured logger (`src/lib/logger.ts`) which automatically
 * redacts API keys and other sensitive values via `REDACTED_KEY_PATTERN`.
 *
 * Evidence objects are attached to each placement and persist for the
 * session lifetime. They are keyed by (sessionId, placementId) and contain
 * intent, provider results, validation decisions, and final outcome.
 */

import { createLogger } from '@/lib/logger'

/* ------------------------------------------------------------------ */
/*  Event types                                                        */
/* ------------------------------------------------------------------ */

export type MediaEventType =
  | 'intent_created'
  | 'provider_search_started'
  | 'provider_search_completed'
  | 'validation_started'
  | 'validation_completed'
  | 'selection_made'
  | 'selection_rejected'
  | 'selection_omitted'
  | 'regeneration_triggered'

export interface MediaEvent {
  event: MediaEventType
  /** Unique per-placement identifier. */
  placementId: string
  /** Session this placement belongs to. */
  sessionId: string
  /** The normalized intent key (for cache correlation). */
  normalizedKey: string
  /** Core subject of the media intent. */
  query: string
  /** Provider(s) searched — pexels, unsplash, or both. */
  providers: string[]
  /** How long the provider search took in ms. */
  searchLatencyMs?: number
  /** Number of candidates returned by providers. */
  candidatesReturned?: number
  /** Provider rate-limit / quota metadata. */
  quotaMetadata?: QuotaMetadata
  /** Validation confidence score (0-1). */
  validationConfidence?: number
  /** Validation rejection reason, if applicable. */
  rejectionReason?: string
  /** Whether the selection was an override (user-directed). */
  wasUserOverride?: boolean
  /** Number of controlled relaxations attempted. */
  relaxationCount?: number
  /** Final outcome of the placement. */
  outcome?: 'selected' | 'omitted' | 'regenerated'
  /** Timestamp in ms (Date.now()). */
  timestamp: number
  /** Whether this search hit the candidate cache. */
  cacheHit?: boolean
}

/** Rate-limit and quota metadata from an upstream provider response. */
export interface QuotaMetadata {
  /** Provider name — "pexels" or "unsplash". */
  provider: string
  /** Remaining requests in the current rate-limit window. */
  remainingRequests?: number
  /** Total quota for the current window. */
  totalQuota?: number
  /** Seconds until the rate-limit window resets. */
  resetInSeconds?: number
  /** The numeric HTTP status code from the provider. */
  httpStatus: number
  /** Whether the response indicates throttling (429). */
  isThrottled: boolean
}

/* ------------------------------------------------------------------ */
/*  Logger helpers                                                     */
/* ------------------------------------------------------------------ */

const LOG = createLogger('media-evidence')

/** Emit a structured media event and attach it to session evidence. */
export function emitMediaEvent(
  event: Omit<MediaEvent, 'timestamp'>,
): MediaEvent {
  const full: MediaEvent = { ...event, timestamp: Date.now() }

  // Log at the appropriate level.
  switch (event.event) {
    case 'intent_created':
      LOG.info('Media intent created', {
        placementId: event.placementId,
        query: event.query,
        normalizedKey: event.normalizedKey,
        providers: event.providers,
      })
      break
    case 'provider_search_started':
      LOG.info('Provider search started', {
        placementId: event.placementId,
        providers: event.providers,
      })
      break
    case 'provider_search_completed':
      LOG.info('Provider search completed', {
        placementId: event.placementId,
        searchLatencyMs: event.searchLatencyMs,
        candidatesReturned: event.candidatesReturned,
        cacheHit: event.cacheHit,
        quotaMetadata: event.quotaMetadata,
      })
      break
    case 'validation_started':
      LOG.info('Validation started', {
        placementId: event.placementId,
        confidence: event.validationConfidence,
      })
      break
    case 'validation_completed':
      LOG.info('Validation completed', {
        placementId: event.placementId,
        confidence: event.validationConfidence,
        rejectionReason: event.rejectionReason,
      })
      break
    case 'selection_made':
      LOG.info('Selection made', {
        placementId: event.placementId,
        wasUserOverride: event.wasUserOverride,
        outcome: event.outcome,
        relaxationCount: event.relaxationCount,
      })
      break
    case 'selection_rejected':
      LOG.warn('Selection rejected', {
        placementId: event.placementId,
        rejectionReason: event.rejectionReason,
      })
      break
    case 'selection_omitted':
      LOG.info('Selection omitted', {
        placementId: event.placementId,
        reason: event.rejectionReason,
        outcome: event.outcome,
      })
      break
    case 'regeneration_triggered':
      LOG.info('Regeneration triggered', {
        placementId: event.placementId,
        reason: event.rejectionReason,
        placementSpecific: true,
      })
      break
  }

  // Attach to session evidence store.
  attachToEvidence(full)

  return full
}

/* ------------------------------------------------------------------ */
/*  Session-linked placement evidence                                  */
/* ------------------------------------------------------------------ */

interface PlacementEvidence {
  placementId: string
  sessionId: string
  normalizedKey: string
  query: string
  providers: string[]
  events: MediaEvent[]
  outcome: 'selected' | 'omitted' | 'regenerated' | 'pending'
  /**
   * Whether this placement is essential (required for the page to be
   * complete) — essential placements cannot be omitted.
   */
  essential: boolean
  /** The selected media URL, if one was chosen. */
  selectedImageUrl?: string
  /** Provider attribution for the selected image. */
  selectedAttribution?: {
    source: 'pexels' | 'unsplash'
    photographer: string
    profileUrl: string
    photoUrl: string
  }
  /**
   * Number of controlled relaxations attempted during validation.
   */
  relaxationCount: number
  /**
   * Rejection reason for this placement, if it was rejected or omitted.
   */
  rejectionReason?: string
}

/**
 * Evidence store — maps (sessionId, placementId) → PlacementEvidence.
 *
 * Evidence is placement-specific: each placement in a session gets its own
 * evidence record keyed by placementId. The same provider results can produce
 * different evidence for different placements because the selection decision
 * depends on placement context (orientation, purpose, essentiality).
 */
const evidenceStore = new Map<string, PlacementEvidence>()

/** Derive the evidence map key for a (sessionId, placementId) pair. */
function evidenceKey(sessionId: string, placementId: string): string {
  return `${sessionId}::${placementId}`
}

/**
 * Get or create evidence for a placement. Call this at intent creation time
 * to establish the placement's evidence record before the pipeline starts.
 */
export function getOrCreatePlacementEvidence(
  sessionId: string,
  placementId: string,
  query: string,
  providers: string[],
  normalizedKey: string,
  essential: boolean,
): PlacementEvidence {
  const key = evidenceKey(sessionId, placementId)
  let ev = evidenceStore.get(key)
  if (!ev) {
    ev = {
      placementId,
      sessionId,
      normalizedKey,
      query,
      providers,
      events: [],
      outcome: 'pending',
      essential,
      relaxationCount: 0,
    }
    evidenceStore.set(key, ev)
  }
  return ev
}

/**
 * Append an event to the placement's evidence record.
 */
function attachToEvidence(event: MediaEvent): void {
  const key = evidenceKey(event.sessionId, event.placementId)
  const ev = evidenceStore.get(key)
  if (ev) {
    ev.events.push(event)
    if (event.outcome) {
      ev.outcome = event.outcome
    }
    if (event.relaxationCount !== undefined) {
      ev.relaxationCount = event.relaxationCount
    }
  }
}

/**
 * Attach selected image metadata to evidence.
 */
export function attachSelectionEvidence(
  sessionId: string,
  placementId: string,
  imageUrl: string,
  attribution: PlacementEvidence['selectedAttribution'],
): void {
  const key = evidenceKey(sessionId, placementId)
  const ev = evidenceStore.get(key)
  if (ev) {
    ev.selectedImageUrl = imageUrl
    ev.selectedAttribution = attribution
    ev.outcome = 'selected'
  }
}

/**
 * Attach rejection / omission metadata.
 */
export function attachRejectionEvidence(
  sessionId: string,
  placementId: string,
  reason: string,
): void {
  const key = evidenceKey(sessionId, placementId)
  const ev = evidenceStore.get(key)
  if (ev) {
    ev.rejectionReason = reason
    // outcome is set by emitMediaEvent via 'selection_omitted'
  }
}

/**
 * Retrieve all evidence for a session. Returns a snapshot.
 */
export function getSessionEvidence(sessionId: string): PlacementEvidence[] {
  const result: PlacementEvidence[] = []
  for (const [, ev] of evidenceStore) {
    if (ev.sessionId === sessionId) {
      result.push({ ...ev })
    }
  }
  return result
}

/**
 * Get evidence for a specific placement.
 */
export function getPlacementEvidence(
  sessionId: string,
  placementId: string,
): PlacementEvidence | undefined {
  const key = evidenceKey(sessionId, placementId)
  return evidenceStore.get(key)
}

/**
 * Purge evidence for a session. Call when the session is deleted.
 */
export function purgeSessionEvidence(sessionId: string): void {
  for (const [key, ev] of evidenceStore) {
    if (ev.sessionId === sessionId) {
      evidenceStore.delete(key)
    }
  }
}

/**
 * Get evidence store stats.
 */
export function getEvidenceStats(): {
  totalPlacements: number
  totalSessions: number
  selected: number
  omitted: number
  regenerated: number
} {
  let selected = 0
  let omitted = 0
  let regenerated = 0
  const sessions = new Set<string>()
  for (const ev of evidenceStore.values()) {
    sessions.add(ev.sessionId)
    if (ev.outcome === 'selected') selected++
    else if (ev.outcome === 'omitted') omitted++
    else if (ev.outcome === 'regenerated') regenerated++
  }
  return {
    totalPlacements: evidenceStore.size,
    totalSessions: sessions.size,
    selected,
    omitted,
    regenerated,
  }
}
