/**
 * `generation.enabled` flag read for plain HTTP routes.
 *
 * The master kill-switch lives in the `featureFlags` table and is enforced
 * inside the `sessions.create` mutation (`createGenerationSession`). Routes
 * that spend model budget outside that mutation — translate, rewrite,
 * section edit, clone, random prompt — cannot run the in-mutation check, so
 * they consult the flag through `isGenerationEnabledHttp` before dispatching
 * to a model. This replaced the `DISABLE_MODEL_SPEND` env kill switch.
 *
 * Fail-open: a Convex hiccup returns `true` so an outage in the flag read
 * does not take down every route — the flag is an operational switch, not a
 * safety gate (same trade-off as the launch-control check in
 * `session-create-response.ts`).
 */
import { api } from '../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { createLogger } from '@/lib/logger'

export async function isGenerationEnabledHttp(): Promise<boolean> {
  try {
    return await createRuntimeConvexHttpClient().query(
      api.featureFlags.isGenerationEnabled,
      { secret: process.env.SHARE_BONUS_MUTATION_SECRET },
    )
  } catch (error) {
    createLogger('generation-enabled').warn('flag_read_failed', {
      error: error instanceof Error ? error.message : String(error),
    })
    return true
  }
}

/**
 * The 503 the routes return when the flag is off. Mirrors the
 * `GENERATION_DISABLED` payload `session-create-response` emits when the
 * mutation rejects, so clients see one contract.
 */
export function generationDisabledResponse(): Response {
  return new Response(
    JSON.stringify({
      code: 'GENERATION_DISABLED',
      error:
        'Generation is temporarily disabled for maintenance. Please try again in a few minutes.',
    }),
    {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Retry-After': '3600',
      },
    },
  )
}
