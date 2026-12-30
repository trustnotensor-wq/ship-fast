/**
 * Pull recent sessions with their generated HTML from staging Convex.
 * Outputs JSON to stdout for ranking tests.
 */
import { ConvexHttpClient } from 'convex/browser'

const CONVEX_URL =
  process.env.CONVEX_URL ?? 'https://lovable-lark-258.convex.cloud'
const client = new ConvexHttpClient(CONVEX_URL)
const { api } = await import('../convex/_generated/api.js')

// Get recent completed sessions
const sessions = await client.query(api.telemetry.getRecentSessionsForRanking, {
  limit: 50,
  secret: process.env.SHARE_BONUS_MUTATION_SECRET ?? '',
})

const results = sessions.map((session) => ({
  sessionId: session.sessionId,
  prompt: session.prompt,
  brandName: session.brandName,
  generationMs: session.generationMs,
  html: session.htmlSnippet,
  htmlLength: session.htmlLength,
  deploymentSlug: session.deploymentSlug,
}))

console.log(JSON.stringify(results, null, 2))
console.error(`\nFetched ${results.length} sessions with HTML`)
