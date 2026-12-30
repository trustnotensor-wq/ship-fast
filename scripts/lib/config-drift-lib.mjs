const REQUIRED_WEB_ENV = [
  'APP_BASE_URL',
  'CONVEX_URL',
  'VITE_CONVEX_URL',
  'CLERK_SECRET_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'BILLING_WEBHOOK_MUTATION_SECRET',
  'GITHUB_WEBHOOK_SECRET',
  'GITHUB_WEBHOOK_MUTATION_SECRET',
  'SHIP_FAST_IP_HASH_SALT',
  // Global daily LLM-call ceiling (src/lib/spend-cap.ts). Absent or
  // malformed silently means "no cap" — production must set it.
  'MODEL_DAILY_CALL_CAP',
  // Browserless fleet — gallery screenshots and clone capture silently
  // return null when missing, which degrades core product features
  // (previews, gallery thumbnails) without any error. Required so a
  // missing var fails the build instead of shipping a broken deploy.
  'BROWSERLESS_HOST',
  'BROWSERLESS_TOKEN',
  // Core generation LLM — callOpenRouter throws if missing, causing
  // "All generation candidates failed" on every user generation.
  'OPENROUTER_API_KEY',
  // Shared server→Convex auth secret — gates sessions.create, anon
  // generation, claimAnonymousSessions, GitHub OAuth, translation cache,
  // content cache, lakebed seed, fraud review, DLQ, shareBonus.
  'SHARE_BONUS_MUTATION_SECRET',
  // Admin/MCP OAuth & JWKS — missing breaks admin auth entirely.
  'CLERK_JWT_ISSUER_DOMAIN',
  // Convex secret for gallery preview generation — empty returns forbidden.
  'GALLERY_PREVIEW_MUTATION_SECRET',
  // Convex secret for content moderation audit path.
  'CONTENT_MODERATION_MUTATION_SECRET',
]

/**
 * Env vars that must be *defined* in production but where the empty string is
 * a valid — and safe — value, so the non-empty REQUIRED_WEB_ENV check does not
 * fit. TRUSTED_PROXY_IP_HEADERS='' means "trust no proxy IP headers", which is
 * the safe value behind Traefik (see src/lib/client-ip.ts); leaving it unset
 * falls back to trusting spoofable defaults.
 */
const REQUIRED_PRESENCE_WEB_ENV = ['TRUSTED_PROXY_IP_HEADERS']
const STRIPE_ENV = new Set(['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'])
const PROVIDER_MANAGED_SECRETS = new Set([
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
])

const REQUIRED_CONVEX_ENV = [
  'BILLING_WEBHOOK_MUTATION_SECRET',
  'GALLERY_PREVIEW_MUTATION_SECRET',
  'CONTENT_MODERATION_FINGERPRINT_SECRET',
  'CONTENT_MODERATION_MUTATION_SECRET',
  'GITHUB_WEBHOOK_MUTATION_SECRET',
  // The single shared server-caller secret. Gates sessions.create, anon
  // generation (CLIENT_IP_REQUIRED), claimAnonymousSessionsByClientId,
  // github OAuth, translation cache, content cache, lakebed seed, fraud
  // review, DLQ, and shareBonus. Missing it = all server-mediated flows
  // fail closed. Was missing from this list — the drift checker would not
  // catch a Convex deployment without it.
  'SHARE_BONUS_MUTATION_SECRET',
  // The public origin of the app that owns this Convex deployment. Convex
  // actions use it to call back into the app — the video flywheel POSTs
  // /api/flywheel/screen and /api/video/trigger through it. Missing it does
  // not throw: both call sites log a warning and carry on, so an absent
  // APP_BASE_URL silently disabled the entire reel pipeline while every
  // deploy check passed. The reconciler now fails closed, but this makes the
  // build catch it first.
  'APP_BASE_URL',
]

const BOOLEAN_ENV = ['DISABLE_PAYWALL', 'DISABLE_LIMIT', 'STRIPE_ENABLED']

/**
 * Flags that disable a security control, and the value that disables it.
 *
 * Validating only the *syntax* of these booleans is not a control: a
 * well-formed `DISABLE_PAYWALL=true` passes a syntax check and then makes
 * every caller bypass billing. Production must reject the dangerous
 * value itself, not merely a malformed one.
 *
 * Absent is safe — each flag is opt-in and defaults to the enforcing behaviour.
 */
const PRODUCTION_FORBIDDEN_FLAG_VALUES = {
  DISABLE_PAYWALL: { unsafe: 'true', control: 'the paywall' },
  DISABLE_LIMIT: { unsafe: 'true', control: 'generation quotas' },
}

/** Names of every flag whose dangerous value production refuses. */
export const PRODUCTION_SAFETY_FLAGS = Object.keys(
  PRODUCTION_FORBIDDEN_FLAG_VALUES,
)
const SECRET_ENV = REQUIRED_WEB_ENV.filter(
  (name) => /(SECRET|SALT)$/i.test(name) && !PROVIDER_MANAGED_SECRETS.has(name),
)
const REQUIRED_LIVE_CREDENTIAL_PREFIXES = {
  CLERK_SECRET_KEY: 'sk_live_',
  RAZORPAY_KEY_ID: 'rzp_live_',
  STRIPE_SECRET_KEY: 'sk_live_',
  VITE_CLERK_PUBLISHABLE_KEY: 'pk_live_',
}

const value = (env, name) => String(env[name] ?? '').trim()
const isStripeDisabled = (env) => value(env, 'STRIPE_ENABLED') === 'false'
const isValidIpHashSalt = (salt) => {
  if (/^[0-9a-f]{64}$/i.test(salt)) return true
  if (!/^[A-Za-z0-9+/_-]{43}=?$/.test(salt)) return false
  const normalized = salt.replace(/-/g, '+').replace(/_/g, '/')
  return Buffer.from(normalized.padEnd(44, '='), 'base64').length === 32
}

/**
 * Parses `convex env list` output into a name -> value map.
 *
 * Values matter, not just names: a bypass flag set on the Convex deployment
 * disables the same control as one set on the web service, and the two
 * environments are configured independently.
 */
export const parseConvexEnvironment = (output) => {
  const parsed = {}
  for (const line of output.split(/\r?\n/)) {
    const separator = line.indexOf('=')
    if (separator <= 0) continue
    parsed[line.slice(0, separator).trim()] = line.slice(separator + 1).trim()
  }
  return parsed
}

export const parseConvexEnvironmentNames = (output) =>
  new Set(
    output
      .split(/\r?\n/)
      .map((line) => line.slice(0, line.indexOf('=')).trim())
      .filter(Boolean),
  )

export const validateProductionConfig = ({
  env,
  convexEnvNames,
  convexEnv,
  isStaging = false,
}) => {
  const errors = []
  for (const name of REQUIRED_WEB_ENV) {
    if (isStripeDisabled(env) && STRIPE_ENV.has(name)) continue
    if (!value(env, name)) errors.push(`missing web env: ${name}`)
  }
  for (const name of REQUIRED_PRESENCE_WEB_ENV) {
    if (env[name] === undefined) errors.push(`missing web env: ${name}`)
  }
  // A malformed cap silently disables the ceiling (spend-cap falls back to
  // Infinity), so reject anything that is not a positive integer.
  if (
    value(env, 'MODEL_DAILY_CALL_CAP') &&
    !/^[1-9]\d*$/.test(value(env, 'MODEL_DAILY_CALL_CAP'))
  ) {
    errors.push('MODEL_DAILY_CALL_CAP must be a positive integer')
  }
  for (const name of SECRET_ENV) {
    if (isStripeDisabled(env) && STRIPE_ENV.has(name)) continue
    if (value(env, name).length > 0 && value(env, name).length < 32) {
      errors.push(`secret too short: ${name}`)
    }
  }
  for (const name of BOOLEAN_ENV) {
    const configured = value(env, name)
    if (configured && configured !== 'true' && configured !== 'false') {
      errors.push(`invalid boolean: ${name}`)
    }
  }
  // Reject the dangerous *value*, in both the web and Convex environments.
  // A bypass set only on the Convex deployment is just as production-unsafe as
  // one set on the web service, and the two are configured separately.
  for (const [name, { unsafe, control }] of Object.entries(
    PRODUCTION_FORBIDDEN_FLAG_VALUES,
  )) {
    if (value(env, name).toLowerCase() === unsafe) {
      errors.push(`production must not disable ${control}: ${name}=${unsafe}`)
    }
    if (convexEnv && value(convexEnv, name).toLowerCase() === unsafe) {
      errors.push(
        `production Convex must not disable ${control}: ${name}=${unsafe}`,
      )
    }
  }
  if (
    value(env, 'SHIP_FAST_IP_HASH_SALT') &&
    !isValidIpHashSalt(value(env, 'SHIP_FAST_IP_HASH_SALT'))
  ) {
    errors.push('SHIP_FAST_IP_HASH_SALT must encode exactly 32 bytes')
  }
  // Skip live credential prefix checks in staging mode
  if (!isStaging) {
    for (const [name, prefix] of Object.entries(
      REQUIRED_LIVE_CREDENTIAL_PREFIXES,
    )) {
      if (isStripeDisabled(env) && name === 'STRIPE_SECRET_KEY') continue
      if (!value(env, name).startsWith(prefix)) {
        errors.push(`production credential is not live: ${name}`)
      }
    }
  }
  // Relax Convex env checks in staging mode
  if (convexEnvNames && !isStaging) {
    for (const name of REQUIRED_CONVEX_ENV) {
      if (!convexEnvNames.has(name)) errors.push(`missing Convex env: ${name}`)
    }
  }
  return { ok: errors.length === 0, errors }
}

export {
  REQUIRED_CONVEX_ENV,
  REQUIRED_LIVE_CREDENTIAL_PREFIXES,
  REQUIRED_WEB_ENV,
}
