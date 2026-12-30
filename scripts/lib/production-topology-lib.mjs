/**
 * Pure evaluation of a production topology report.
 *
 * Split from the I/O so the rules can be tested without a server: the script
 * gathers facts (health response, service env, traefik routing) and this module
 * decides whether those facts are acceptable. No secret value is ever an input
 * here — only names, presence, and the values of non-secret flags.
 */

/** Convex Cloud is the only supported backend; a self-hosted path must not exist. */
export const FORBIDDEN_SELF_HOSTED_ENV = [
  'CONVEX_SELF_HOSTED_URL',
  'CONVEX_SELF_HOSTED_ADMIN_KEY',
]

/** Flags whose dangerous value disables a security control in production. */
export const FORBIDDEN_FLAG_VALUES = {
  DISABLE_PAYWALL: 'true',
  DISABLE_LIMIT: 'true',
}

/**
 * Configuration the customer-critical paths cannot run without. Grouped by the
 * path each one serves so a failure names the capability that is broken, not
 * just a variable.
 */
export const REQUIRED_BY_CAPABILITY = {
  'sign-in': [
    'CLERK_SECRET_KEY',
    'VITE_CLERK_PUBLISHABLE_KEY',
    'CLERK_JWT_ISSUER_DOMAIN',
  ],
  generation: ['GROQ_API_KEY', 'GROQ_MODEL'],
  convex: ['CONVEX_URL', 'VITE_CONVEX_URL'],
  payments: [
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
  ],
  webhooks: [
    'BILLING_WEBHOOK_MUTATION_SECRET',
    'CONTENT_MODERATION_MUTATION_SECRET',
  ],
  domain: ['APP_BASE_URL', 'NEXT_PUBLIC_BASE_DOMAIN'],
  privacy: ['SHIP_FAST_IP_HASH_SALT'],
}

/** Credentials that must be the live variant, matched by prefix only. */
export const REQUIRED_LIVE_PREFIXES = {
  CLERK_SECRET_KEY: 'sk_live_',
  CLERK_PUBLISHABLE_KEY: 'pk_live_',
  VITE_CLERK_PUBLISHABLE_KEY: 'pk_live_',
  RAZORPAY_KEY_ID: 'rzp_live',
}

const trimmed = (env, name) => String(env[name] ?? '').trim()

const isConvexCloudUrl = (url) =>
  /^https:\/\/[a-z0-9-]+\.convex\.cloud\/?$/i.test(url)

/**
 * @param facts.env            service environment (names → values)
 * @param facts.health         parsed `/api/health` body, or null if unreachable
 * @param facts.healthStatus   HTTP status of the health request
 * @param facts.serviceReplicas e.g. "1/1"
 * @param facts.configurationAvailable whether service environment facts were read
 */
export const evaluateProductionTopology = (facts) => {
  const env = facts.env ?? {}
  const configurationAvailable = facts.configurationAvailable !== false
  const errors = []
  const warnings = []

  if (configurationAvailable) {
    for (const [capability, names] of Object.entries(REQUIRED_BY_CAPABILITY)) {
      for (const name of names) {
        if (!trimmed(env, name)) {
          errors.push(`${capability}: missing required configuration ${name}`)
        }
      }
    }

    for (const [name, unsafe] of Object.entries(FORBIDDEN_FLAG_VALUES)) {
      const actual = trimmed(env, name).toLowerCase()
      if (actual === unsafe) {
        errors.push(
          `forbidden bypass flag ${name}=${unsafe} is set in production`,
        )
      }
    }

    for (const name of FORBIDDEN_SELF_HOSTED_ENV) {
      if (trimmed(env, name)) {
        errors.push(`self-hosted Convex path present: ${name} is set`)
      }
    }

    for (const name of ['CONVEX_URL', 'VITE_CONVEX_URL']) {
      const url = trimmed(env, name)
      if (url && !isConvexCloudUrl(url)) {
        errors.push(`${name} is not a Convex Cloud URL: ${url}`)
      }
    }

    const convexUrl = trimmed(env, 'CONVEX_URL')
    const viteConvexUrl = trimmed(env, 'VITE_CONVEX_URL')
    if (convexUrl && viteConvexUrl && convexUrl !== viteConvexUrl) {
      errors.push(
        'CONVEX_URL and VITE_CONVEX_URL point at different deployments; the server and the browser would disagree about where data lives',
      )
    }

    for (const [name, prefix] of Object.entries(REQUIRED_LIVE_PREFIXES)) {
      const value = trimmed(env, name)
      if (value && !value.startsWith(prefix)) {
        errors.push(
          `${name} is not a live credential (expected prefix ${prefix})`,
        )
      }
    }

    // Stripe is disabled for launch. A test key is then inert rather than wrong,
    // so it is a warning; a *live* Stripe key alongside the disable flag is a
    // contradiction worth surfacing loudly.
    const stripeEnabled = trimmed(env, 'STRIPE_ENABLED').toLowerCase()
    if (stripeEnabled !== 'false') {
      errors.push(
        `STRIPE_ENABLED must be "false" for launch, found "${stripeEnabled || '<absent>'}"`,
      )
    } else if (trimmed(env, 'STRIPE_SECRET_KEY').startsWith('sk_test_')) {
      warnings.push(
        'STRIPE_SECRET_KEY is a test key; inert while STRIPE_ENABLED=false',
      )
    }

    if (trimmed(env, 'BILLING_CREDIT_PACKS_ENABLED').toLowerCase() === 'true') {
      errors.push(
        'credit packs are open for sale but the launch contract keeps them closed',
      )
    }

    const issuer = trimmed(env, 'CLERK_JWT_ISSUER_DOMAIN')
    const frontendApi = trimmed(env, 'CLERK_FRONTEND_API_URL')
    if (issuer && frontendApi && !frontendApi.startsWith(issuer)) {
      warnings.push(
        `CLERK_FRONTEND_API_URL (${frontendApi}) does not match CLERK_JWT_ISSUER_DOMAIN (${issuer})`,
      )
    }
  } else {
    warnings.push(
      'service configuration was not evaluated because the deployed service environment was unreadable',
    )
  }

  if (facts.healthStatus !== 200) {
    errors.push(
      `health endpoint returned ${facts.healthStatus ?? 'no response'}`,
    )
  } else if (facts.health?.ok !== true) {
    errors.push(
      `health endpoint reports not ok: ${JSON.stringify(facts.health)}`,
    )
  } else if (facts.health.convex !== 'reachable') {
    errors.push(`health endpoint reports Convex ${facts.health.convex}`)
  }

  const release = facts.health?.release
  if (!release || release === 'unknown') {
    warnings.push(
      'deployed release is unidentified; set RELEASE_SHA at build time so a health check can name the build it passed for',
    )
  }

  if (
    facts.serviceReplicas &&
    !/^([1-9]\d*)\/\1$/.test(facts.serviceReplicas)
  ) {
    errors.push(
      `service is not fully converged: ${facts.serviceReplicas} replicas`,
    )
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    release: release ?? 'unknown',
  }
}
