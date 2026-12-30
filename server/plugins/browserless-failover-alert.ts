import { definePlugin } from 'nitro'

import { setBrowserlessFailoverAlert } from '@ship-fast/engine/browserless-failover.ts'
import { sendSharedNotification } from '../../convex/lib/slack_notifications_shared'

/**
 * Nitro plugin: wires the Slack notifier into the Browserless failover
 * module at server startup.
 *
 * When the primary Browserless instance fails and traffic falls over to
 * the fallback, this sends a Slack alert (rate-limited to 1 per 5 min)
 * so the team knows the primary is down.
 */
export default definePlugin(() => {
  setBrowserlessFailoverAlert(
    ({ endpoint, primaryHost, fallbackHost, error }) => {
      void sendSharedNotification({
        emoji: '🚨',
        title: 'Browserless failover — primary unavailable',
        color: '#FF6B35',
        fields: [
          { label: 'Primary', value: primaryHost || '(unset)' },
          { label: 'Fallback', value: fallbackHost || '(unset)' },
          { label: 'Endpoint', value: `/${endpoint}` },
          { label: 'Error', value: error.slice(0, 500) },
          {
            label: 'Impact',
            value:
              'Gallery screenshots, clone capture, and moodboard analysis are running on the fallback instance. Fix the primary.',
          },
        ],
      })
    },
  )
})
