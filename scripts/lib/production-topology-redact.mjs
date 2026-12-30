/**
 * Redaction boundary for the production service environment.
 *
 * Kept in its own module so it can be exercised without running the verifier's
 * SSH/network I/O.
 */

/**
 * Names whose VALUE the evaluator genuinely needs, and which carry no secret:
 * bypass flags, backend URLs, and public domains.
 */
const NON_SECRET_VALUE_NAMES = new Set([
  'DISABLE_PAYWALL',
  'DISABLE_LIMIT',
  'STRIPE_ENABLED',
  'BILLING_CREDIT_PACKS_ENABLED',
  'CONVEX_URL',
  'VITE_CONVEX_URL',
  'CLERK_JWT_ISSUER_DOMAIN',
  'CLERK_FRONTEND_API_URL',
  'GROQ_MODEL',
  'NODE_ENV',
])

/**
 * Credentials the evaluator inspects by PREFIX only (live-vs-test). Keeping
 * more than the prefix would be keeping the credential.
 */
const PREFIX_ONLY_NAMES = new Set([
  'CLERK_SECRET_KEY',
  'CLERK_PUBLISHABLE_KEY',
  'VITE_CLERK_PUBLISHABLE_KEY',
  'RAZORPAY_KEY_ID',
  'STRIPE_SECRET_KEY',
])

/** `sk_live_`, `pk_live_`, `rzp_live`, `sk_test_` are all 8 characters. */
const PREFIX_KEEP_CHARS = 8

const PRESENT = '<present>'

/**
 * Reduce a raw production environment to the minimum the evaluator needs.
 *
 * The SSH read returns the FULL production environment — every API key, every
 * webhook secret. Nothing downstream needs those values, and the report is
 * printed to a terminal and uploaded as a CI artifact. Redacting here, at the
 * boundary, means a future `JSON.stringify(env)` anywhere downstream cannot
 * dump production secrets: they were never in the object to begin with.
 *
 * Presence is preserved for every name (`<present>`), because the evaluator's
 * "missing required configuration" check is a truthiness test.
 */
export const redactServiceEnv = (rawEnv) => {
  const redacted = {}
  for (const [name, value] of Object.entries(rawEnv)) {
    const text = String(value ?? '')
    if (NON_SECRET_VALUE_NAMES.has(name)) {
      redacted[name] = text
    } else if (PREFIX_ONLY_NAMES.has(name)) {
      redacted[name] = text.slice(0, PREFIX_KEEP_CHARS)
    } else if (text.trim().length > 0) {
      redacted[name] = PRESENT
    } else {
      redacted[name] = ''
    }
  }
  return redacted
}
