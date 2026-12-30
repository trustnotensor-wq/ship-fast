import { ConvexClient } from 'convex/browser'

import { api } from '@/../convex/_generated/api'
import { readServerMutationSecret } from '@/lib/serverMutationSecret'
import { getRuntimeConvexUrl } from '@/shared/env/convex-runtime'

/**
 * How one `waitForSessionPage` call ended. Settled: the homepage is
 * renderable (`ready`), the generation failed or finished with nothing to
 * paint (`failed`), the session does not exist (`missing`), or the
 * generation's own deadline passed / the wait could not run (`deadline`) —
 * the page renders and its live Convex queries take over. Not settled:
 * `building` — this call reached its hold limit while the page is still
 * being built; the caller waits again (`waitForPageInBrowser`).
 */
export type SessionPageOutcome =
  | 'ready'
  | 'failed'
  | 'missing'
  | 'deadline'
  | 'building'

/**
 * Longest a generation can run (the pinned-story timeout, 150 s, in
 * `generation-runner.ts`) plus room for queueing, measured from the session's
 * creation. A session still building past this is stuck; the wait ends and
 * the dashboard shows whatever the session has.
 */
const GENERATION_DEADLINE_MS = 180_000

/**
 * One websocket for the whole process, opened on the first wait. Each waiting
 * session holds one subscription to a content-free query whose result only
 * changes when the page's phase does, so a wait costs a couple of messages,
 * never a poll.
 */
let sharedClient: ConvexClient | undefined
const sharedConvexClient = (): ConvexClient => {
  sharedClient ??= new ConvexClient(getRuntimeConvexUrl(), { logger: false })
  return sharedClient
}

/**
 * Longest one call is held. TanStack Start force-closes a server-rendered
 * document stream after 120 s (its fixed SSR stream lifetime), which would
 * cut a held document before the content could replace the loader. Past
 * this, the call answers `building` and the browser calls again — no
 * server-side loop. Generations normally land in 8-17 s; only the longest
 * (up to 150 s) reach it.
 */
const MAX_REQUEST_HOLD_MS = 100_000

/** Concurrent requests for the same session share one subscription. */
const waits = new Map<string, Promise<SessionPageOutcome>>()

export const waitForSessionPageOnServer = (
  lookup: string,
): Promise<SessionPageOutcome> => {
  const shared = sharedSessionPageWait(lookup)
  let hold: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    shared,
    new Promise<SessionPageOutcome>((resolve) => {
      hold = setTimeout(() => resolve('building'), MAX_REQUEST_HOLD_MS)
    }),
  ]).finally(() => clearTimeout(hold))
}

const sharedSessionPageWait = (lookup: string): Promise<SessionPageOutcome> => {
  const existing = waits.get(lookup)
  if (existing) return existing

  const serverSecret = readServerMutationSecret()
  // Without the secret the phase query refuses every call: nothing to wait on.
  if (serverSecret === undefined) return Promise.resolve('deadline')

  const wait = new Promise<SessionPageOutcome>((resolve) => {
    let settled = false
    // Backstop until the first result says when the session was created.
    let deadline = setTimeout(() => finish('deadline'), GENERATION_DEADLINE_MS)
    const finish = (outcome: SessionPageOutcome) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      // The first result can arrive synchronously, before `onUpdate` returned
      // and before this wait was registered: clean up a tick later.
      queueMicrotask(() => {
        subscription.unsubscribe()
        waits.delete(lookup)
      })
      resolve(outcome)
    }
    const subscription = sharedConvexClient().onUpdate(
      api.sessions.getSessionPagePhase,
      { lookup, serverSecret },
      (result) => {
        if (result.phase !== 'building') {
          finish(result.phase)
          return
        }
        clearTimeout(deadline)
        deadline = setTimeout(
          () => finish('deadline'),
          Math.max(0, result.createdAt + GENERATION_DEADLINE_MS - Date.now()),
        )
      },
      () => finish('deadline'),
    )
  })
  waits.set(lookup, wait)
  return wait
}
