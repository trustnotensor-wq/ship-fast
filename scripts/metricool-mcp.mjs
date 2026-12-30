#!/usr/bin/env node
/**
 * Inspect and exercise the Metricool MCP server safely.
 *
 * ⚠️ Metricool's refresh_token ROTATES on every use, so this script never
 * refreshes anything itself. It asks the target deployment's Convex
 * (`metricoolAuth:getFreshMetricoolAccessToken`) for a short-lived access
 * token — Convex is the single writer of the chain, so running this locally
 * can no longer burn the token the render workers depend on.
 *
 * Usage (CONVEX_URL + SHARE_BONUS_MUTATION_SECRET come from Infisical):
 *   infisical run --env=staging -- bun run metricool:mcp tools
 *   infisical run --env=staging -- bun run metricool:mcp brands
 *   infisical run --env=staging -- bun run metricool:mcp call <toolName> '<json>'
 */
import { ConvexHttpClient } from 'convex/browser'

const MCP_URL = 'https://ai.metricool.com/mcp'

/** Static API token if set, else an access token from Convex. */
async function metricoolAuthHeader() {
  const staticToken = process.env.METRICOOL_API_TOKEN?.trim()
  if (staticToken) return { 'X-Mc-Auth': staticToken }
  const url = (process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL)?.trim()
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET?.trim()
  if (!url || !secret) {
    throw new Error(
      'CONVEX_URL and SHARE_BONUS_MUTATION_SECRET are required — run under `infisical run --env=<env> -- …`.',
    )
  }
  const res = await new ConvexHttpClient(url).action(
    'metricoolAuth:getFreshMetricoolAccessToken',
    { secret },
  )
  if (res.status !== 'ok') {
    throw new Error(
      'Convex has no Metricool token for this deployment. Run `bun run metricool:oauth-connect --env <env>`.',
    )
  }
  return { Authorization: `Bearer ${res.accessToken}` }
}

async function metricoolRpc(method, params = {}) {
  const auth = await metricoolAuthHeader()
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...auth,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const text = await res.text()
  return { status: res.status, text }
}

function unwrapToolPayload(text) {
  try {
    const j = JSON.parse(text)
    return j.result ?? j
  } catch {
    return text
  }
}

const [cmd, ...rest] = process.argv.slice(2)

try {
  if (cmd === 'tools') {
    const { status, text } = await metricoolRpc('tools/list')
    if (status !== 200)
      throw new Error(`tools/list HTTP ${status}: ${text.slice(0, 300)}`)
    const tools = unwrapToolPayload(text).tools ?? []
    console.log(`${tools.length} tools:\n`)
    for (const t of tools) console.log(`  ${t.name}`)
  } else if (cmd === 'brands') {
    // The live tool list is the source of truth for names; getBrandSettings is
    // what actually exists (there is no get_brands).
    for (const name of ['getBrandSettings']) {
      const { status, text } = await metricoolRpc('tools/call', {
        name,
        arguments: {},
      })
      console.log(`\n── ${name} (HTTP ${status}) ──`)
      console.log(JSON.stringify(unwrapToolPayload(text)).slice(0, 1500))
      if (status === 200) break
    }
  } else if (cmd === 'call') {
    const [name, argsJson] = rest
    if (!name) throw new Error("usage: metricool:mcp call <toolName> '<json>'")
    const { status, text } = await metricoolRpc('tools/call', {
      name,
      arguments: argsJson ? JSON.parse(argsJson) : {},
    })
    console.log(`HTTP ${status}`)
    console.log(JSON.stringify(unwrapToolPayload(text), null, 2).slice(0, 4000))
  } else {
    console.log(
      "usage:\n  bun run metricool:mcp tools\n  bun run metricool:mcp brands\n  bun run metricool:mcp call <tool> '<json>'",
    )
  }
} catch (e) {
  console.error(`\n  ${e.message}\n`)
  process.exit(1)
}
