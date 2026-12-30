import { createFileRoute } from '@tanstack/react-router'

import type { DmEnv } from '@/features/social-dm/meta-events'
import { processMetaPayload } from '@/features/social-dm/meta-dm-handler'
import {
  resolveVerifyChallenge,
  verifyMetaSignature,
} from '@/features/social-dm/meta-signature'

export const Route = createFileRoute('/api/social/meta-webhook')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const challenge = resolveVerifyChallenge(
          new URL(request.url).searchParams,
          process.env.META_WEBHOOK_VERIFY_TOKEN,
        )
        return challenge === null
          ? new Response('Forbidden', { status: 403 })
          : new Response(challenge, {
              headers: { 'Content-Type': 'text/plain' },
            })
      },
      POST: async ({ request }) => {
        const raw = await request.text()
        if (
          !verifyMetaSignature(
            raw,
            request.headers.get('x-hub-signature-256'),
            [process.env.META_APP_SECRET, process.env.IG_APP_SECRET],
          )
        ) {
          console.warn('[social-dm] webhook signature rejected')
          return new Response('Forbidden', { status: 403 })
        }
        let payload: unknown
        try {
          payload = JSON.parse(raw)
        } catch {
          return new Response('ok')
        }
        // Ack fast; Meta retries on slow/failed responses.
        void processMetaPayload(payload, { env: process.env as DmEnv })
        return new Response('ok')
      },
    },
  },
})
