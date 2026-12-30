/**
 * journey-seed.ts — seed a signed-in test user for journey tests.
 *
 * Journey flows that need an authenticated session cannot drive Clerk's modal:
 * this instance's only sign-in first factor is `email_code`, so there is no
 * password path, and an OTP round-trip is not something a flow can complete.
 *
 * Instead this mints a Clerk **sign-in token** for a dedicated test user. A
 * flow then launches Clerk's hosted sign-in page with that ticket, which
 * consumes it, creates a real session, and redirects back to the app already
 * signed in. Nothing is faked: the app sees an ordinary Clerk session.
 *
 * Two constraints are baked in and are easy to trip over:
 *   - The redirect target must be reachable over **IPv4**. Clerk rejects an
 *     IPv6 literal, and `vite dev` binds IPv6 only unless told otherwise, so
 *     the journey server is started with `--host 127.0.0.1`.
 *   - The address uses the `+clerk_test` convention, so Clerk never sends a
 *     real email.
 *
 *   bun scripts/journey/journey-seed.ts                 # seed + print ticket
 *   bun scripts/journey/journey-seed.ts --print-env     # shell exports for `maestro -e`
 *   bun scripts/journey/journey-seed.ts --teardown      # revoke sessions, delete user
 */

import { appendFile } from 'node:fs/promises'

const CLERK_API = 'https://api.clerk.com/v1'

const TEST_EMAIL = 'journey+clerk_test@ship-fast.ai'
const TEST_FIRST_NAME = 'Journey'
const TEST_LAST_NAME = 'Tester'

/** Long enough to outlive a full suite run, short enough not to linger. */
const TICKET_TTL_SECONDS = 1_800

type ClerkUser = {
  id: string
  email_addresses?: Array<{ email_address?: string }>
}

function readSecretKey(): string {
  const key = process.env.CLERK_SECRET_KEY?.trim()
  if (!key) {
    throw new Error(
      'CLERK_SECRET_KEY is not set. Run through `infisical run --env=dev --` or source .env.local.',
    )
  }
  if (!key.startsWith('sk_test_')) {
    // Seeding creates and deletes users. Refuse to do that against production.
    throw new Error(
      `Refusing to seed with a non-development Clerk key (${key.slice(0, 8)}…). Journey seeding is development-only.`,
    )
  }
  return key
}

async function clerk<T>(
  secretKey: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${CLERK_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
  const body: T | null = await response.json().catch(() => null)
  if (!response.ok || body === null) {
    throw new Error(
      `Clerk ${init?.method ?? 'GET'} ${path} failed (${response.status}): ${JSON.stringify(body).slice(0, 400)}`,
    )
  }
  return body
}

async function findTestUser(secretKey: string): Promise<ClerkUser | null> {
  const users = await clerk<Array<ClerkUser> | { data?: Array<ClerkUser> }>(
    secretKey,
    `/users?email_address=${encodeURIComponent(TEST_EMAIL)}&limit=1`,
  )
  const rows = Array.isArray(users) ? users : (users.data ?? [])
  return rows[0] ?? null
}

async function ensureTestUser(secretKey: string): Promise<ClerkUser> {
  const existing = await findTestUser(secretKey)
  if (existing) return existing

  return clerk<ClerkUser>(secretKey, '/users', {
    method: 'POST',
    body: JSON.stringify({
      email_address: [TEST_EMAIL],
      first_name: TEST_FIRST_NAME,
      last_name: TEST_LAST_NAME,
      skip_password_requirement: true,
    }),
  })
}

async function createSignInTicket(
  secretKey: string,
  userId: string,
): Promise<string> {
  const token = await clerk<{ token?: string }>(secretKey, '/sign_in_tokens', {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId,
      expires_in_seconds: TICKET_TTL_SECONDS,
    }),
  })
  if (!token.token) throw new Error('Clerk returned no sign-in token.')
  return token.token
}

/**
 * Clerk's hosted sign-in origin, derived from the publishable key rather than
 * hardcoded: the key encodes the frontend API host, and the account portal
 * lives on the matching `.accounts.dev` domain.
 */
function accountsOrigin(): string {
  const publishableKey = (
    process.env.VITE_CLERK_PUBLISHABLE_KEY ??
    process.env.CLERK_PUBLISHABLE_KEY ??
    ''
  ).trim()
  if (!publishableKey) throw new Error('No Clerk publishable key in env.')

  const encoded = publishableKey.replace(/^pk_(test|live)_/, '')
  const frontendApi = atob(encoded).replace(/\$$/, '')
  const slug = frontendApi.replace('.clerk.accounts.dev', '')
  return `https://${slug}.accounts.dev`
}

async function teardown(secretKey: string): Promise<void> {
  const user = await findTestUser(secretKey)
  if (!user) {
    console.log('[journey-seed] no test user to remove')
    return
  }
  await clerk(secretKey, `/users/${user.id}`, { method: 'DELETE' })
  console.log(`[journey-seed] deleted ${user.id} (${TEST_EMAIL})`)
}

/**
 * Create a session and wait for its generation to finish.
 *
 * Generation journeys cannot start from the homepage submit button — see
 * tests/maestro/JOURNEY-TESTING-STATUS.md — so the artefact a flow needs to assert
 * against is produced through the same public API the UI calls. The engine
 * still runs its real pipeline; only the provider socket is the mock, so this
 * costs nothing.
 */
async function seedGeneratedSession(appUrl: string): Promise<string> {
  const stamp = Date.now()
  const response = await fetch(new URL('/api/sessions/create', appUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-ship-fast-owner-secret': `journey-${stamp}`,
    },
    body: JSON.stringify({
      prompt: `A neighbourhood bakery website with online ordering and a seasonal menu (journey ${stamp})`,
      language: 'en',
      anonymousClientId: `journey-${stamp}`,
      // Required: `workspace` is the idempotency key. Reusing one (including
      // the empty default) collides with the previous session and fails with
      // DUPLICATE_WORKSPACE.
      workspace: `journey-${stamp}`,
    }),
  })
  const body: { sessionId?: string; error?: string } = await response.json()
  if (!response.ok || !body.sessionId) {
    throw new Error(
      `session create failed (${response.status}): ${body.error ?? JSON.stringify(body).slice(0, 200)}`,
    )
  }

  // Generation is fire-and-forget, so wait for the preview route to answer.
  const sessionId = body.sessionId
  for (let attempt = 0; attempt < 40; attempt++) {
    const preview = await fetch(new URL(`/preview/${sessionId}`, appUrl))
    if (preview.ok) return sessionId
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  throw new Error(`generation for ${sessionId} did not become previewable`)
}

async function main(): Promise<void> {
  const secretKey = readSecretKey()

  if (process.argv.includes('--teardown')) {
    await teardown(secretKey)
    return
  }

  const appUrl = process.env.JOURNEY_APP_URL ?? 'http://127.0.0.1:3100/'
  if (appUrl.includes('[')) {
    throw new Error(
      `JOURNEY_APP_URL must be IPv4-reachable; Clerk rejects an IPv6 literal (got ${appUrl}).`,
    )
  }

  const user = await ensureTestUser(secretKey)
  const ticket = await createSignInTicket(secretKey, user.id)

  const sessionId = process.argv.includes('--with-session')
    ? await seedGeneratedSession(appUrl)
    : undefined
  const signInUrl = `${accountsOrigin()}/sign-in?__clerk_ticket=${ticket}&redirect_url=${encodeURIComponent(appUrl)}`

  // A Clerk sign-in ticket is a live, single-use credential: anyone holding it
  // can authenticate as the test user until it expires. It must never be
  // written to a stream that gets archived — a CI job log is archived, public
  // on a public repo, and retained long after TICKET_TTL_SECONDS is moot.
  const inGitHubActions = Boolean(process.env.GITHUB_ACTIONS)
  const githubEnvFile = process.env.GITHUB_ENV

  // Belt and braces: ask the runner to redact the value from every log line,
  // in case some other step echoes it.
  if (inGitHubActions) console.log(`::add-mask::${ticket}`)

  if (process.argv.includes('--print-env')) {
    // In CI, hand the value to the job via $GITHUB_ENV — that file is consumed
    // by the runner and never rendered into the log.
    if (githubEnvFile) {
      await appendFile(
        githubEnvFile,
        [
          `JOURNEY_TICKET=${ticket}`,
          `JOURNEY_APP_URL=${appUrl}`,
          `JOURNEY_USER_ID=${user.id}`,
          ...(sessionId ? [`JOURNEY_SESSION_ID=${sessionId}`] : []),
          '',
        ].join('\n'),
      )
      console.log(
        '[journey-seed] exported JOURNEY_TICKET / JOURNEY_APP_URL / JOURNEY_USER_ID to $GITHUB_ENV (ticket withheld from the log)',
      )
      return
    }

    // Local use: consumed as `eval "$(bun scripts/journey/journey-seed.ts --print-env)"`,
    // so the value has to be on stdout. That is a terminal, not an archive.
    console.log(`export JOURNEY_TICKET='${ticket}'`)
    console.log(`export JOURNEY_APP_URL='${appUrl}'`)
    console.log(`export JOURNEY_USER_ID='${user.id}'`)
    if (sessionId) console.log(`export JOURNEY_SESSION_ID='${sessionId}'`)
    return
  }

  console.log(`[journey-seed] user     ${user.id} (${TEST_EMAIL})`)
  console.log(`[journey-seed] app      ${appUrl}`)
  console.log(`[journey-seed] ticket   valid ${TICKET_TTL_SECONDS}s`)
  if (sessionId)
    console.log(`[journey-seed] session  ${sessionId} (generated via the mock)`)
  console.log('')

  if (inGitHubActions) {
    console.log(
      'Ticket withheld from this log. Re-run with --print-env to export it to $GITHUB_ENV.',
    )
    return
  }

  console.log('Run the authenticated flows with:')
  console.log(
    `  maestro test --headless --screen-size 1440x900 -e TICKET='${ticket}' -e APP_URL='${appUrl}' tests/maestro/flows/ship-fast/`,
  )
  console.log('')
  console.log(`Hosted sign-in URL: ${signInUrl.slice(0, 90)}…`)
}

await main()

// Top-level await requires this file to be a module.
