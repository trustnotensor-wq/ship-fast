#!/usr/bin/env node
/**
 * Live verification for the Ship-Fast admin MCP endpoint
 * (`src/routes/api/admin/mcp.ts`).
 *
 * Exercises the real HTTP route against a running server and asserts the
 * authentication contract plus the JSON-RPC surface:
 *
 *   1. no credentials            → 401 + RFC 9728 WWW-Authenticate challenge
 *   2. malformed credentials     → stealth 404
 *   3. non-admin admin user      → stealth 404      (needs MCP_NON_ADMIN_USER_ID)
 *   4. admin `initialize`        → serverInfo shipfast-admin
 *   5. admin `tools/list`        → wipe_generations + purge_caches
 *   6. admin `tools/call`        → purge_caches on dev  (needs --purge)
 *
 * Admin steps mint a short-lived Clerk session token via the Clerk Backend API,
 * which is why CLERK_SECRET_KEY is required. Steps whose inputs are missing are
 * reported as SKIP rather than failing the run.
 *
 * Usage:
 *   infisical run --env=dev -- node scripts/verify/verify-mcp-admin.mjs
 *   infisical run --env=dev -- node scripts/verify/verify-mcp-admin.mjs --purge
 *
 * Env:
 *   MCP_BASE_URL          default http://localhost:3000
 *   CLERK_SECRET_KEY      required for every authenticated step
 *   MCP_ADMIN_USER_ID     Clerk user id with publicMetadata.system_role=admin
 *   MCP_NON_ADMIN_USER_ID Clerk user id without that role (optional)
 */

const BASE_URL = (process.env.MCP_BASE_URL ?? 'http://localhost:3000').replace(
  /\/$/,
  '',
)
const MCP_URL = `${BASE_URL}/api/admin/mcp`
const CLERK_SECRET_KEY = process.env.CLERK_SECRET_KEY
const RUN_PURGE = process.argv.includes('--purge')

const results = []
const record = (status, name, detail) => {
  results.push({ status, name, detail })
  const icon = status === 'pass' ? '✅' : status === 'skip' ? '⏭️ ' : '❌'
  console.log(`${icon} ${name}${detail ? ` — ${detail}` : ''}`)
}

const clerkFetch = async (path, init = {}) =>
  fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${CLERK_SECRET_KEY}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  })

/** Mints a Clerk session JWT for a user id, so we can call the route as them. */
const mintSessionToken = async (userId) => {
  const sessionResponse = await clerkFetch('/sessions', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  })
  if (!sessionResponse.ok) {
    throw new Error(
      `Clerk session create failed (${sessionResponse.status}): ${await sessionResponse.text()}`,
    )
  }
  const session = await sessionResponse.json()

  const tokenResponse = await clerkFetch(`/sessions/${session.id}/tokens`, {
    method: 'POST',
  })
  if (!tokenResponse.ok) {
    throw new Error(
      `Clerk token mint failed (${tokenResponse.status}): ${await tokenResponse.text()}`,
    )
  }
  const { jwt } = await tokenResponse.json()
  if (!jwt) throw new Error('Clerk returned no jwt')
  return jwt
}

const rpc = async (body, token) => {
  const response = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  return { response, text, json }
}

const initializeBody = (id) => ({
  jsonrpc: '2.0',
  id,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'verify-mcp-admin', version: '1.0' },
  },
})

// 1. Unauthenticated → 401 + discovery challenge.
{
  const { response } = await rpc(initializeBody(1))
  const challenge = response.headers.get('www-authenticate') ?? ''
  const expected = `${BASE_URL}/.well-known/oauth-protected-resource`
  if (response.status === 401 && challenge.includes(expected)) {
    record('pass', 'no credentials → 401 + resource_metadata challenge')
  } else {
    record(
      'fail',
      'no credentials → 401 + resource_metadata challenge',
      `status=${response.status} www-authenticate=${challenge || '(none)'}`,
    )
  }
}

// 2. Malformed credentials → stealth 404.
{
  const { response, text } = await rpc(initializeBody(2), 'not-a-real-jwt')
  if (response.status === 404 && text.trim() === 'Not Found') {
    record('pass', 'malformed token → stealth 404')
  } else {
    record(
      'fail',
      'malformed token → stealth 404',
      `status=${response.status} body=${text.slice(0, 120)}`,
    )
  }
}

// 3. Non-admin user → stealth 404.
if (!CLERK_SECRET_KEY || !process.env.MCP_NON_ADMIN_USER_ID) {
  record(
    'skip',
    'non-admin user → stealth 404',
    'set CLERK_SECRET_KEY + MCP_NON_ADMIN_USER_ID',
  )
} else {
  try {
    const token = await mintSessionToken(process.env.MCP_NON_ADMIN_USER_ID)
    const { response } = await rpc(initializeBody(3), token)
    if (response.status === 404) {
      record('pass', 'non-admin user → stealth 404')
    } else {
      record(
        'fail',
        'non-admin user → stealth 404',
        `status=${response.status}`,
      )
    }
  } catch (error) {
    record('fail', 'non-admin user → stealth 404', error.message)
  }
}

// 4-6. Admin flow.
if (!CLERK_SECRET_KEY || !process.env.MCP_ADMIN_USER_ID) {
  record(
    'skip',
    'admin initialize / tools/list / tools/call',
    'set CLERK_SECRET_KEY + MCP_ADMIN_USER_ID',
  )
} else {
  let adminToken
  try {
    adminToken = await mintSessionToken(process.env.MCP_ADMIN_USER_ID)
  } catch (error) {
    record('fail', 'mint admin token', error.message)
  }

  if (adminToken) {
    const { response, json, text } = await rpc(initializeBody(4), adminToken)
    const serverName = json?.result?.serverInfo?.name
    if (response.status === 200 && serverName === 'shipfast-admin') {
      record('pass', 'admin initialize', `serverInfo.name=${serverName}`)
    } else {
      record(
        'fail',
        'admin initialize',
        `status=${response.status} body=${text.slice(0, 200)}`,
      )
    }

    const listed = await rpc(
      { jsonrpc: '2.0', id: 5, method: 'tools/list' },
      adminToken,
    )
    const toolNames = (listed.json?.result?.tools ?? []).map(
      (tool) => tool.name,
    )
    const hasBothTools =
      toolNames.includes('wipe_generations') &&
      toolNames.includes('purge_caches')
    if (listed.response.status === 200 && hasBothTools) {
      record('pass', 'admin tools/list', toolNames.join(', '))
    } else {
      record(
        'fail',
        'admin tools/list',
        `status=${listed.response.status} tools=${toolNames.join(', ') || '(none)'}`,
      )
    }

    if (!RUN_PURGE) {
      record(
        'skip',
        'admin tools/call purge_caches (dev)',
        'pass --purge to run',
      )
    } else {
      const called = await rpc(
        {
          jsonrpc: '2.0',
          id: 6,
          method: 'tools/call',
          params: { name: 'purge_caches', arguments: { deployment: 'dev' } },
        },
        adminToken,
      )
      const payload = called.json?.result
      if (
        called.response.status === 200 &&
        payload &&
        payload.isError !== true
      ) {
        record(
          'pass',
          'admin tools/call purge_caches (dev)',
          payload.content?.[0]?.text?.slice(0, 160),
        )
      } else {
        record(
          'fail',
          'admin tools/call purge_caches (dev)',
          `status=${called.response.status} body=${called.text.slice(0, 200)}`,
        )
      }
    }
  }
}

// 7. OAuth discovery documents.
for (const path of [
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-authorization-server',
]) {
  const response = await fetch(`${BASE_URL}${path}`)
  const body = await response.text()
  let parsed
  try {
    parsed = JSON.parse(body)
  } catch {
    parsed = undefined
  }
  if (response.status === 200 && parsed) {
    record('pass', `discovery ${path}`, Object.keys(parsed).join(', '))
  } else {
    record(
      'fail',
      `discovery ${path}`,
      `status=${response.status} body=${body.slice(0, 120)}`,
    )
  }
}

const failed = results.filter((result) => result.status === 'fail')
console.log(
  `\n${results.filter((r) => r.status === 'pass').length} passed, ${failed.length} failed, ${results.filter((r) => r.status === 'skip').length} skipped`,
)
process.exit(failed.length > 0 ? 1 : 0)
