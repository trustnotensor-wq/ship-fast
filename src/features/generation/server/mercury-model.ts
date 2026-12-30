/**
 * Reads the `generation.mercuryModel` flag (the gateway writer model — the key
 * predates the move off Mercury — used by the cinematic writer and the
 * Latin-script brief anchor) for plain HTTP / server routes. Fails open to the
 * default (DeepSeek 1017 Fast) so a Convex hiccup never takes
 * down generation.
 */
import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { createLogger } from '@/lib/logger'

const DEFAULT_MERCURY_MODEL = 'deepseek/deepseek-v4.1-flash-1017-fast'

export async function getMercuryModel(): Promise<string> {
  try {
    const secret = process.env.SHARE_BONUS_MUTATION_SECRET
    return await createRuntimeConvexHttpClient().query(
      api.featureFlags.getMercuryModelQuery,
      { secret },
    )
  } catch (error) {
    createLogger('mercury-model').warn('flag_read_failed', {
      error: error instanceof Error ? error.message : String(error),
    })
    return DEFAULT_MERCURY_MODEL
  }
}
