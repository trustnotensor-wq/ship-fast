import { createFileRoute } from '@tanstack/react-router'
import { spawn } from 'node:child_process'
import * as path from 'node:path'

import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { createRenderQueue } from '@/features/media/server/render-queue'
import {
  readServerMutationSecret,
  requireServerCaller,
} from '@/lib/serverMutationSecret'

const scriptPath = path.resolve(
  process.cwd(),
  'packages/ship-fast-video/scripts/render-for-session.ts',
)

// One render process at a time — concurrent Chromium + Remotion renders
// exhaust host memory and crash both. Later triggers wait in the queue.
const MAX_QUEUE_DEPTH = 20

const renderQueue = createRenderQueue((req) => {
  // Spawn the render script as a child process using tsx (TypeScript runner).
  // The script runs with the full production node_modules (including
  // remotion, playwright, etc.) which are available at runtime but
  // not during the Vite build — so we can't import them directly.
  // Invoke tsx's entrypoint directly rather than `npx tsx`: if the bin link
  // were ever missing, `npx` silently falls back to downloading tsx from the
  // npm registry inside a production container.
  const child = spawn(
    process.execPath,
    [
      path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      scriptPath,
      req.sessionId,
      req.slackTs ?? '',
    ],
    {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'pipe',
    },
  )

  // Stream child output to container logs for debugging.
  child.stdout.on('data', (d) => {
    process.stdout.write(d)
  })
  child.stderr.on('data', (d) => {
    process.stderr.write(d)
  })

  child.on('exit', () => renderQueue.onChildExit(req.sessionId))
  child.on('error', (err) => {
    console.error('Failed to spawn render script:', err.message)
    renderQueue.onChildExit(req.sessionId)
  })
})

export const Route = createFileRoute('/api/video/trigger')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = requireServerCaller(request)
        if (denied) return denied

        let body: { sessionId?: string; slackTs?: string }
        try {
          body = await request.json()
        } catch {
          return Response.json({ error: 'Invalid JSON' }, { status: 400 })
        }

        if (!body.sessionId) {
          return Response.json(
            { error: 'sessionId is required' },
            { status: 400 },
          )
        }

        // `videoFlywheel.enabled` is the master switch for all automatic
        // video work — checked here at the single choke point so every
        // caller (generation handler, reconciler, flywheel, auto-promote)
        // is covered. Fail-open on read errors, matching the codebase's
        // flag convention (a Convex blip must not silently disable renders).
        try {
          const flagClient = createRuntimeConvexHttpClient()
          const videoEnabled = await flagClient.query(
            api.featureFlags.isVideoFlywheelEnabled,
            { secret: readServerMutationSecret() },
          )
          if (!videoEnabled) {
            return Response.json(
              {
                status: 'disabled',
                message: 'videoFlywheel.enabled is off — no render started',
              },
              { status: 409 },
            )
          }
        } catch {
          // Flag unreadable — proceed; the render path predates the flag.
        }

        // The queue lives in process memory and each render takes ~90s, so an
        // unbounded backlog just grows until the container restarts and drops
        // it. Refuse before enqueuing instead: the Convex reconciler re-drives
        // the job from its `queued` row on a later tick.
        if (renderQueue.depth() >= MAX_QUEUE_DEPTH) {
          return Response.json(
            {
              status: 'queue_full',
              message: `Render queue is full (${MAX_QUEUE_DEPTH}) — retry later`,
            },
            { status: 429 },
          )
        }

        const result = renderQueue.enqueue({
          sessionId: body.sessionId,
          slackTs: body.slackTs,
        })

        if (result === 'duplicate') {
          return Response.json(
            {
              status: 'already_processing',
              message: 'Session is already being processed',
            },
            { status: 409 },
          )
        }

        // Return immediately — the render runs in the background.
        // The generation handler's fetch would be aborted by the HTTP
        // response closing if we waited for the 60+ second render.
        return Response.json(
          result === 'queued'
            ? {
                status: 'queued',
                message: `Render queued for session ${body.sessionId} — another render is in progress`,
              }
            : {
                status: 'accepted',
                message: `Render started for session ${body.sessionId}`,
              },
        )
      },
    },
  },
})
