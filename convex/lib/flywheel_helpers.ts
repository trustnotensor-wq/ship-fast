import type { Doc } from '../_generated/dataModel'
import { isPublicShowcaseSession } from './gallery_helpers'
import type { RankingCandidate } from '../../packages/ship-fast-video/src/ranking'
import {
  pickRealtimePrompt,
  selectReelTemplate,
  type ReelTemplateId,
} from '../../packages/ship-fast-video/src/reel-templates'

type KimiJudgeRating = {
  score: number
  findings: readonly { verdict: 'pass' | 'warn' | 'fail' }[]
}

export type FlywheelCandidate = RankingCandidate & {
  preferredLanguage: string
  kimiJudge?: KimiJudgeRating
}

export function isKimiVisionJudge(provider: string, model: string): boolean {
  return (
    (provider === 'moonshot' &&
      (model === 'k3' ||
        model === 'k3-256k' ||
        model === 'kimi-k3' ||
        model === 'kimi-k2.7-code' ||
        model === 'kimi-k2.7-code-highspeed')) ||
    (provider === 'wafer' && model === 'Kimi-K3')
  )
}

/** Keep unjudged positions and the deterministic ranker's order for ties. */
export function rankFlywheelSessionIdsByKimi(
  sessionIds: string[],
  candidates: readonly Pick<FlywheelCandidate, 'sessionId' | 'kimiJudge'>[],
): string[] {
  const byId = new Map(
    candidates.map((candidate) => [candidate.sessionId, candidate]),
  )
  const ratedIds = sessionIds.filter((id) => byId.get(id)?.kimiJudge)
  const verdictCount = (candidate: KimiJudgeRating, verdict: 'warn' | 'fail') =>
    candidate.findings.filter((finding) => finding.verdict === verdict).length

  const rankedIds = [...ratedIds].sort((leftId, rightId) => {
    const left = byId.get(leftId)?.kimiJudge
    const right = byId.get(rightId)?.kimiJudge
    if (!left || !right) return left ? -1 : right ? 1 : 0

    return (
      verdictCount(left, 'fail') - verdictCount(right, 'fail') ||
      verdictCount(left, 'warn') - verdictCount(right, 'warn') ||
      right.score - left.score
    )
  })
  let rankedIndex = 0
  return sessionIds.map((id) =>
    byId.get(id)?.kimiJudge ? (rankedIds[rankedIndex++] ?? id) : id,
  )
}

/**
 * Whether the video flywheel may pick a session for a showcase render.
 * The render worker captures the site through
 * `/api/sessions/:id/preview-raw`, served by an unauthenticated Convex
 * client — private, draft, or otherwise non-gallery-visible sessions
 * always 404 there ("Preview not found or not public"), and must never
 * leak into a showcase video anyway.
 */
export function isFlywheelCandidateSession(
  session: Doc<'sessions'>,
  postedWinnerIds: ReadonlySet<string>,
): boolean {
  if (!session.prompt || session.prompt.length === 0) return false
  if (postedWinnerIds.has(session._id)) return false
  // Never showcase failed/broken generations — a video of an error page
  // is the "no website" failure mode users reported.
  if (session.errorCode) return false
  // Reel-capture service account sessions (showcaseExcluded) never compete.
  return session.isPrivate !== true && isPublicShowcaseSession(session)
}

/**
 * Pick the flywheel winner: the visual screen's top-scored pass. The
 * `shortlistedIds[0]` fallback exists only for when the screen endpoint
 * itself was unreachable — when the screen ran and passed nobody, every
 * candidate failed the deterministic gate and falling back would render
 * exactly the page the screen rejected.
 */
export function pickFlywheelWinnerSessionId(
  passIds: string[],
  screenRan: boolean,
  shortlistedIds: string[],
): string | undefined {
  return passIds[0] ?? (screenRan ? undefined : shortlistedIds[0])
}

/**
 * The reel template a flywheel window asks for, from its viral spec
 * (packages/ship-fast-video/src/reel-templates.ts documents the HackUGC
 * archetype/format → template mapping), plus the curated prompt the worker
 * types for a real-time build. Deterministic: same spec, same answer. No
 * spec (HackUGC off / unavailable) → the original showcase.
 */
export function reelTemplateForWindow(
  spec:
    | { seed: string; hookArchetypeId?: string; formatLabel?: string }
    | undefined,
): { reelTemplate: ReelTemplateId; realtimePrompt?: string } {
  const reelTemplate = selectReelTemplate(spec)
  return reelTemplate === 'realtime-build' && spec
    ? { reelTemplate, realtimePrompt: pickRealtimePrompt(spec.seed) }
    : { reelTemplate }
}
