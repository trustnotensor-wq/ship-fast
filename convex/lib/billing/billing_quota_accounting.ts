import type { Doc } from '../../_generated/dataModel'

/**
 * Bounded scan size for quota counting. Sessions are read with an index range
 * on `createdAt` (only rows inside the quota window), then filtered/counted —
 * so drafts and free failures do not consume slots in the scan the way a
 * `.take(limit + 1)`-before-filtering read did, which under-counted usage and
 * over-reported remaining whenever the most recent rows did not count. The cap
 * only exists to bound the read set; any owner with more than this many rows in
 * a window is far past every quota anyway, so clamping at the cap is safe.
 *
 * This MUST stay larger than the largest quota cap it guards, otherwise a
 * window full of non-counting rows could push real usage past the scan edge and
 * under-report consumption.
 */
export const QUOTA_SCAN_LIMIT = 200

/**
 * Every non-draft session row counts toward the burst rate limit, including
 * one whose generation failed.
 *
 * This is deliberately stricter than the quota predicate below. The quota is
 * what the product owner calls the "charge", and a failed generation must not
 * spend it. The rate limit is a different thing: an abuse brake on how fast a
 * caller can create rows. If failures were free for the rate limit too, a
 * caller could spam session creation against a permanently broken prompt and
 * never trip the limit, because every attempt would fail and every failed
 * attempt would be discounted to zero. Counting the row keeps the brake on
 * creation attempts, which is what the limit is actually protecting.
 */
export const countsTowardGenerationRateLimit = (
  session: Doc<'sessions'>,
): boolean => session.isDraft !== true

/**
 * A session counts toward generation quota only when it is not a draft and did
 * not fail.
 *
 * The failure exemption is unconditional — a generation that failed costs the
 * user nothing, whether it died during validation, mid-engine, or was
 * terminated by the stall reaper (`GENERATION_STALLED`). The previous rule
 * only exempted failures that never reached `generationStartedAt`, which left
 * users charged for engine and infrastructure failures they did not cause and
 * could not avoid.
 *
 * Unbounded free retries are prevented by `countSessionsTowardQuota`, not
 * here. `generationAttemptCount` cannot serve that role: it is incremented per
 * *session* by `markSessionGenerationStarted`, so a retry of an existing
 * session shares one counter (and one row, and therefore one quota slot), while
 * a caller minting fresh sessions starts from zero every time. A per-session
 * attempt counter therefore carries no information about how many distinct
 * generations an owner has burned.
 */
export const countsTowardGenerationQuota = (
  session: Doc<'sessions'>,
): boolean => session.isDraft !== true && session.status !== 'failed'

/**
 * Count how much generation quota a window of sessions consumes.
 *
 * Non-failed, non-draft sessions count one-for-one. Failed sessions are free —
 * that is the product contract — but only up to `freeFailureAllowance` of them
 * per window. Every failure past the allowance counts as a full generation.
 *
 * Why the allowance is sufficient against unbounded retries: the owner cannot
 * create more than the window's cap in total, so the number of sessions a
 * repeat offender can ever mint is already bounded (MAX_ANON_PER_MONTH,
 * MAX_FREE_PER_MONTH, MAX_PAID_PER_MONTH). The
 * allowance does not raise that ceiling; it only decides how many of those
 * slots may be wasted on failures. The marginal free work an abuser can obtain
 * is therefore a fixed small number per window no matter how many retries they
 * attempt, because each additional failure spends a real quota slot that then
 * blocks a genuine generation.
 *
 * Deterministic and order-independent: the result depends only on how many
 * draft, failed, and counting rows are in the set, not on the order they were
 * scanned in. It is also monotonic — a larger scanned set can only raise the
 * count — so an incremental or paginated scan cannot report less usage than a
 * complete one.
 */
export const countSessionsTowardQuota = (
  sessions: Doc<'sessions'>[],
  freeFailureAllowance: number,
): number => {
  const allowance = Math.max(0, freeFailureAllowance)
  let counting = 0
  let failed = 0
  for (const session of sessions) {
    if (countsTowardGenerationQuota(session)) {
      counting += 1
    } else if (session.isDraft !== true) {
      failed += 1
    }
  }
  return counting + Math.max(0, failed - allowance)
}
