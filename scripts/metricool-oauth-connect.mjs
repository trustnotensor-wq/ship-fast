#!/usr/bin/env node
/**
 * Connect the repo to Metricool's MCP server over OAuth.
 *
 * The MCP server at https://ai.metricool.com/mcp is the public integration
 * point and works on any Metricool plan including Free. It has no API-token
 * mode for Free accounts, so auth is the standard OAuth authorization_code
 * flow. Metricool exposes RFC 7591 Dynamic Client Registration, so there is
 * no client_id to create by hand — this script registers one, sends you to
 * the consent page, and exchanges the result for tokens.
 *
 * PKCE (S256) is used, so this is a public client: no client secret, and the
 * tokens are bound to the verifier generated here.
 *
 * What it writes, on success (single writer — see convex/metricoolAuth.ts):
 *   The token pair into the target deployment's Convex `metricoolAuth` row
 *   (`metricoolAuth:seedToken`, mode `replace`). Convex is the ONLY place the
 *   rotating refresh_token lives; render workers and scripts ask Convex for
 *   short-lived access tokens and never refresh themselves.
 *
 *   METRICOOL_OAUTH_CLIENT_ID into the same Infisical environment (stable,
 *   non-rotating). The refresh token is deliberately NOT written anywhere
 *   else: every extra copy of a rotating chain is a second consumer that can
 *   burn it.
 *
 * Each environment gets its OWN OAuth client + grant, so staging, prod and dev
 * hold independent chains and can never invalidate each other.
 *
 * Usage (CONVEX_URL + SHARE_BONUS_MUTATION_SECRET come from Infisical):
 *   infisical run --env=staging -- bun run metricool:oauth-connect --env staging
 *   infisical run --env=prod -- bun run metricool:oauth-connect --env prod
 *   bun run metricool:oauth-connect --env staging --dry-run   # print the URL only
 *
 * Safety: refuses to run when CONVEX_URL's deployment does not belong to
 * --env (a staging consent written into prod would burn neither chain but
 * leave the wrong environment connected). On a headless Linux box, forward
 * the callback port: `ssh -L 8787:localhost:8787 <host>`.
 */
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { ConvexHttpClient } from 'convex/browser'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'

import { METRICOOL_DEPLOYMENT_ENVS } from '../convex/lib/metricool_auth_helpers.ts'
import { deploymentNameFromUrl } from '../convex/lib/showcase_import_helpers.ts'

const REGISTER_URL = 'https://app.metricool.com/oauth/register'
const AUTHORIZE_URL = 'https://app.metricool.com/oauth/authorize'
const TOKEN_URL = 'https://app.metricool.com/oauth/token'
const SCOPES = 'mcp:read mcp:write'
const PORT = Number(process.env.METRICOOL_CONNECT_PORT ?? 8787)
const REDIRECT_URI = `http://localhost:${PORT}/callback`
const ENVS = ['dev', 'staging', 'prod']

const argValue = (flag) => {
  const i = process.argv.indexOf(flag)
  return i === -1 ? undefined : process.argv[i + 1]
}

const dryRun = process.argv.includes('--dry-run')
const targetEnv = argValue('--env')
if (!ENVS.includes(targetEnv ?? '')) {
  console.error(
    `\n  --env <${ENVS.join('|')}> is required: each environment gets its own Metricool grant.\n` +
      '  Example: infisical run --env=staging -- bun run metricool:oauth-connect --env staging\n',
  )
  process.exit(1)
}
/** Refuse to write one environment's grant into another's deployment. */
function assertConvexMatchesEnv() {
  const url = (process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL)?.trim()
  if (!url) return
  let deployment
  try {
    deployment = deploymentNameFromUrl(url)
  } catch {
    throw new Error(`CONVEX_URL is not a valid URL: ${url}`)
  }
  const urlEnv = METRICOOL_DEPLOYMENT_ENVS[deployment]
  if (urlEnv !== targetEnv) {
    throw new Error(
      `CONVEX_URL points at ${deployment} (${urlEnv ?? 'unknown environment'}) but --env is ${targetEnv}. ` +
        `Run: infisical run --env=${targetEnv} -- bun run metricool:oauth-connect --env ${targetEnv}`,
    )
  }
}

// One registered client per environment → independent refresh-token chains.
const CLIENT_ID_FILE = `packages/ship-fast-video/.metricool-client.${targetEnv}.json`

const b64url = (buf) => Buffer.from(buf).toString('base64url')

function pkce() {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

/** Register a client once and reuse it; re-registering on every run is rude. */
async function getClientId() {
  if (existsSync(CLIENT_ID_FILE)) {
    try {
      const saved = JSON.parse(readFileSync(CLIENT_ID_FILE, 'utf-8'))
      if (saved.clientId) {
        console.log(`  reusing registered client ${saved.clientId}`)
        return saved.clientId
      }
    } catch {
      // fall through to the Infisical copy, then re-register
    }
  }

  // The local file is per-machine; the client id is also kept in Infisical
  // (written after every successful connect), so a fresh box reuses it.
  const envClientId = process.env.METRICOOL_OAUTH_CLIENT_ID?.trim()
  if (envClientId) {
    console.log(
      `  reusing client ${envClientId} from METRICOOL_OAUTH_CLIENT_ID`,
    )
    return envClientId
  }

  console.log('  registering an OAuth client via dynamic client registration…')
  const res = await fetch(REGISTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: `Ship Fast Reel Publisher (${targetEnv})`,
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES,
    }),
  })
  if (!res.ok) {
    throw new Error(
      `Metricool client registration failed: HTTP ${res.status} — ${await res.text()}`,
    )
  }
  const data = await res.json()
  if (!data.client_id) {
    throw new Error(
      `No client_id in registration response: ${JSON.stringify(data)}`,
    )
  }
  mkdirSync(path.dirname(CLIENT_ID_FILE), { recursive: true })
  writeFileSync(
    CLIENT_ID_FILE,
    JSON.stringify({ clientId: data.client_id }, null, 2),
  )
  console.log(`  registered client ${data.client_id}`)
  return data.client_id
}

function waitForCode(clientId, verifier, state) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)
      if (url.pathname !== '/callback') {
        res.writeHead(404).end('not found')
        return
      }
      const code = url.searchParams.get('code')
      const gotState = url.searchParams.get('state')
      const err = url.searchParams.get('error')
      server.close()

      if (err) {
        res
          .writeHead(400, { 'content-type': 'text/html' })
          .end(`<h1>Metricool denied the request</h1><p>${err}</p>`)
        reject(new Error(`Metricool returned error=${err}`))
        return
      }
      if (!code || gotState !== state) {
        res
          .writeHead(400, { 'content-type': 'text/html' })
          .end('<h1>Failed</h1><p>Missing code or state mismatch.</p>')
        reject(new Error('Callback had no code, or state did not match'))
        return
      }
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          '<h1>✅ Connected to Metricool</h1><p>You can close this tab and return to the terminal.</p>',
        )
      resolve(code)
    })
    void clientId
    server.on('error', reject)
    server.listen(PORT, () =>
      console.log(`  waiting for the callback on ${REDIRECT_URI}`),
    )
  })
}

async function exchangeCode(clientId, code, verifier) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    }),
  })
  if (!res.ok) {
    throw new Error(
      `Token exchange failed: HTTP ${res.status} — ${await res.text()}`,
    )
  }
  return res.json()
}

function infisical(args, secrets) {
  const r = spawnSync(
    'infisical',
    ['secrets', 'set', '--env', args.env, ...secrets],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  if (r.status !== 0) {
    throw new Error(
      `infisical (${args.env}) failed: ${r.stderr?.toString().slice(0, 300)}`,
    )
  }
}

/** Write the fresh pair into Convex — the single source of truth. */
async function seedConvex(clientId, tokens) {
  const url = (process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL)?.trim()
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET?.trim()
  if (!url || !secret) {
    throw new Error(
      'CONVEX_URL and SHARE_BONUS_MUTATION_SECRET are required — run under ' +
        `\`infisical run --env=${targetEnv} -- …\`.`,
    )
  }
  const client = new ConvexHttpClient(url)
  const res = await client.mutation('metricoolAuth:seedToken', {
    secret,
    mode: 'replace',
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    clientId,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  })
  console.log(
    `  ✅ wrote token to Convex metricoolAuth (${new URL(url).host}, version ${res.version})`,
  )
  // Prove the round-trip: Convex hands back a usable access token.
  const fresh = await client.action(
    'metricoolAuth:getFreshMetricoolAccessToken',
    { secret },
  )
  if (fresh.status !== 'ok') {
    throw new Error(
      `Convex did not return a token after seeding: ${fresh.status}`,
    )
  }
  console.log('  ✅ Convex returns a valid access token')
}

/** Try to open the consent URL locally. False when no browser is available. */
function openBrowser(url) {
  if (process.platform === 'linux') {
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return false
    return spawnSync('xdg-open', [url], { stdio: 'ignore' }).status === 0
  }
  const opener = process.platform === 'win32' ? 'explorer' : 'open'
  return spawnSync(opener, [url], { stdio: 'ignore' }).status === 0
}

async function main() {
  // Fail before the browser consent if the token cannot be stored, or would
  // be stored in the wrong environment's deployment.
  if (!dryRun && !(process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL)) {
    throw new Error(
      `CONVEX_URL missing — run under \`infisical run --env=${targetEnv} -- …\`.`,
    )
  }
  assertConvexMatchesEnv()
  const clientId = await getClientId()
  const { verifier, challenge } = pkce()
  const state = b64url(randomBytes(16))

  const url =
    `${AUTHORIZE_URL}?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=${encodeURIComponent(SCOPES)}` +
    `&state=${encodeURIComponent(state)}` +
    `&code_challenge=${encodeURIComponent(challenge)}` +
    `&code_challenge_method=S256`

  if (dryRun) {
    console.log(
      `\n  Open this URL, approve, then re-run without --dry-run:\n\n  ${url}\n`,
    )
    return
  }

  console.log(
    `\n  [${targetEnv}] Approve the request in your browser (you are already logged in to Metricool):\n`,
  )
  console.log(`  ${url}\n`)
  if (!openBrowser(url)) {
    console.log(
      '  (could not open a browser automatically — open the URL above yourself)',
    )
    console.log(
      `  On a remote/headless machine, forward the callback port first from your laptop:\n` +
        `    ssh -L ${PORT}:localhost:${PORT} <this-host>\n` +
        '  then open the URL in your local browser.',
    )
  }

  const code = await waitForCode(clientId, verifier, state)
  console.log('\n  got the authorization code — exchanging it for tokens…')

  const tokens = await exchangeCode(clientId, code, verifier)
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error('Token response missing access_token or refresh_token')
  }
  console.log('  ✅ token exchange succeeded')

  await seedConvex(clientId, tokens)

  infisical({ env: targetEnv }, [`METRICOOL_OAUTH_CLIENT_ID=${clientId}`])
  console.log(`  ✅ wrote METRICOOL_OAUTH_CLIENT_ID to Infisical ${targetEnv}`)

  console.log(
    `\n  Done. ${targetEnv} posts now authenticate through Convex; no redeploy needed.\n`,
  )
}

main().catch((err) => {
  console.error(`\n  connect failed: ${err?.message ?? err}\n`)
  process.exit(1)
})
