import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Signed, expiring capability for downloading one export artifact.
 *
 * The previous download URL was `/api/sessions/<id>/download/<target>` — fully
 * predictable from a session id, with no expiry and no way to revoke it. A
 * grant fixes all three: it is unguessable without the signing key, it stops
 * working at a fixed instant, and it is bound tightly enough that it cannot be
 * repointed at a different session, target, artifact version, or actor.
 *
 * Design notes that matter for the security argument:
 *
 *  - **Bind everything the grant authorises.** Session, target, actor class,
 *    and artifact version are all inside the signed payload. A grant for the
 *    free HTML export of session A cannot be edited into a grant for the paid
 *    Lakebed export of session B — every field is covered by the MAC.
 *  - **Verify before lookup.** Signature and expiry are checked before the
 *    session is read, so an attacker cannot use download URLs as an oracle for
 *    which session ids exist.
 *  - **Constant-time comparison.** A byte-wise `===` on the MAC returns as soon
 *    as two characters differ, which leaks how much of a forgery is correct.
 *  - **Version binding is the revocation hook.** Regenerating a preview bumps
 *    the artifact version, which invalidates every outstanding grant for the
 *    old artifact without tracking them individually.
 */

/** The contracted grant lifetime: exactly one hour. */
export const DOWNLOAD_GRANT_TTL_MS = 60 * 60 * 1000

/** Version tag, so the payload format can change without ambiguity. */
export const DOWNLOAD_GRANT_VERSION = 'v1'

/**
 * Whether the grant was issued to a signed-in user or to an anonymous owner.
 *
 * Included in the signature so a grant minted for an anonymous owner cannot be
 * replayed as though it carried a signed-in user's entitlements.
 */
export type DownloadActorClass = 'user' | 'anonymous' | 'admin'

export type DownloadGrantClaims = {
  sessionId: string
  target: string
  actorClass: DownloadActorClass
  /** Stable identifier for the entitled actor (user id or owner-secret hash). */
  actorId: string
  /** Artifact version the grant authorises. */
  artifactVersion: number
  /** Single-use nonce, so two grants issued in the same millisecond differ. */
  nonce: string
  /** Absolute expiry, milliseconds since epoch. */
  expiresAt: number
}

export type DownloadGrantFailure =
  | 'malformed'
  | 'unsupported_version'
  | 'bad_signature'
  | 'expired'

export type DownloadGrantVerification =
  | { ok: true; claims: DownloadGrantClaims }
  | { ok: false; reason: DownloadGrantFailure }

const encoder = new TextEncoder()

const base64UrlEncode = (value: string): string =>
  Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const base64UrlDecode = (value: string): string | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length === 0) return null
  const padded = value.replace(/-/g, '+').replace(/_/g, '/')
  try {
    return Buffer.from(
      padded.padEnd(Math.ceil(padded.length / 4) * 4, '='),
      'base64',
    ).toString('utf8')
  } catch {
    return null
  }
}

/**
 * Field separator.
 *
 * It must be a character `encodeURIComponent` escapes, so no field value can
 * ever contain it unescaped. `.` looks like the obvious choice and is the wrong
 * one: `encodeURIComponent` leaves `.` untouched, so a session id or target
 * containing a dot would shift every field after it. That is not forgeable —
 * the MAC covers the whole payload — but it would silently produce grants that
 * never verify, which is a bug that only appears once some customer's data
 * happens to contain a dot.
 */
const FIELD_SEPARATOR = '|'

/**
 * Canonical, order-independent serialization of the claims.
 *
 * Signing a JSON object with implementation-defined key order would let two
 * different byte strings represent the same claims, and a verifier that
 * re-serialized differently would reject valid grants. Fixed field order, and
 * a separator that cannot appear unescaped in any field, removes both problems.
 */
function canonicalPayload(claims: DownloadGrantClaims): string {
  return [
    DOWNLOAD_GRANT_VERSION,
    encodeURIComponent(claims.sessionId),
    encodeURIComponent(claims.target),
    encodeURIComponent(claims.actorClass),
    encodeURIComponent(claims.actorId),
    String(claims.artifactVersion),
    encodeURIComponent(claims.nonce),
    String(claims.expiresAt),
  ].join(FIELD_SEPARATOR)
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(payload, 'utf8')
    .digest('base64url')
}

/** Constant-time MAC comparison that never short-circuits on length either. */
function macsMatch(a: string, b: string): boolean {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  if (left.length !== right.length) {
    // Still burn a comparison so the timing profile does not distinguish a
    // wrong-length MAC from a wrong-value MAC.
    timingSafeEqual(left, left)
    return false
  }
  return timingSafeEqual(left, right)
}

export type IssueDownloadGrantInput = Omit<
  DownloadGrantClaims,
  'expiresAt' | 'nonce'
> & {
  nonce: string
  /** Issue time; expiry is always exactly `DOWNLOAD_GRANT_TTL_MS` later. */
  issuedAt: number
  secret: string
}

/**
 * Mints a grant. Callers must have already validated ownership and
 * entitlement — a grant is the *record* of that decision, never the decision.
 */
export function issueDownloadGrant(input: IssueDownloadGrantInput): string {
  if (!input.secret) {
    throw new Error('A download grant signing secret is required.')
  }
  const claims: DownloadGrantClaims = {
    sessionId: input.sessionId,
    target: input.target,
    actorClass: input.actorClass,
    actorId: input.actorId,
    artifactVersion: input.artifactVersion,
    nonce: input.nonce,
    expiresAt: input.issuedAt + DOWNLOAD_GRANT_TTL_MS,
  }
  const payload = canonicalPayload(claims)
  return `${base64UrlEncode(payload)}.${sign(payload, input.secret)}`
}

/**
 * Verifies a grant's signature and expiry.
 *
 * Deliberately performs no database access: this runs before any session
 * lookup so an unsigned or expired token cannot be used to probe which session
 * ids exist. Ownership, entitlement, and live deletion state are checked by the
 * caller *after* this returns `ok`.
 *
 * Expiry boundary is half-open, matching the cache TTL contract: valid while
 * `now < expiresAt`, expired at exactly `expiresAt`.
 */
export function verifyDownloadGrant(
  token: string,
  options: { secret: string; now: number },
): DownloadGrantVerification {
  if (!options.secret) return { ok: false, reason: 'bad_signature' }
  if (typeof token !== 'string' || token.length === 0) {
    return { ok: false, reason: 'malformed' }
  }

  const separator = token.lastIndexOf('.')
  if (separator <= 0 || separator === token.length - 1) {
    return { ok: false, reason: 'malformed' }
  }

  const encodedPayload = token.slice(0, separator)
  const providedMac = token.slice(separator + 1)
  const payload = base64UrlDecode(encodedPayload)
  if (payload === null) return { ok: false, reason: 'malformed' }

  const parts = payload.split(FIELD_SEPARATOR)
  if (parts.length !== 8) return { ok: false, reason: 'malformed' }
  if (parts[0] !== DOWNLOAD_GRANT_VERSION) {
    return { ok: false, reason: 'unsupported_version' }
  }

  // Signature first: an expired-but-unsigned token must not be distinguishable
  // from an expired signed one, and nothing downstream should ever act on
  // claims whose integrity has not been established.
  if (!macsMatch(providedMac, sign(payload, options.secret))) {
    return { ok: false, reason: 'bad_signature' }
  }

  const artifactVersion = Number(parts[5])
  const expiresAt = Number(parts[7])
  if (!Number.isFinite(artifactVersion) || !Number.isFinite(expiresAt)) {
    return { ok: false, reason: 'malformed' }
  }

  if (options.now >= expiresAt) return { ok: false, reason: 'expired' }

  return {
    ok: true,
    claims: {
      sessionId: decodeURIComponent(parts[1] ?? ''),
      target: decodeURIComponent(parts[2] ?? ''),
      actorClass: decodeURIComponent(parts[3] ?? '') as DownloadActorClass,
      actorId: decodeURIComponent(parts[4] ?? ''),
      artifactVersion,
      nonce: decodeURIComponent(parts[6] ?? ''),
      expiresAt,
    },
  }
}

/** Builds the download URL carrying a grant. */
export function downloadUrlWithGrant(
  sessionId: string,
  target: string,
  grant: string,
): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/download/${encodeURIComponent(target)}?grant=${encodeURIComponent(grant)}`
}
