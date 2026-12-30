import { defineEventHandler, getRequestURL, setResponseHeaders } from 'h3'

/**
 * Serves OAuth 2.0 Protected Resource and Authorization Server metadata at
 * `/.well-known/oauth-protected-resource` and
 * `/.well-known/oauth-authorization-server` on the MCP server's origin.
 *
 * MCP clients (Devin, Claude Code) fetch these during the OAuth discovery
 * handshake before initiating the authorization flow against Clerk.
 *
 * The authorization server endpoints point to the Clerk instance domain
 * (`CLERK_JWT_ISSUER_DOMAIN`), which is the actual OAuth provider. Clerk
 * already serves its own `/.well-known/openid-configuration` at that domain;
 * these metadata documents bridge the MCP client → Clerk OAuth flow.
 *
 * The authorization-server document is built from Clerk's live
 * `openid-configuration` rather than from hardcoded paths. That matters for
 * `registration_endpoint`: MCP clients bootstrap via OAuth Dynamic Client
 * Registration (RFC 7591), and a hand-written document that omits it — or
 * guesses the wrong path — leaves the client with no way to obtain a client id.
 * A static document is used only if Clerk is unreachable.
 */

const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource'
const AUTHORIZATION_SERVER_PATH = '/.well-known/oauth-authorization-server'

function getBaseUrl(requestUrl: URL): string {
  // Derive the base URL from the request's protocol + host so it works in
  // both dev (http://localhost:3000) and prod (https://ship-fast.ai).
  return `${requestUrl.protocol}//${requestUrl.host}`
}

function getClerkIssuer(): string | null {
  const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN
  if (!issuer) return null
  return issuer.replace(/\/$/, '')
}

/**
 * Static RFC 8414 document used when Clerk's own discovery endpoint cannot be
 * reached. Mirrors Clerk's documented OAuth paths.
 *
 * `registration_endpoint` is set here on purpose and is NOT sourced from Clerk.
 * Clerk omits it from its `openid-configuration` even when Dynamic Client
 * Registration is enabled on the instance (verified against both the dev and
 * production instances), while `POST /oauth/register` works and returns a
 * client id. MCP clients bootstrap via DCR (RFC 7591), so without this field
 * they have no way to obtain a client id and the handshake dead-ends.
 *
 * If DCR is ever switched back off for an instance, that endpoint answers 422
 * `feature_requires_dynamic_oauth_client_registration`. That is a deployment
 * setting, not a code change — see `docs/` / the Clerk instance settings:
 *   clerk api /instance/oauth_application_settings \
 *     -X PATCH -d '{"dynamic_oauth_client_registration":true}'
 */
function staticAuthorizationServerMetadata(
  clerkIssuer: string,
): Record<string, unknown> {
  return {
    issuer: clerkIssuer,
    authorization_endpoint: `${clerkIssuer}/oauth/authorize`,
    token_endpoint: `${clerkIssuer}/oauth/token`,
    jwks_uri: `${clerkIssuer}/.well-known/jwks.json`,
    userinfo_endpoint: `${clerkIssuer}/oauth/userinfo`,
    registration_endpoint: `${clerkIssuer}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['openid', 'profile', 'email', 'public_metadata'],
    token_endpoint_auth_methods_supported: [
      'client_secret_post',
      'client_secret_basic',
      'none', // public clients (PKCE)
    ],
  }
}

const METADATA_TTL_MS = 5 * 60 * 1000
let metadataCache: {
  issuer: string
  expiresAt: number
  body: Record<string, unknown>
} | null = null

/**
 * Returns Clerk's live OpenID configuration, narrowed to the fields RFC 8414
 * defines, and cached for the same window the response advertises. Falls back
 * to the static document on any fetch/parse failure so discovery never 500s.
 */
async function getAuthorizationServerMetadata(
  clerkIssuer: string,
): Promise<Record<string, unknown>> {
  const now = Date.now()
  if (
    metadataCache &&
    metadataCache.issuer === clerkIssuer &&
    metadataCache.expiresAt > now
  ) {
    return metadataCache.body
  }

  let body = staticAuthorizationServerMetadata(clerkIssuer)

  try {
    const response = await fetch(
      `${clerkIssuer}/.well-known/openid-configuration`,
      { headers: { Accept: 'application/json' } },
    )
    if (response.ok) {
      const live: Record<string, unknown> | null = await response.json()
      if (live !== null && typeof live === 'object') {
        // Clerk is authoritative for its own endpoints; keep the static values
        // only for keys Clerk does not advertise. `registration_endpoint` is
        // re-applied afterwards because Clerk never advertises it, and a
        // spread of the live document would otherwise leave it absent.
        body = {
          ...body,
          ...live,
          registration_endpoint: `${clerkIssuer}/oauth/register`,
        }
      }
    }
  } catch {
    // Network failure — the static document above is already correct enough
    // for the standard Clerk OAuth paths.
  }

  metadataCache = {
    issuer: clerkIssuer,
    expiresAt: now + METADATA_TTL_MS,
    body,
  }
  return body
}

export default defineEventHandler(async (event) => {
  const requestUrl = getRequestURL(event)
  const path = requestUrl.pathname

  if (path !== PROTECTED_RESOURCE_PATH && path !== AUTHORIZATION_SERVER_PATH) {
    return
  }

  const clerkIssuer = getClerkIssuer()
  if (!clerkIssuer) return

  const baseUrl = getBaseUrl(requestUrl)
  const mcpResourceUrl = `${baseUrl}/api/admin/mcp`

  let body: Record<string, unknown>

  if (path === PROTECTED_RESOURCE_PATH) {
    // RFC 9728 — Protected Resource Metadata
    body = {
      resource: mcpResourceUrl,
      authorization_servers: [clerkIssuer],
      bearer_methods_supported: ['header'],
      // The MCP spec requires this field; Clerk supports S256 PKCE.
      scopes_supported: ['openid', 'profile', 'email', 'public_metadata'],
    }
  } else {
    // RFC 8414 — OAuth Authorization Server Metadata (pointing to Clerk)
    body = await getAuthorizationServerMetadata(clerkIssuer)
  }

  setResponseHeaders(event, {
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=300',
  })
  return body
})
