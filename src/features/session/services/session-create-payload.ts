import { readFirstTouchUtm } from '@/features/attribution/lib/utm'
import { ownerSecretHeaders } from '@/shared/http/owner-secret'
import type { PromptStyle } from '@/lib/home/prompt-style'
import {
  normalizeMoodboard,
  type Moodboard,
} from '@/features/session/services/moodboard'

export type SessionCreateRandomBytes = (bytes: Uint8Array) => Uint8Array

export type BuildCreateSessionPayloadInput = {
  prompt: string
  /**
   * Concrete code when the user picked a language or the classifier verdict
   * already landed; `null` means "submitted before the verdict" and the
   * server resolves the language via Jev. `null` never means "English".
   */
  preferredLanguage: string | null
  anonymousOwnerSecret: string
  anonymousClientId?: string
  workspace: string
  /** One public website used only for server-side Moodboard extraction. */
  designReferenceUrl?: string
  designReferenceUrls?: string[]
  designReferenceNotes?: string
  moodboard?: Moodboard
  cloneUrl?: string
  isDraft?: boolean
  makePrivate?: boolean
  promptStyle?: PromptStyle
  /** Snapshot of the custom system prompt when promptStyle is 'custom'. */
  customSystemPrompt?: string
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  )
}

const ANONYMOUS_CLIENT_ID_STORAGE_KEY = 'ship-fast-anon-client-id'

export function createAnonymousClientId(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  getRandomValues?: SessionCreateRandomBytes,
): string {
  const existing = storage.getItem(ANONYMOUS_CLIENT_ID_STORAGE_KEY)
  if (existing) return existing
  const next = `anon_${createSessionWorkspaceKey(getRandomValues).replace(/^workspace_/, '')}`
  storage.setItem(ANONYMOUS_CLIENT_ID_STORAGE_KEY, next)
  return next
}

// Read-only: returns the existing guest client id without minting one. A
// browser that never generated as a guest has nothing to claim.
export const readAnonymousClientId = (
  storage: Pick<Storage, 'getItem'>,
): string | undefined =>
  storage.getItem(ANONYMOUS_CLIENT_ID_STORAGE_KEY) || undefined

export function createSessionWorkspaceKey(
  getRandomValues: SessionCreateRandomBytes = (bytes) => {
    crypto.getRandomValues(bytes as Parameters<Crypto['getRandomValues']>[0])
    return bytes
  },
): string {
  const bytes = new Uint8Array(16)
  getRandomValues(bytes)
  return `workspace_${toHex(bytes)}`
}

export function buildCreateSessionPayload({
  prompt,
  preferredLanguage,
  anonymousOwnerSecret,
  anonymousClientId,
  workspace,
  designReferenceUrl,
  designReferenceUrls = [],
  designReferenceNotes = '',
  moodboard,
  cloneUrl = '',
  isDraft,
  makePrivate,
  promptStyle,
  customSystemPrompt,
}: BuildCreateSessionPayloadInput) {
  const refs = designReferenceUrls
    .map((url) => url.trim())
    .filter(Boolean)
    .slice(0, 4)
  const notes = designReferenceNotes.trim()
  const referenceUrl = designReferenceUrl?.trim()
  const normalizedMoodboard = normalizeMoodboard(moodboard)
  const clone = cloneUrl.trim()
  const customTrimmed = customSystemPrompt?.trim()

  return {
    prompt,
    preferredLanguage,
    preferredExportTarget: 'html' as const,
    // Carried on the payload object for the caller's convenience, but split
    // out by `toSessionCreateRequestInit` before the wire body is built: the
    // owner secret is a credential and travels only in the
    // `x-ship-fast-owner-secret` header. See `src/shared/http/owner-secret.ts`.
    anonymousOwnerSecret,
    anonymousClientId,
    workspace,
    ...(isDraft === true ? { isDraft: true } : {}),
    ...(refs.length > 0 ? { designReferenceUrls: refs } : {}),
    ...(referenceUrl ? { designReferenceUrl: referenceUrl } : {}),
    ...(notes ? { designReferenceNotes: notes } : {}),
    ...(normalizedMoodboard ? { moodboard: normalizedMoodboard } : {}),
    ...(clone ? { cloneUrl: clone } : {}),
    ...(makePrivate !== undefined ? { makePrivate } : {}),
    ...(promptStyle !== undefined ? { promptStyle } : {}),
    // Only send customSystemPrompt when it's non-empty AND promptStyle is
    // 'custom' — the server ignores it otherwise, but keeping the wire clean
    // avoids leaking a stale custom prompt in request mirrors/logs.
    ...(promptStyle === 'custom' && customTrimmed
      ? { customSystemPrompt: customTrimmed }
      : {}),
  }
}

/**
 * Splits a create-session payload into the wire body and request headers.
 *
 * The anonymous owner secret is a credential: it is removed from the JSON body
 * and emitted as the canonical `x-ship-fast-owner-secret` header, so it never
 * appears in request-body mirrors, error reporters, or server logs that capture
 * payloads. See `src/shared/http/owner-secret.ts`.
 */
export function toSessionCreateRequestInit(
  payload: ReturnType<typeof buildCreateSessionPayload> & {
    isDraft?: boolean
    makePrivate?: boolean
  },
): { body: string; headers: Record<string, string> } {
  const { anonymousOwnerSecret, ...wireBody } = payload
  // First-touch UTM (e.g. from a /go/$platform link) rides along with the create call.
  const utm = readFirstTouchUtm()
  return {
    body: JSON.stringify(utm ? { ...wireBody, utm } : wireBody),
    headers: ownerSecretHeaders(anonymousOwnerSecret),
  }
}
