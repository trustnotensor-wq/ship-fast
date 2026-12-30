/**
 * ensure-admin.ts — create or promote a Clerk user to admin in staging.
 *
 * Admin role is granted via Clerk `publicMetadata.system_role = "admin"`.
 * There is no Convex admin column — the frontend and Convex both read this
 * metadata from the Clerk JWT. See:
 *   - src/shared/auth/use-optional-auth.ts (isCurrentUserAdmin)
 *   - convex/lib/session/session_access_helpers.ts (isUserAdmin)
 *
 * The script is idempotent: it finds an existing user by email, creates one
 * if none exists, then sets the admin metadata. A random password is generated
 * and set on every run (so existing OTP-only users get a password too).
 * Running it twice on the same user regenerates the password but is otherwise
 * a no-op for the admin role.
 *
 * Usage:
 *   infisical run --env=staging -- bun scripts/ensure-admin.ts user@example.com
 *   infisical run --env=staging -- bun scripts/ensure-admin.ts           # defaults to hello@ship-fast.ai
 *
 * Requires CLERK_SECRET_KEY in the environment (provided by Infisical).
 */

const CLERK_API = 'https://api.clerk.com/v1'
const DEFAULT_EMAIL = 'hello@ship-fast.ai'

type ClerkUser = {
  id: string
  email_addresses?: Array<{ email_address?: string }>
  public_metadata?: Record<string, unknown>
  password_enabled?: boolean
}

type ClerkUsersResponse = Array<ClerkUser> | { data?: Array<ClerkUser> }

function readSecretKey(): string {
  const key = process.env.CLERK_SECRET_KEY?.trim()
  if (!key) {
    throw new Error(
      'CLERK_SECRET_KEY is not set. Run through `infisical run --env=staging --` or export it manually.',
    )
  }
  return key
}

/** Generate a strong random password (16 chars, mixed case + digits + symbols). */
function generatePassword(): string {
  const lowercase = 'abcdefghijkmnopqrstuvwxyz'
  const uppercase = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const symbols = '!@#$%^&*'
  const all = lowercase + uppercase + digits + symbols
  const random = new Uint32Array(16)
  crypto.getRandomValues(random)
  const chars = [
    lowercase[random[0] % lowercase.length],
    uppercase[random[1] % uppercase.length],
    digits[random[2] % digits.length],
    symbols[random[3] % symbols.length],
    ...Array.from({ length: 12 }, (_, i) => all[random[i + 4] % all.length]),
  ]
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = random[i] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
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

async function findUser(
  secretKey: string,
  email: string,
): Promise<ClerkUser | null> {
  const result = await clerk<ClerkUsersResponse>(
    secretKey,
    `/users?email_address=${encodeURIComponent(email)}&limit=1`,
  )
  const rows = Array.isArray(result) ? result : (result.data ?? [])
  return rows[0] ?? null
}

async function createUser(
  secretKey: string,
  email: string,
  password: string,
): Promise<ClerkUser> {
  const localPart = email.split('@')[0] ?? 'Admin'
  return clerk<ClerkUser>(secretKey, '/users', {
    method: 'POST',
    body: JSON.stringify({
      email_address: [email],
      first_name: localPart.charAt(0).toUpperCase() + localPart.slice(1),
      last_name: 'Admin',
      password,
    }),
  })
}

async function setPassword(
  secretKey: string,
  userId: string,
  password: string,
): Promise<ClerkUser> {
  return clerk<ClerkUser>(secretKey, `/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ password }),
  })
}

async function setAdminMetadata(
  secretKey: string,
  userId: string,
): Promise<ClerkUser> {
  return clerk<ClerkUser>(secretKey, `/users/${userId}/metadata`, {
    method: 'PATCH',
    body: JSON.stringify({
      public_metadata: {
        system_role: 'admin',
      },
    }),
  })
}

async function main(): Promise<void> {
  const email = process.argv[2] ?? DEFAULT_EMAIL
  const secretKey = readSecretKey()
  const password = generatePassword()

  let user = await findUser(secretKey, email)
  if (user) {
    console.log(`Found existing user: ${user.id} (${email})`)
    await setPassword(secretKey, user.id, password)
    console.log(`Password updated.`)
  } else {
    console.log(`No user found for ${email}. Creating...`)
    user = await createUser(secretKey, email, password)
    console.log(`Created user: ${user.id} (${email})`)
  }

  const alreadyAdmin =
    user.public_metadata?.system_role === 'admin' ||
    user.public_metadata?.systemRole === 'admin'
  if (alreadyAdmin) {
    console.log(`Already admin — skipping metadata update.`)
  } else {
    await setAdminMetadata(secretKey, user.id)
    console.log(`Admin role set for ${user.id} (${email})`)
  }

  console.log(`\nCredentials for ${email}:`)
  console.log(`  Password: ${password}`)
}

await main()
export {}
