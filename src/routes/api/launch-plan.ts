import { createFileRoute } from '@tanstack/react-router'

import { isLaunchPlanAccessAllowed } from './-launch-plan/launch-plan-access'
import launchPlanHead from './-launch-plan/launch-plan-head.html?raw'
import launchPlanOperation from './-launch-plan/launch-plan-operation.html?raw'
import launchPlanFlywheel from './-launch-plan/launch-plan-flywheel.html?raw'
import launchPlanArsenal from './-launch-plan/launch-plan-arsenal.html?raw'

/**
 * Serves the internal launch-operation plan, assembled from 4 partials:
 *   - launch-plan-head.html       (metadata + CSS + open <body>)
 *   - launch-plan-operation.html  (the 6-week launch plan, in a <details>)
 *   - launch-plan-flywheel.html   (auto-promote video flywheel, in a <details>)
 *   - launch-plan-arsenal.html    (launch arsenal research menu, in a <details>)
 *
 * Each body section is wrapped in a native <details>/<summary> toggle so
 * the user can collapse sections they're not currently working on. The
 * head partial contains all shared CSS; body partials contain only
 * markup. The final </body></html> is appended at serve time.
 *
 * Path: GET /api/launch-plan?token=<64-char-hex>
 *
 * The token is a 32-byte random hex string stored in LAUNCH_PLAN_TOKEN env
 * var. It's unguessable, so anyone with the link can view the plan — this
 * is the intended sharing model (e.g. sharing with collaborators like
 * Rodolfo). No Clerk auth required.
 *
 * The token is required on every deployed host (staging included). Only a
 * local dev server (`bun run dev` on localhost / 127.0.0.1) may omit it.
 *
 * Production hosts are refused outright (internal tools never run in
 * production). The token is checked with a constant-time comparison to avoid
 * timing side-channels.
 */

const launchPlanHtml = `${launchPlanHead}${launchPlanOperation}${launchPlanFlywheel}${launchPlanArsenal}</body>\n</html>`

const PRODUCTION_HOSTS = new Set(['ship-fast.ai'])

function isProductionHost(host: string): boolean {
  return PRODUCTION_HOSTS.has(host)
}

function notFoundResponse(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  })
}

export const Route = createFileRoute('/api/launch-plan')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const host = (request.headers.get('host') ?? '')
          .replace(/:\d+$/, '')
          .toLowerCase()
        if (isProductionHost(host)) return notFoundResponse()

        const url = new URL(request.url)
        const allowed = isLaunchPlanAccessAllowed({
          host,
          providedToken: url.searchParams.get('token') ?? '',
          expectedToken: process.env.LAUNCH_PLAN_TOKEN,
          isDev: import.meta.env.DEV,
        })
        if (!allowed) return notFoundResponse()

        return new Response(launchPlanHtml, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        })
      },
    },
  },
})
