import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { deleteSessionGraph } from './session_delete_helpers'
import { insertPreviewWithIndex } from './session_preview_index_helpers'
import { getActiveSubscriptionsForUser } from '../billing/billing_generation_quota'
import { timingSafeEqual } from '../timingSafeEqual'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from '../server_secret'

const textEncoder = new TextEncoder()

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export async function hashOwnerSecret(ownerSecret: string): Promise<string> {
  return toHex(
    await crypto.subtle.digest('SHA-256', textEncoder.encode(ownerSecret)),
  )
}

type AuthIdentity = {
  tokenIdentifier?: string
  subject?: string
  email?: string
  name?: string
  nickname?: string
  given_name?: string
  family_name?: string
  first_name?: string
  last_name?: string
  firstName?: string
  lastName?: string
  system_role?: string
  systemRole?: string
}

type AuthCtx = {
  auth: {
    getUserIdentity: () => Promise<AuthIdentity | null>
  }
}

type OptionalAuthCtx = AuthCtx | Pick<QueryCtx, 'db'>

export type DeleteOwnedSessionsInput = {
  anonymousClientId?: string
  sessionId?: Id<'sessions'>
}

export type ClaimAnonymousSessionInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret: string
}

export type ClaimAnonymousSessionsByClientIdInput = {
  anonymousClientId: string
  secret?: string
}

export type ClaimAnonymousSessionsByIpInput = {
  clientIpHash: string
  anonymousClientId?: string
  secret?: string
}

export type SetSessionThemeOverrideInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  themeOverride?: string | null
  themeMode?: 'light' | 'dark' | null
}

export type SetSessionPreferredLanguageInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  preferredLanguage: string
}

export type SessionBrandLogoSelection = {
  name: string
  domain: string | null
  brandId: string | null
  icon: string | null
  logo: string | null
}

export type SetSessionBrandLogoInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  brandLogo: SessionBrandLogoSelection | null
}

export type SetSessionVisibilityInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  isPrivate: boolean
}

export async function getUserId(ctx: AuthCtx) {
  const identity = await ctx.auth.getUserIdentity()
  return identity?.tokenIdentifier ?? identity?.subject
}

/**
 * Role that grants unlimited generation without admin powers.
 *
 * Set `system_role: 'pioneer'` on a Clerk user's publicMetadata (the "convex"
 * JWT template exposes it as a signed claim). Deliberately narrower than
 * `admin`: it lifts generation quotas only and grants NOTHING else — no
 * session-ownership bypass, no private-visibility entitlement, no export
 * paywall bypass, no commerce entitlement, no admin routes.
 */
export const PIONEER_ROLE = 'pioneer'

/**
 * Role of the video worker's reel-capture service account. Grants nothing —
 * no quota lift, no privilege — it only marks the sessions that account
 * creates as `showcaseExcluded` (out of the public gallery listing and the
 * flywheel candidate pool).
 */
export const REEL_CAPTURE_ROLE = 'reel_capture'

/**
 * The subset of role capabilities the generation path needs, resolved from a
 * single read of the Clerk-signed identity.
 *
 * `isAdmin` and `hasUnlimitedGeneration` are separate flags on purpose: admin
 * bypasses quotas AND every privilege check, pioneer bypasses quotas only.
 * Collapsing them into one boolean would silently hand pioneer access to
 * everyone's private sessions.
 */
export type GenerationRoleCapabilities = {
  isAdmin: boolean
  hasUnlimitedGeneration: boolean
  /** Reel-capture service account: its sessions are showcase-excluded. */
  isReelCapture: boolean
}

/**
 * Reads the caller's system role from the Clerk JWT and resolves what it grants.
 *
 * Accepts both `system_role` and `systemRole` claim names so the Clerk JWT
 * template can use either spelling.
 *
 * This is safe as a privilege source because the JWT is signed by Clerk and
 * verified by Convex `auth.config.ts` — no forgeable client-supplied value is
 * involved. Roles are assigned by editing Clerk publicMetadata directly.
 */
export async function getGenerationRoleCapabilities(
  ctx: AuthCtx,
): Promise<GenerationRoleCapabilities> {
  const identity = await ctx.auth.getUserIdentity()
  const role = identity?.system_role ?? identity?.systemRole
  const isAdmin = role === 'admin'
  return {
    isAdmin,
    hasUnlimitedGeneration: isAdmin || role === PIONEER_ROLE,
    isReelCapture: role === REEL_CAPTURE_ROLE,
  }
}

/**
 * Returns true when the authenticated user has an admin role in their Clerk
 * publicMetadata (exposed as a JWT claim via the Clerk "convex" JWT template).
 *
 * Admin users bypass rate limits, quota, the export paywall, AND auth/ownership
 * checks — everything `DISABLE_LIMIT`/`DISABLE_PAYWALL` bypass. Use this for
 * privilege/authorization checks. For quota checks use
 * {@link getGenerationRoleCapabilities} and read `hasUnlimitedGeneration`, so
 * `pioneer` accounts are not silently given admin powers.
 *
 * The super-admin account `hello@ship-fast.ai` has `system_role: admin` set
 * in Clerk publicMetadata, so it is recognized as admin via the standard
 * JWT role claim — no hardcoded email check needed.
 */
export async function isUserAdmin(ctx: AuthCtx): Promise<boolean> {
  return (await getGenerationRoleCapabilities(ctx)).isAdmin
}

export async function getUserEmail(ctx: AuthCtx): Promise<string | undefined> {
  const identity = await ctx.auth.getUserIdentity()
  const email = identity?.email?.trim().toLowerCase()
  return email && email.includes('@') ? email : undefined
}

/**
 * Resolve the authenticated user's display name from the Clerk JWT identity.
 *
 * Checks `name` first (preferred full-name claim), then composes from
 * first/last name fields (snake_case, camelCase, and OIDC standard names),
 * and finally falls back to `nickname`. Returns `undefined` when no name
 * field is present (e.g. the JWT template doesn't expose name claims).
 */
export async function getUserName(ctx: AuthCtx): Promise<string | undefined> {
  const identity = await ctx.auth.getUserIdentity()
  if (!identity) return undefined

  const directName = identity.name?.trim() || undefined
  if (directName) return directName

  const firstName = (
    identity.first_name ??
    identity.firstName ??
    identity.given_name ??
    undefined
  )?.trim()
  const lastName = (
    identity.last_name ??
    identity.lastName ??
    identity.family_name ??
    undefined
  )?.trim()
  const composed = [firstName, lastName].filter(Boolean).join(' ').trim()
  if (composed) return composed

  return identity.nickname?.trim() || undefined
}

export async function isSessionOwner(
  ctx: AuthCtx,
  session: { userId?: string; anonOwnerSecretHash?: string },
  anonymousOwnerSecret?: string,
): Promise<boolean> {
  const userId = await getUserId(ctx)
  const anonymousOwnerSecretHash =
    anonymousOwnerSecret === undefined
      ? undefined
      : await hashOwnerSecret(anonymousOwnerSecret)

  // Constant-time: a plain `===` on hex digests returns as soon as two
  // characters differ, which leaks how much of the digest an attacker has
  // guessed correctly.
  const ownsWithAnonymousSecret =
    session.anonOwnerSecretHash !== undefined &&
    anonymousOwnerSecretHash !== undefined &&
    timingSafeEqual(session.anonOwnerSecretHash, anonymousOwnerSecretHash)

  // Keep the original anonymous credential valid after claimAnonymous links
  // the generation to a signed-in account. This lets the same person continue
  // editing a generation created before signup while still requiring either
  // their authenticated identity or the original ownership credential.
  return (
    (session.userId !== undefined && session.userId === userId) ||
    ownsWithAnonymousSecret
  )
}

export async function assertCanReadOwnedSession(
  ctx: AuthCtx,
  session: {
    userId?: string
    anonOwnerSecretHash?: string
    deletedAt?: number
  },
  anonymousOwnerSecret?: string,
) {
  if (session.deletedAt !== undefined) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Session not found' })
  }
  if (await isUserAdmin(ctx)) return
  ;(await isSessionOwner(ctx, session, anonymousOwnerSecret)) ||
    (() => {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'You do not own this session',
      })
    })()
}

export async function canReadPrivateSession(
  ctx: OptionalAuthCtx,
  session: {
    isPrivate?: boolean
    userId?: string
    anonOwnerSecretHash?: string
    deletedAt?: number
  },
  anonymousOwnerSecret?: string,
): Promise<boolean> {
  if (session.deletedAt !== undefined) return false
  if (session.isPrivate !== true) return true
  if (!('auth' in ctx)) return false
  if (await isUserAdmin(ctx)) return true
  return isSessionOwner(ctx, session, anonymousOwnerSecret)
}

export async function assertCanReadPrivateSession(
  ctx: AuthCtx,
  session: {
    isPrivate?: boolean
    userId?: string
    anonOwnerSecretHash?: string
  },
  anonymousOwnerSecret?: string,
) {
  if (await canReadPrivateSession(ctx, session, anonymousOwnerSecret)) return

  throw new ConvexError({
    code: 'FORBIDDEN',
    message: 'You do not own this session',
  })
}

/**
 * NOTE ON BRUTE FORCE: a failed-attempt counter cannot live in this function.
 * Convex mutations are atomic — throwing FORBIDDEN rolls back every write the
 * mutation made, including the counter increment, so the count would always
 * read zero. Throttling therefore lives at the HTTP layer
 * (`assertOwnerSecretAttemptAllowed` in `src/lib/owner-secret-throttle.ts`),
 * which observes the rejection after the transaction has already unwound.
 *
 * The in-mutation defense is the secret itself: 256 bits from
 * `crypto.getRandomValues`, compared in constant time by `isSessionOwner`.
 */
export async function assertCanMutateSession(
  ctx: AuthCtx,
  session: {
    userId?: string
    anonOwnerSecretHash?: string
    deletedAt?: number
  },
  anonymousOwnerSecret?: string,
) {
  if (session.deletedAt !== undefined) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Session not found' })
  }
  // NOTE: there used to be an `if (areExportPaywallsDisabled()) return` escape
  // here. It was dead code (the helper is hardcoded `false`) but it is a
  // one-line landmine: flipping an export *paywall* switch would have disabled
  // EVERY ownership check in the product. Ownership is never a paywall concern.
  if (await isUserAdmin(ctx)) return
  ;(await isSessionOwner(ctx, session, anonymousOwnerSecret)) ||
    (() => {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'You do not own this session',
      })
    })()
}

export async function deleteOwnedSessions(
  ctx: MutationCtx,
  args: DeleteOwnedSessionsInput,
) {
  const userId = await getUserId(ctx)
  const isAdmin = await isUserAdmin(ctx)

  if (args.sessionId !== undefined) {
    const session = await ctx.db.get(args.sessionId)
    if (session === null || session.deletedAt !== undefined)
      return { deleted: 0 }

    // Admins bypass ownership on the single-session delete path (hover+D on
    // any gallery card). The bulk "delete all my sessions" branch below stays
    // owner-scoped — admin bulk-delete-all-everyone is a catastrophic footgun
    // and is not exposed by any UI. Soft-delete only (deletedAt patch).
    if (!isAdmin) {
      if (userId !== undefined) {
        if (session.userId !== userId) return { deleted: 0 }
      } else {
        if (args.anonymousClientId === undefined) return { deleted: 0 }
        const anonymousClientIdHash = await hashOwnerSecret(
          args.anonymousClientId,
        )
        if (session.anonymousClientIdHash !== anonymousClientIdHash) {
          return { deleted: 0 }
        }
      }
    }

    await deleteSessionGraph(ctx, session._id)
    return { deleted: 1 }
  }

  let sessions: Doc<'sessions'>[] = []
  if (userId !== undefined) {
    sessions = await ctx.db
      .query('sessions')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .filter((q) => q.eq(q.field('deletedAt'), undefined))
      .collect()
  } else if (args.anonymousClientId !== undefined) {
    const anonymousClientIdHash = await hashOwnerSecret(args.anonymousClientId)
    sessions = await ctx.db
      .query('sessions')
      .withIndex('by_anonymousClientIdHash', (index) =>
        index.eq('anonymousClientIdHash', anonymousClientIdHash),
      )
      .filter((q) => q.eq(q.field('deletedAt'), undefined))
      .collect()
  }

  for (const session of sessions) {
    await deleteSessionGraph(ctx, session._id)
  }

  return { deleted: sessions.length }
}

export async function claimAnonymousSession(
  ctx: MutationCtx,
  args: ClaimAnonymousSessionInput,
) {
  const userId = await getUserId(ctx)
  const session = await ctx.db.get(args.sessionId)
  const anonymousOwnerSecretHash = await hashOwnerSecret(
    args.anonymousOwnerSecret,
  )

  userId !== undefined ||
    (() => {
      throw new ConvexError({
        code: 'AUTH_REQUIRED',
        message: 'Sign in to claim this session',
      })
    })()

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  session.userId === undefined ||
    (() => {
      throw new ConvexError({
        code: 'ALREADY_OWNED',
        message: 'Session is already owned',
      })
    })()

  session.anonOwnerSecretHash === anonymousOwnerSecretHash ||
    (() => {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Invalid anonymous owner secret',
      })
    })()

  await ctx.db.patch(args.sessionId, {
    userId,
    anonOwnerSecretHash: undefined,
    updatedAt: Date.now(),
  })

  return { sessionId: args.sessionId }
}

// Link ALL of a caller's anonymous sessions (matched by anonymousClientIdHash)
// to their signed-in userId. Called once on sign-in so the user's /mine view
// and ownership checks follow them across the anon→authenticated transition.
// Skips sessions already owned by anyone (including the caller). Idempotent.
export async function claimAnonymousSessionsByClientId(
  ctx: MutationCtx,
  args: ClaimAnonymousSessionsByClientIdInput,
) {
  // `anonymousClientId` is a browser-local value with no proof attached: a
  // caller who learns or guesses one could transfer somebody else's anonymous
  // sessions onto their own account. Server callers only.
  verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)

  const userId = await getUserId(ctx)
  if (userId === undefined) {
    throw new ConvexError({
      code: 'AUTH_REQUIRED',
      message: 'Sign in to claim anonymous sessions',
    })
  }

  const anonymousClientIdHash = await hashOwnerSecret(args.anonymousClientId)
  const sessions = await ctx.db
    .query('sessions')
    .withIndex('by_anonymousClientIdHash', (index) =>
      index.eq('anonymousClientIdHash', anonymousClientIdHash),
    )
    .collect()

  const now = Date.now()
  let claimed = 0
  for (const session of sessions) {
    if (session.userId !== undefined) continue
    if (session.deletedAt !== undefined) continue
    await ctx.db.patch(session._id, {
      userId,
      anonOwnerSecretHash: undefined,
      updatedAt: now,
    })
    claimed += 1
  }

  // Transfer proof events from the anonymous identity to the signed-in user
  // so the conversion journey state is preserved across the claim.
  const { transferProofEventsOnClaim } = await import('../../proofEvents')
  await transferProofEventsOnClaim(ctx, {
    userId,
    anonymousClientIdHash,
  })

  // Emit a funnel event for the claim stage.
  const { emitFunnelEvent } = await import('../../conversionFunnel')
  await emitFunnelEvent(ctx, {
    eventStage: 'account_complete',
    userId,
    anonymousClientIdHash,
    evidenceClass: 'server',
  })

  return { claimed }
}

// Link the caller's own guest sessions to their signed-in userId. Called on
// sign-in so /mine ownership follows the user across the anon→authenticated
// transition. A session is claimed only when BOTH match:
// - clientIpHash: derived server-side from request headers (unforgeable), so a
//   leaked/guessed anonymousClientId cannot pull sessions from another network;
// - anonymousClientIdHash: the browser's localStorage id, so strangers sharing
//   a carrier CGNAT IPv4 never have their sessions handed to the newcomer
//   (privacy leak in /my-sites + their generations eating the newcomer's
//   per-account daily quota).
// No client id → nothing is claimed. Skips sessions already owned by anyone
// (including the caller) or deleted. Idempotent.
//
// Note: this is for /mine ownership only. loadGenerationAdmission counts
// signed-in quota by the userId bucket and anonymous quota by the IP bucket;
// claiming is not otherwise on the quota critical path.
export async function claimAnonymousSessionsByIp(
  ctx: MutationCtx,
  args: ClaimAnonymousSessionsByIpInput,
) {
  // Verify server secret — the clientIpHash is derived server-side from
  // request headers by the HTTP route, but this mutation is public and
  // could be called directly with an arbitrary clientIpHash to steal
  // anonymous sessions from other IPs.
  //
  // Uses `verifyServerSecret` rather than a hand-rolled comparison: a
  // deployment with the variable set to `""` made `timingSafeEqual('', '')`
  // return true, silently opening this to every anonymous caller.
  verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)

  const userId = await getUserId(ctx)
  if (userId === undefined) {
    throw new ConvexError({
      code: 'AUTH_REQUIRED',
      message: 'Sign in to claim anonymous sessions',
    })
  }

  // Reserve the signup notification atomically with session claiming. The
  // durable marker handles users with no anonymous sessions and makes
  // concurrent claim mutations conflict/retry instead of both notifying.
  const registrationNotification = await ctx.db
    .query('userRegistrationNotifications')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .first()

  let isNewUser = false
  if (registrationNotification === null) {
    // Existing sessions can predate this marker table. Backfill their marker
    // without replaying the historical signup notification.
    const existingUserSession = await ctx.db
      .query('sessions')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .first()
    isNewUser = existingUserSession === null
    await ctx.db.insert('userRegistrationNotifications', {
      userId,
      createdAt: Date.now(),
    })
  }

  const anonymousClientId = args.anonymousClientId?.trim()
  if (!anonymousClientId) return { claimed: 0, isNewUser }

  const anonymousClientIdHash = await hashOwnerSecret(anonymousClientId)
  const sessions = await ctx.db
    .query('sessions')
    .withIndex('by_anonymousClientIdHash', (index) =>
      index.eq('anonymousClientIdHash', anonymousClientIdHash),
    )
    .collect()

  const now = Date.now()
  let claimed = 0
  for (const session of sessions) {
    if (session.clientIpHash !== args.clientIpHash) continue
    if (session.userId?.length) continue
    if (session.deletedAt !== undefined) continue
    await ctx.db.patch(session._id, {
      userId,
      anonOwnerSecretHash: undefined,
      updatedAt: now,
    })
    claimed += 1
  }

  return { claimed, isNewUser }
}

const cloneCurrentPreviewForSettingsChange = async (
  ctx: MutationCtx,
  session: Doc<'sessions'>,
) => {
  if (typeof session.previewVersion !== 'number') return undefined
  const currentPreviewVersion = session.previewVersion

  const preview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', session._id).eq('version', currentPreviewVersion),
    )
    .first()
  if (preview === null) return undefined

  const nextPreviewVersion = currentPreviewVersion + 1
  await insertPreviewWithIndex(ctx, {
    sessionId: session._id,
    version: nextPreviewVersion,
    html: preview.html,
    generatedSource: preview.generatedSource,
    compositionSpecJson: preview.compositionSpecJson,
    siteSpecJson: preview.siteSpecJson,
    source: 'edit',
    createdAt: Date.now(),
  })
  return nextPreviewVersion
}

const pinLegacyDeploymentLocale = async (
  ctx: MutationCtx,
  session: Doc<'sessions'>,
) => {
  const deployment = await ctx.db
    .query('deployments')
    .withIndex('by_sessionId', (index) => index.eq('sessionId', session._id))
    .first()
  if (deployment === null || deployment.locale !== undefined) return

  await ctx.db.patch(deployment._id, {
    locale: session.preferredLanguage?.trim().toLowerCase() || 'en',
  })
}

export async function setSessionThemeOverride(
  ctx: MutationCtx,
  args: SetSessionThemeOverrideInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  const previewVersion = await cloneCurrentPreviewForSettingsChange(
    ctx,
    session,
  )

  await ctx.db.patch(args.sessionId, {
    ...(args.themeOverride === undefined
      ? {}
      : { themeOverride: args.themeOverride ?? undefined }),
    ...(args.themeMode === undefined
      ? {}
      : { themeMode: args.themeMode ?? undefined }),
    ...(previewVersion === undefined ? {} : { previewVersion }),
    updatedAt: Date.now(),
  })
}

export async function setSessionPreferredLanguage(
  ctx: MutationCtx,
  args: SetSessionPreferredLanguageInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  await pinLegacyDeploymentLocale(ctx, session)
  const previewVersion = await cloneCurrentPreviewForSettingsChange(
    ctx,
    session,
  )

  await ctx.db.patch(args.sessionId, {
    preferredLanguage: args.preferredLanguage,
    ...(previewVersion === undefined ? {} : { previewVersion }),
    updatedAt: Date.now(),
  })
}

export async function setSessionBrandLogo(
  ctx: MutationCtx,
  args: SetSessionBrandLogoInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  const previewVersion = await cloneCurrentPreviewForSettingsChange(
    ctx,
    session,
  )

  await ctx.db.patch(args.sessionId, {
    selectedBrandLogo: args.brandLogo ?? undefined,
    ...(previewVersion === undefined ? {} : { previewVersion }),
    updatedAt: Date.now(),
  })
}

/**
 * Toggle a session's visibility between private and public
 * (PRODUCT-SPEC.md item #5: Public/private session toggle).
 *
 * - Setting to public is always allowed for the owner (or admin).
 * - Setting to private requires an active Pro subscription (or admin). A
 *   free user attempting to set private gets a FORBIDDEN error so the UI can
 *   prompt them to upgrade rather than silently ignoring the request.
 */
export async function setSessionVisibility(
  ctx: MutationCtx,
  args: SetSessionVisibilityInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  if (args.isPrivate) {
    const isAdmin = await isUserAdmin(ctx)
    if (!isAdmin) {
      const userId = await getUserId(ctx)
      const hasActiveSubscription =
        userId !== undefined &&
        (await getActiveSubscriptionsForUser(ctx, userId)).length > 0
      if (!hasActiveSubscription) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message:
            'A Pro subscription is required to make a generation private.',
        })
      }
    }
  }

  await ctx.db.patch(args.sessionId, {
    isPrivate: args.isPrivate,
    updatedAt: Date.now(),
  })
}

export async function setSessionArchived(
  ctx: MutationCtx,
  args: {
    sessionId: Id<'sessions'>
    anonymousOwnerSecret?: string
    isArchived: boolean
  },
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  await ctx.db.patch(args.sessionId, {
    isArchived: args.isArchived,
    updatedAt: Date.now(),
  })
}
