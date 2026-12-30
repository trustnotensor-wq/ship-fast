import { createClerkClient } from '@clerk/backend'
import { createRemoteJWKSet, jwtVerify } from 'jose'

/**
 * Verifies a Clerk-issued JWT (Bearer token from the MCP OAuth flow) and
 * resolves whether the authenticated user has the `admin` system role.
 *
 * Uses `jose` to verify the JWT signature against Clerk's JWKS endpoint
 * (`<CLERK_JWT_ISSUER_DOMAIN>/.well-known/jwks.json`). The JWKS is cached
 * by `jose` after the first fetch — no per-request network round-trip for
 * subsequent verifications.
 *
 * Role resolution is two-stage:
 *
 *  1. Read `system_role` / `systemRole` directly from the verified payload.
 *     Clerk's Convex JWT template injects this custom claim, so a token minted
 *     from that template is authoritative with zero extra network calls. This
 *     matches Convex's `isUserAdmin` convention exactly.
 *  2. If the claim is absent, fall back to the Clerk Backend API and read
 *     `publicMetadata.system_role` off the user record. Clerk OAuth access
 *     tokens are *not* rendered from the Convex JWT template and therefore
 *     carry no custom claims, so without this fallback every OAuth-authorised
 *     admin would be rejected.
 *
 * Returns `null` for any failure (invalid token, expired, wrong issuer,
 * unresolvable user). Callers treat a `null` or non-admin result as a
 * stealth 404.
 */

const JWKS_CACHE = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

export type ClerkAdminVerificationOptions = {
  issuer?: string
  audience?: string
  resolveRoleFromClerk?: boolean
}

function getJwks(issuer: string): ReturnType<typeof createRemoteJWKSet> {
  let cached = JWKS_CACHE.get(issuer)
  if (!cached) {
    const jwksUrl = new URL(`${issuer}/.well-known/jwks.json`)
    cached = createRemoteJWKSet(jwksUrl)
    JWKS_CACHE.set(issuer, cached)
  }
  return cached
}

function readSystemRole(source: { [key: string]: unknown }): unknown {
  return source.system_role ?? source.systemRole
}

/**
 * Resolves `publicMetadata.system_role` from the Clerk Backend API. Used only
 * when the token itself carries no role claim (the OAuth access-token case).
 */
async function fetchSystemRoleFromClerk(
  userId: string,
): Promise<{ role: unknown; email: string | undefined } | null> {
  const secretKey = process.env.CLERK_SECRET_KEY
  if (!secretKey) return null

  try {
    const clerk = createClerkClient({ secretKey })
    const user = await clerk.users.getUser(userId)
    const primaryEmail = user.emailAddresses.find(
      (address) => address.id === user.primaryEmailAddressId,
    )
    return {
      role: readSystemRole(user.publicMetadata),
      email: primaryEmail?.emailAddress,
    }
  } catch {
    return null
  }
}

export async function verifyClerkJwtAndGetAdminIdentity(
  bearerToken: string,
  options: ClerkAdminVerificationOptions = {},
): Promise<{
  subject: string
  email: string | undefined
  isAdmin: boolean
} | null> {
  const issuer = options.issuer ?? process.env.CLERK_JWT_ISSUER_DOMAIN
  if (!issuer) return null

  const normalizedIssuer = issuer.replace(/\/$/, '')

  let subject: string
  let email: string | undefined
  let systemRole: unknown

  try {
    const jwks = getJwks(normalizedIssuer)
    const { payload } = await jwtVerify(bearerToken, jwks, {
      issuer: normalizedIssuer,
      ...(options.audience ? { audience: options.audience } : {}),
    })

    if (!payload.sub) return null

    subject = payload.sub
    email = typeof payload.email === 'string' ? payload.email : undefined
    systemRole = readSystemRole(payload)
  } catch {
    return null
  }

  if (systemRole === undefined && options.resolveRoleFromClerk !== false) {
    const resolved = await fetchSystemRoleFromClerk(subject)
    if (resolved) {
      systemRole = resolved.role
      email = email ?? resolved.email
    }
  }

  return { subject, email, isAdmin: systemRole === 'admin' }
}
