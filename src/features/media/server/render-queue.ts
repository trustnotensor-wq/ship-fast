/**
 * Global serializer for video render child processes.
 *
 * Each render spawns Playwright Chromium (site capture) plus Remotion's
 * headless Chrome (renderMedia). Two concurrent renders exhaust the host's
 * memory and crash both ("Page crashed!", "browserContext.close: Target
 * closed" — observed 2026-09-15 when a manual trigger collided with the
 * hourly flywheel cron). One render at a time; later sessions wait in a
 * pending queue and are launched when the running child exits.
 */

export type RenderRequest = {
  sessionId: string
  slackTs?: string
}

export type EnqueueResult = 'started' | 'queued' | 'duplicate'

export function createRenderQueue(spawnRender: (req: RenderRequest) => void) {
  const inFlight = new Set<string>()
  const pending: RenderRequest[] = []
  let running = false

  function launch(req: RenderRequest) {
    running = true
    inFlight.add(req.sessionId)
    spawnRender(req)
  }

  return {
    enqueue(req: RenderRequest): EnqueueResult {
      if (
        inFlight.has(req.sessionId) ||
        pending.some((r) => r.sessionId === req.sessionId)
      ) {
        return 'duplicate'
      }
      if (running) {
        pending.push(req)
        return 'queued'
      }
      launch(req)
      return 'started'
    },
    /**
     * Jobs currently running plus waiting. The queue lives in process memory,
     * so it is lost on restart and nothing re-enqueues what was pending --
     * the Convex reconciler re-drives those from the `queued` rows instead.
     */
    depth(): number {
      return pending.length + (running ? 1 : 0)
    },
    // The caller MUST invoke this when the spawned child exits or errors.
    onChildExit(sessionId: string) {
      inFlight.delete(sessionId)
      const next = pending.shift()
      if (next) launch(next)
      else running = false
    },
  }
}
