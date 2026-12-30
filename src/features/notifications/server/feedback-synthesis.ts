import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'

export type FeedbackLearningResult = {
  status:
    | 'accepted'
    | 'duplicate'
    | 'not_eligible'
    | 'invalid_feedback'
    | 'unavailable'
  batchId?: string
}

type SubmitFeedbackRatingArgs = {
  sessionId: Id<'sessions'>
  rating: number
  rationale: string
  anonymousOwnerSecret?: string
  bearerToken?: string
}

export const submitFeedbackRating = async ({
  sessionId,
  rating,
  rationale,
  anonymousOwnerSecret,
  bearerToken,
}: SubmitFeedbackRatingArgs): Promise<FeedbackLearningResult> => {
  let client: ReturnType<typeof createRuntimeConvexHttpClient>
  try {
    client = createRuntimeConvexHttpClient()
    if (bearerToken) client.setAuth?.(bearerToken)
  } catch {
    return { status: 'unavailable' }
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await client.mutation(api.engineFeedback.submitRating, {
        sessionId,
        rating,
        rationale,
        anonymousOwnerSecret,
      })

      if (result.accepted) {
        return {
          status: 'accepted',
          ...(result.batchId ? { batchId: result.batchId } : {}),
        }
      }
      if ('duplicate' in result && result.duplicate) {
        return {
          status: 'duplicate',
          ...(result.batchId ? { batchId: result.batchId } : {}),
        }
      }
      return {
        status:
          'reason' in result && result.reason === 'invalid_feedback'
            ? 'invalid_feedback'
            : 'not_eligible',
      }
    } catch {
      if (attempt === 1) return { status: 'unavailable' }
    }
  }

  return { status: 'unavailable' }
}
