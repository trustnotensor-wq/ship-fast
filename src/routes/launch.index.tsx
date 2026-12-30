import { createFileRoute, redirect } from '@tanstack/react-router'

import { LaunchPlanPage } from '@/features/launch/components/LaunchPlanPage'

/**
 * Tokenless /launch route — local development only.
 *
 * On localhost, `http://localhost:3000/launch` renders the launch plan
 * without requiring a token in the URL. The API route also skips the
 * token check for localhost hosts.
 *
 * On staging and production, this route redirects to `/`. Staging still
 * requires the token-gated /launch/$token route; production blocks all
 * internal tools entirely.
 *
 * The guard blocks only known production/staging hosts rather than
 * allowlisting localhost, so any local development host (0.0.0.0,
 * container names, CMUX embedded browser origins) works.
 */
export const Route = createFileRoute('/launch/')({
  beforeLoad: () => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase()
      if (host === 'ship-fast.ai' || host === 'staging.ship-fast.ai') {
        throw redirect({ to: '/', replace: true })
      }
    }
  },
  component: () => <LaunchPlanPage />,
})
