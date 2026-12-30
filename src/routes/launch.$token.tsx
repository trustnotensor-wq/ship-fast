import { createFileRoute } from '@tanstack/react-router'

import { LaunchPlanPage } from '@/features/launch/components/LaunchPlanPage'

/**
 * Internal launch-operation plan — token-gated.
 *
 * Access requires a 64-char hex token in the URL path that matches the
 * LAUNCH_PLAN_TOKEN env var. No Clerk auth needed — anyone with the link
 * can view and check items, which is the intended sharing model (e.g.
 * sharing with Rodolfo). The token is unguessable (32 random bytes).
 *
 * The document itself is served by /api/launch-plan, which also verifies
 * the token server-side — the route guard here is just navigation UX, not
 * an authorization boundary.
 *
 * On localhost, the tokenless /launch route also works for developer
 * convenience.
 */
export const Route = createFileRoute('/launch/$token')({
  component: () => {
    const { token } = Route.useParams()
    return <LaunchPlanPage token={token} />
  },
})
