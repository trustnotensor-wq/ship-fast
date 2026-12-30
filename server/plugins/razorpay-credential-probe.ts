import { definePlugin } from 'nitro'

import { runRazorpayCredentialProbe } from '../../src/features/billing/server/razorpay-credential-probe'

/**
 * Nitro plugin: runs once at server startup (dev and production).
 *
 * Verifies the Razorpay credentials with one cheap authenticated API call so
 * an invalid RAZORPAY_KEY_SECRET is alerted (Slack + error log) at deploy
 * time instead of being discovered by the first customer who hits checkout.
 *
 * The probe is fire-and-forget: it never blocks startup, times out after 5s,
 * and skips silently when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are absent
 * (local dev without billing keys).
 */
export default definePlugin(() => {
  runRazorpayCredentialProbe()
})
