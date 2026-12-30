/**
 * Fail the build if a secret-looking variable is exposed to the client bundle.
 *
 * `envPrefix` in `vite.config.ts` inlines EVERY variable matching one of the
 * configured prefixes into the browser bundle. That is by design for public
 * config, but it means one mistyped variable name — `VITE_PEXELS_API_KEY`
 * instead of `PEXELS_API_KEY` — publishes a credential to every visitor,
 * permanently, with no error anywhere. This turns that silent failure into a
 * build failure.
 *
 * There are TWO independent detectors, because either alone has a blind spot:
 *
 *   1. NAME  — the variable is called something like `..._API_KEY`. Cheap and
 *              precise, but blind to `VITE_PEXELS` or `VITE_GROQ`, which are
 *              credentials with innocent names.
 *   2. VALUE — the value has the shape of a credential: a known provider token
 *              prefix, a JWT, a PEM block, a webhook URL, or simply a long
 *              high-entropy opaque string. Catches the innocent names.
 *
 * A variable is reported if EITHER detector fires and it is not allowlisted.
 */

/**
 * Prefixes Vite inlines into the client bundle.
 *
 * MUST stay in sync with `envPrefix` in vite.config.ts. The first two are the
 * obvious ones; the three MEDUSA_* entries were inlined there but were missing
 * here, so anything under them was never checked at all.
 */
const CLIENT_EXPOSED_PREFIXES = [
  'VITE_',
  'NEXT_PUBLIC_',
  'MEDUSA_ADMIN_URL',
  'MEDUSA_STOREFRONT_',
  'MEDUSA_PUBLISHABLE_',
]

/** Name fragments that mean "this is a credential". */
const SECRET_NAME_PATTERN =
  /(?:^|_)(?:API_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY|ACCESS_KEY|CLIENT_SECRET|WEBHOOK_SECRET|ADMIN_KEY)(?:$|_)/

/**
 * Publishable-by-design values. These are meant to ship to the browser and
 * are safe: provider SDKs treat them as public identifiers.
 */
const ALLOWLIST = new Set([
  'VITE_CLERK_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY',
  'VITE_STRIPE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY',
  'VITE_RAZORPAY_KEY_ID',
  'NEXT_PUBLIC_RAZORPAY_KEY_ID',
  'VITE_MEDUSA_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY',
  'MEDUSA_PUBLISHABLE_KEY',
  'MEDUSA_PUBLISHABLE_API_KEY',
  'VITE_POSTHOG_KEY',
  'NEXT_PUBLIC_POSTHOG_KEY',
  // LogRocket's app id is an "org/app" slug embedded in LogRocket.init in the
  // browser. Publishable by design; it trips the entropy heuristic otherwise.
  'VITE_LOGROCKET_APP_ID',
  'NEXT_PUBLIC_LOGROCKET_APP_ID',
  // Git commit SHA inlined for release tagging — high entropy, zero secrecy.
  'VITE_RELEASE_SHA',
])

/**
 * Value prefixes that are published to browsers by design. Checked before the
 * shape heuristics so a publishable key is never reported on entropy alone.
 */
const PUBLISHABLE_VALUE_PREFIXES = [
  'pk_', // Stripe / Clerk / Medusa publishable
  'dub_pk_', // Dub.co publishable partner key
  'phc_', // PostHog project key
  'rzp_', // Razorpay key id
  'pat_pub_',
]

/**
 * Value prefixes that are credentials by construction. A single match is
 * enough — no entropy check needed.
 */
const SECRET_VALUE_PREFIXES = [
  'sk_live_',
  'sk_test_',
  'rk_live_',
  'rk_test_',
  'sk-', // OpenAI / Anthropic (`sk-ant-`) / generic
  'gsk_', // Groq
  'xoxb-',
  'xoxp-',
  'xoxa-',
  'xapp-',
  'ghp_',
  'gho_',
  'ghu_',
  'ghs_',
  'ghr_',
  'github_pat_',
  'glpat-',
  'AKIA',
  'ASIA',
  'AIza', // Google API key
  'hf_', // Hugging Face
  'pplx-', // Perplexity
  'r8_', // Replicate
  'npm_',
  'dop_v1_',
  'shpat_',
  'shpss_',
  'whsec_', // Stripe webhook signing secret
  'SG.', // SendGrid
]

/** Values that are credentials regardless of prefix or entropy. */
const SECRET_VALUE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  {
    label: 'a PEM private key block',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY/,
  },
  {
    label: 'a JSON Web Token',
    pattern: /^ey[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/,
  },
  {
    label: 'a Slack webhook URL',
    pattern: /^https:\/\/hooks\.slack\.com\/services\//,
  },
  {
    label: 'a Discord webhook URL',
    pattern: /^https:\/\/discord(?:app)?\.com\/api\/webhooks\//,
  },
  {
    label: 'a URL with embedded credentials',
    pattern: /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i,
  },
]

/** Shannon entropy in bits per character. */
function shannonEntropy(value: string): number {
  if (value.length === 0) return 0
  const counts = new Map<string, number>()
  for (const character of value)
    counts.set(character, (counts.get(character) ?? 0) + 1)
  let entropy = 0
  for (const count of counts.values()) {
    const probability = count / value.length
    entropy -= probability * Math.log2(probability)
  }
  return entropy
}

/** Opaque, token-shaped: no spaces, credential alphabet, long enough. */
const OPAQUE_TOKEN_SHAPE = /^[A-Za-z0-9+/=_.~-]{24,}$/
const ENTROPY_THRESHOLD = 3.6

/**
 * Why this value looks like a credential, or `null` if it does not.
 * Exported so a caller can explain the failure rather than just assert it.
 */
export function describeSecretValue(raw: string): string | null {
  const value = raw.trim()
  if (value.length === 0) return null

  for (const { label, pattern } of SECRET_VALUE_PATTERNS) {
    if (pattern.test(value)) return `the value looks like ${label}`
  }

  if (PUBLISHABLE_VALUE_PREFIXES.some((prefix) => value.startsWith(prefix)))
    return null

  const matchedPrefix = SECRET_VALUE_PREFIXES.find((prefix) =>
    value.startsWith(prefix),
  )
  if (matchedPrefix)
    return `the value starts with the credential prefix "${matchedPrefix}"`

  // Ordinary configuration — URLs, domains, booleans, numbers, enum strings —
  // must never trip the entropy heuristic.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return null
  if (/\s/.test(value)) return null
  if (!OPAQUE_TOKEN_SHAPE.test(value)) return null

  const entropy = shannonEntropy(value)
  if (entropy >= ENTROPY_THRESHOLD) {
    return `the value is a ${value.length}-character opaque high-entropy string (${entropy.toFixed(2)} bits/char)`
  }

  return null
}

export interface ClientExposedSecret {
  name: string
  reason: string
}

/**
 * Every client-inlined variable that looks like a credential, with the reason.
 */
export function findClientExposedSecretsDetailed(
  env: Record<string, string | undefined>,
): ClientExposedSecret[] {
  return Object.keys(env)
    .filter((name) =>
      CLIENT_EXPOSED_PREFIXES.some((prefix) => name.startsWith(prefix)),
    )
    .filter((name) => !ALLOWLIST.has(name))
    .filter((name) => (env[name] ?? '').trim().length > 0)
    .map((name) => {
      if (SECRET_NAME_PATTERN.test(name))
        return { name, reason: 'the variable name says it is a credential' }
      const reason = describeSecretValue(env[name] ?? '')
      return reason ? { name, reason } : null
    })
    .filter(isClientExposedSecret)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function isClientExposedSecret(
  entry: ClientExposedSecret | null,
): entry is ClientExposedSecret {
  return entry !== null
}

export function findClientExposedSecrets(
  env: Record<string, string | undefined>,
): string[] {
  return findClientExposedSecretsDetailed(env).map((entry) => entry.name)
}

export function assertNoClientExposedSecrets(
  env: Record<string, string | undefined> = process.env,
): void {
  const offenders = findClientExposedSecretsDetailed(env)
  if (offenders.length === 0) return

  throw new Error(
    [
      'Refusing to build: these variables are inlined into the PUBLIC client',
      'bundle by `envPrefix`, and they look like credentials:',
      ...offenders.map((entry) => `  - ${entry.name} — ${entry.reason}`),
      '',
      'Drop the client-exposed prefix so the value stays server-side, or add it',
      'to the allowlist in scripts/assert-no-secret-vite-vars.ts if the provider',
      'publishes it by design.',
    ].join('\n'),
  )
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const inspected = Object.keys(process.env).filter((name) =>
    CLIENT_EXPOSED_PREFIXES.some((prefix) => name.startsWith(prefix)),
  )
  if (inspected.length === 0) {
    // A pass over an empty environment proves nothing. Say so instead of
    // printing a reassuring "no secrets found" — that is how this check sat in
    // CI reporting success while inspecting nothing at all.
    console.error(
      'No client-exposed variables were present in the environment, so nothing ' +
        'was checked. Run this where the real env is injected (e.g. ' +
        '`infisical run --env=<env> -- bun scripts/assert-no-secret-vite-vars.ts`).',
    )
    process.exit(1)
  }
  assertNoClientExposedSecrets()
  console.log(
    `No client-exposed secrets found (${inspected.length} client-inlined variables checked).`,
  )
}
