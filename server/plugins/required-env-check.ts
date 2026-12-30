import { definePlugin } from 'nitro'

/**
 * Nitro plugin: runs once at server startup.
 *
 * Fails fast (process.exit(1)) if any required env var is missing in
 * production. This is the runtime safety net for the build-time
 * `verify:config-drift` check — it catches the case where someone removes
 * a var from the Dokploy env AFTER a successful build.
 *
 * In dev/staging the check is relaxed (warns but does not crash) so local
 * development isn't blocked by missing prod-only vars.
 *
 * When the server crashes, Docker Swarm's rolling update keeps the old
 * container running — the deploy fails without downtime.
 */
const REQUIRED_ENV = [
  'BROWSERLESS_HOST',
  'BROWSERLESS_TOKEN',
  'OPENROUTER_API_KEY',
  'SHARE_BONUS_MUTATION_SECRET',
  'CLERK_JWT_ISSUER_DOMAIN',
  'GALLERY_PREVIEW_MUTATION_SECRET',
  'CONTENT_MODERATION_MUTATION_SECRET',
] as const

export default definePlugin(() => {
  const isProduction = process.env.NODE_ENV === 'production'
  const missing = REQUIRED_ENV.filter(
    (name) => !String(process.env[name] ?? '').trim(),
  )

  if (missing.length === 0) return

  const msg = `[required-env-check] Missing required env vars: ${missing.join(', ')}`

  if (isProduction) {
    console.error(msg)
    console.error(
      '[required-env-check] Refusing to start — crashing so Docker keeps the old container.',
    )
    process.exit(1)
  } else {
    console.warn(`${msg} (non-prod — warning only)`)
  }
})
