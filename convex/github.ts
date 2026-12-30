import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import { v } from 'convex/values'
import { exportTarget } from './lib/session/session_validators'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from './lib/server_secret'

const AUTH_REQUIRED = 'AUTH_REQUIRED: Sign in before connecting GitHub.'
const OAUTH_STATE_INVALID =
  'OAUTH_STATE_INVALID: GitHub connection expired. Try again.'
const OAUTH_REQUEST_INVALID =
  'OAUTH_REQUEST_INVALID: GitHub connection request is invalid.'

const githubUserArgs = {
  githubUserId: v.number(),
  githubLogin: v.string(),
  accessToken: v.string(),
  scopes: v.array(v.string()),
}

type IdentityKey =
  | { clerkTokenIdentifier: string; clerkUserId: string }
  | { anonymousClientIdHash: string }

async function resolveIdentityKey(
  ctx: QueryCtx | MutationCtx,
  _anonymousClientId?: string,
): Promise<IdentityKey> {
  const identity = await ctx.auth.getUserIdentity()
  if (identity) {
    return {
      clerkTokenIdentifier: identity.tokenIdentifier,
      clerkUserId: identity.subject,
    }
  }

  throw new Error(AUTH_REQUIRED)
}

function normalizeScopes(scopes: string[]): string[] {
  return Array.from(
    new Set(
      scopes
        .map((scope) => scope.trim().toLowerCase())
        .filter((scope) => scope.length > 0),
    ),
  ).sort()
}

function normalizeLocalReturnTo(value: string): string {
  const returnTo = value.trim()
  if (
    !returnTo.startsWith('/') ||
    returnTo.startsWith('//') ||
    returnTo.includes('\\')
  ) {
    throw new Error(OAUTH_REQUEST_INVALID)
  }
  return returnTo
}

/**
 * Opens a GitHub OAuth flow for the calling identity and returns the CSRF
 * `state` it minted.
 *
 * SECURITY: the `state` value used to be chosen by the caller. That is the
 * classic account-linking CSRF: an attacker starts their own flow, obtains a
 * GitHub `code` bound to a state they picked, then gets a victim to create an
 * OAuth state row with that same value — the victim's account ends up linked
 * to the attacker's GitHub credential. The state is now generated inside the
 * mutation with `crypto.randomUUID()` and returned to the caller, so no
 * client can influence or pre-know it.
 */
export const createOAuthState = mutation({
  args: {
    returnTo: v.string(),
    sessionId: v.optional(v.string()),
    target: v.optional(exportTarget),
    expiresAt: v.number(),
    anonymousClientId: v.optional(v.string()),
  },
  returns: v.object({ state: v.string() }),
  handler: async (ctx, args) => {
    // 122 bits of entropy from the runtime CSPRNG, unguessable and never
    // supplied by the caller.
    const state = crypto.randomUUID()
    const returnTo = normalizeLocalReturnTo(args.returnTo)
    const key = await resolveIdentityKey(ctx, args.anonymousClientId)
    const now = Date.now()

    const existingStates = await ctx.db
      .query('githubOAuthStates')
      .withIndex(
        'clerkTokenIdentifier' in key
          ? 'by_clerkTokenIdentifier'
          : 'by_anonymousClientIdHash',
        (q) =>
          'clerkTokenIdentifier' in key
            ? q.eq('clerkTokenIdentifier', key.clerkTokenIdentifier)
            : q.eq('anonymousClientIdHash', key.anonymousClientIdHash),
      )
      .collect()
    await Promise.all(existingStates.map((state) => ctx.db.delete(state._id)))

    await ctx.db.insert('githubOAuthStates', {
      state,
      ...key,
      returnTo,
      sessionId: args.sessionId,
      target: args.target,
      createdAt: now,
      expiresAt: args.expiresAt,
    })

    return { state }
  },
})

/**
 * Server-only, same reasoning as `completeOAuthConnection`: this is reachable
 * by state value alone, so an unguarded version let anyone who guessed or
 * observed a `state` tear down another user's in-flight GitHub connection and
 * read back its `returnTo`. The OAuth callback that legitimately calls this
 * runs on our server.
 */
export const cancelOAuthState = mutation({
  args: {
    state: v.string(),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.serverSecret)

    const row = await ctx.db
      .query('githubOAuthStates')
      .withIndex('by_state', (q) => q.eq('state', args.state))
      .unique()

    if (!row) {
      return { returnTo: '/' }
    }

    await ctx.db.delete(row._id)
    return { returnTo: row.returnTo }
  },
})

/**
 * Stores the exchanged GitHub credential.
 *
 * Server-only: this accepts a raw access token, so an unguarded browser-callable
 * mutation would let any caller who could guess or observe a `state` value
 * implant a credential of their choosing against another user's connection.
 * The OAuth callback that legitimately calls this runs on our server.
 */
export const completeOAuthConnection = mutation({
  args: {
    state: v.string(),
    serverSecret: v.optional(v.string()),
    ...githubUserArgs,
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.serverSecret)

    const row = await ctx.db
      .query('githubOAuthStates')
      .withIndex('by_state', (q) => q.eq('state', args.state))
      .unique()

    if (!row || row.expiresAt < Date.now()) {
      throw new Error(OAUTH_STATE_INVALID)
    }

    const now = Date.now()
    const scopes = normalizeScopes(args.scopes)
    const existing = await ctx.db
      .query('githubConnections')
      .withIndex(
        row.clerkTokenIdentifier !== undefined
          ? 'by_clerkTokenIdentifier'
          : 'by_anonymousClientIdHash',
        (q) =>
          row.clerkTokenIdentifier !== undefined
            ? q.eq('clerkTokenIdentifier', row.clerkTokenIdentifier)
            : q.eq('anonymousClientIdHash', row.anonymousClientIdHash ?? ''),
      )
      .unique()

    if (existing) {
      await ctx.db.patch(existing._id, {
        clerkUserId: row.clerkUserId,
        githubUserId: args.githubUserId,
        githubLogin: args.githubLogin,
        accessToken: args.accessToken,
        scopes,
        updatedAt: now,
      })
    } else {
      await ctx.db.insert('githubConnections', {
        clerkTokenIdentifier: row.clerkTokenIdentifier,
        clerkUserId: row.clerkUserId,
        anonymousClientIdHash: row.anonymousClientIdHash,
        githubUserId: args.githubUserId,
        githubLogin: args.githubLogin,
        accessToken: args.accessToken,
        scopes,
        connectedAt: now,
        updatedAt: now,
      })
    }

    await ctx.db.delete(row._id)
    return {
      returnTo: row.returnTo,
      sessionId: row.sessionId,
      target: row.target,
      githubLogin: args.githubLogin,
      scopes,
    }
  },
})

/**
 * Resolves the GitHub connection belonging to the calling identity.
 *
 * Shared by the public metadata query, the server-only credential read, and
 * disconnect so all three agree on exactly one definition of "the caller's
 * connection" — a second copy of this lookup is how a credential read and a
 * metadata read drift apart.
 */
async function findConnectionForCaller(
  ctx: QueryCtx | MutationCtx,
  _anonymousClientId?: string,
) {
  const identity = await ctx.auth.getUserIdentity()

  if (identity) {
    return await ctx.db
      .query('githubConnections')
      .withIndex('by_clerkTokenIdentifier', (q) =>
        q.eq('clerkTokenIdentifier', identity.tokenIdentifier),
      )
      .unique()
  }

  throw new Error(AUTH_REQUIRED)
}

export const getConnectionForCurrentUser = query({
  args: {
    anonymousClientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const connection = await findConnectionForCaller(
      ctx,
      args.anonymousClientId,
    )

    if (!connection) return null

    // Connection metadata only. The access token is a credential: a browser
    // that can read it can act on the user's entire GitHub account, far beyond
    // the repo push this product needs, and it would then be reachable from any
    // script running in the page. Server callers use
    // `getConnectionCredentialForServer` instead.
    return {
      githubUserId: connection.githubUserId,
      githubLogin: connection.githubLogin,
      scopes: connection.scopes,
      connectedAt: connection.connectedAt,
      updatedAt: connection.updatedAt,
    }
  },
})

/**
 * Server-only read of the stored GitHub access token.
 *
 * Two independent conditions must hold, not one:
 *
 *  - the caller presents the shared server secret, so a browser cannot reach
 *    this at all; and
 *  - the caller still resolves to the connection owner through the ordinary
 *    identity path, so possession of the secret alone cannot read an arbitrary
 *    user's credential.
 */
export const getConnectionCredentialForServer = query({
  args: {
    serverSecret: v.optional(v.string()),
    anonymousClientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.serverSecret)

    const connection = await findConnectionForCaller(
      ctx,
      args.anonymousClientId,
    )
    if (!connection) return null

    return {
      accessToken: connection.accessToken,
      scopes: connection.scopes,
      githubLogin: connection.githubLogin,
    }
  },
})

/**
 * Removes the stored GitHub credential and linkage for the calling owner.
 *
 * Deleting the row is the revocation Ship Fast can perform unilaterally; the
 * token is never usable by this product again. It intentionally does not touch
 * any repository the user owns — see decision D-02.
 */
export const disconnect = mutation({
  args: {
    anonymousClientId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const connection = await findConnectionForCaller(
      ctx,
      args.anonymousClientId,
    )
    if (!connection) return { disconnected: false }
    await ctx.db.delete(connection._id)
    return { disconnected: true }
  },
})
