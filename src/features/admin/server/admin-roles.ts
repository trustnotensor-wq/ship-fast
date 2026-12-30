import { createClerkClient } from '@clerk/backend'
import type { User } from '@clerk/backend'

/**
 * Grants and revokes the `admin` system role.
 *
 * The role lives in Clerk `publicMetadata.system_role`, which is what Convex
 * (`isUserAdmin`), the Clerk JWT template, and the client all read. Changing it
 * therefore means writing to Clerk, not to Convex, and it requires
 * `CLERK_SECRET_KEY` — so every function here is server-only and must never be
 * reachable from a browser bundle.
 *
 * This is privilege escalation. The guards below are not conveniences:
 *
 *  - The caller must already be an admin. That check belongs to the callers
 *    (the MCP route and `/api/admin/roles`), both of which verify a
 *    Clerk-signed identity before reaching this module.
 *  - An admin cannot revoke their own role, which is the easy way to lock
 *    yourself out one click at a time.
 *  - The last remaining admin cannot be revoked, which is the easy way to lock
 *    *everyone* out. Recovering from that needs the Clerk dashboard.
 *  - Targets are resolved by Clerk user id, or by an exact, verified primary
 *    email. Fuzzy matching a human-typed address onto an account that is about
 *    to receive admin is not a risk worth taking.
 */

export const ADMIN_ROLE = 'admin'
const SYSTEM_ROLE_KEYS: readonly string[] = ['system_role', 'systemRole']

export type AdminUser = {
  userId: string
  email: string | undefined
  name: string | undefined
  lastSignInAt: number | null
}

export type RoleChangeResult =
  | { ok: true; changed: boolean; user: AdminUser; message: string }
  | { ok: false; code: RoleChangeErrorCode; message: string }

export type RoleChangeErrorCode =
  | 'NOT_CONFIGURED'
  | 'USER_NOT_FOUND'
  | 'AMBIGUOUS_EMAIL'
  | 'EMAIL_NOT_VERIFIED'
  | 'CANNOT_REVOKE_SELF'
  | 'LAST_ADMIN'
  | 'ALREADY_EXISTS'
  | 'INVALID_EMAIL'
  | 'CLERK_ERROR'

export type InviteAdminResult =
  | { ok: true; invitationId: string; email: string; message: string }
  | { ok: false; code: RoleChangeErrorCode; message: string }

function getClerk() {
  const secretKey = process.env.CLERK_SECRET_KEY
  if (!secretKey) return null
  return createClerkClient({ secretKey })
}

function readSystemRole(metadata: { [key: string]: unknown }): unknown {
  for (const key of SYSTEM_ROLE_KEYS) {
    const value = metadata[key]
    if (value !== undefined) return value
  }
  return undefined
}

function primaryEmail(user: User): string | undefined {
  return user.emailAddresses.find(
    (address) => address.id === user.primaryEmailAddressId,
  )?.emailAddress
}

function toAdminUser(user: User): AdminUser {
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ')
  return {
    userId: user.id,
    email: primaryEmail(user),
    name: name.length > 0 ? name : undefined,
    lastSignInAt: user.lastSignInAt,
  }
}

export function isAdminUser(user: User): boolean {
  return readSystemRole(user.publicMetadata) === ADMIN_ROLE
}

/**
 * Every account currently holding the admin role.
 *
 * Clerk cannot filter on `publicMetadata`, so this pages the user list and
 * filters locally. The page cap bounds the work; a deployment with more users
 * than this would need Clerk's organization roles rather than a metadata flag.
 */
const USER_PAGE_SIZE = 500
const MAX_PAGES = 10

export async function listAdmins(): Promise<
  | { ok: true; admins: AdminUser[]; truncated: boolean }
  | { ok: false; code: RoleChangeErrorCode; message: string }
> {
  const clerk = getClerk()
  if (!clerk) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      message: 'CLERK_SECRET_KEY is not configured.',
    }
  }

  try {
    const admins: AdminUser[] = []
    let offset = 0
    let truncated = false

    for (let page = 0; page < MAX_PAGES; page++) {
      const { data } = await clerk.users.getUserList({
        limit: USER_PAGE_SIZE,
        offset,
      })
      for (const user of data) {
        if (isAdminUser(user)) admins.push(toAdminUser(user))
      }
      if (data.length < USER_PAGE_SIZE) break
      offset += USER_PAGE_SIZE
      if (page === MAX_PAGES - 1) truncated = true
    }

    return { ok: true, admins, truncated }
  } catch (error) {
    return {
      ok: false,
      code: 'CLERK_ERROR',
      message: error instanceof Error ? error.message : 'Clerk request failed.',
    }
  }
}

/**
 * Resolves a target to exactly one Clerk user.
 *
 * An email must match exactly one account and be verified on it. Granting admin
 * to an unverified address would let anyone who can claim that address inherit
 * the role.
 */
async function resolveTarget(
  clerk: NonNullable<ReturnType<typeof getClerk>>,
  target: { userId?: string; email?: string },
): Promise<
  | { ok: true; user: User }
  | { ok: false; code: RoleChangeErrorCode; message: string }
> {
  if (target.userId) {
    try {
      return { ok: true, user: await clerk.users.getUser(target.userId) }
    } catch {
      return {
        ok: false,
        code: 'USER_NOT_FOUND',
        message: `No Clerk user with id ${target.userId}.`,
      }
    }
  }

  const email = target.email?.trim().toLowerCase()
  if (!email) {
    return {
      ok: false,
      code: 'USER_NOT_FOUND',
      message: 'Provide a userId or an email.',
    }
  }

  const { data } = await clerk.users.getUserList({ emailAddress: [email] })
  const matches = data.filter((user) =>
    user.emailAddresses.some(
      (address) => address.emailAddress.toLowerCase() === email,
    ),
  )

  if (matches.length === 0) {
    return {
      ok: false,
      code: 'USER_NOT_FOUND',
      message: `No Clerk user with email ${email}.`,
    }
  }
  if (matches.length > 1) {
    return {
      ok: false,
      code: 'AMBIGUOUS_EMAIL',
      message: `${email} matches ${matches.length} accounts. Use a userId.`,
    }
  }

  const [user] = matches
  if (user === undefined) {
    return {
      ok: false,
      code: 'USER_NOT_FOUND',
      message: `No Clerk user with email ${email}.`,
    }
  }
  const address = user.emailAddresses.find(
    (candidate) => candidate.emailAddress.toLowerCase() === email,
  )
  if (address?.verification?.status !== 'verified') {
    return {
      ok: false,
      code: 'EMAIL_NOT_VERIFIED',
      message: `${email} is not verified on that account. Use a userId to override.`,
    }
  }

  return { ok: true, user }
}

async function writeSystemRole(
  clerk: NonNullable<ReturnType<typeof getClerk>>,
  user: User,
  role: string | null,
): Promise<User> {
  // Clerk merges publicMetadata shallowly, and `null` deletes a key. Both
  // spellings are cleared on revoke because either one grants access.
  return clerk.users.updateUserMetadata(user.id, {
    publicMetadata: {
      system_role: role,
      systemRole: null,
    },
  })
}

export async function grantAdmin(target: {
  userId?: string
  email?: string
}): Promise<RoleChangeResult> {
  const clerk = getClerk()
  if (!clerk) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      message: 'CLERK_SECRET_KEY is not configured.',
    }
  }

  const resolved = await resolveTarget(clerk, target)
  if (!resolved.ok) return resolved

  if (isAdminUser(resolved.user)) {
    return {
      ok: true,
      changed: false,
      user: toAdminUser(resolved.user),
      message: 'Already an admin — no change.',
    }
  }

  try {
    const updated = await writeSystemRole(clerk, resolved.user, ADMIN_ROLE)
    return {
      ok: true,
      changed: true,
      user: toAdminUser(updated),
      message: 'Admin role granted.',
    }
  } catch (error) {
    return {
      ok: false,
      code: 'CLERK_ERROR',
      message: error instanceof Error ? error.message : 'Clerk update failed.',
    }
  }
}

export async function revokeAdmin(
  target: { userId?: string; email?: string },
  actorSubject: string,
): Promise<RoleChangeResult> {
  const clerk = getClerk()
  if (!clerk) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      message: 'CLERK_SECRET_KEY is not configured.',
    }
  }

  const resolved = await resolveTarget(clerk, target)
  if (!resolved.ok) return resolved

  if (resolved.user.id === actorSubject) {
    return {
      ok: false,
      code: 'CANNOT_REVOKE_SELF',
      message: 'You cannot revoke your own admin role.',
    }
  }

  if (!isAdminUser(resolved.user)) {
    return {
      ok: true,
      changed: false,
      user: toAdminUser(resolved.user),
      message: 'Not an admin — no change.',
    }
  }

  const current = await listAdmins()
  if (current.ok && current.admins.length <= 1) {
    return {
      ok: false,
      code: 'LAST_ADMIN',
      message: 'Refusing to remove the last admin. Grant another admin first.',
    }
  }

  try {
    const updated = await writeSystemRole(clerk, resolved.user, null)
    return {
      ok: true,
      changed: true,
      user: toAdminUser(updated),
      message: 'Admin role revoked.',
    }
  } catch (error) {
    return {
      ok: false,
      code: 'CLERK_ERROR',
      message: error instanceof Error ? error.message : 'Clerk update failed.',
    }
  }
}

// A deliberately conservative shape check. Clerk validates the address itself;
// this only rejects obvious junk before spending a network call on it.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Invites a new person to join *as* an admin.
 *
 * This is the "create an admin account" path, and it is an invitation rather
 * than a directly created user on purpose: Clerk sends the address a link and
 * the recipient sets their own credentials, so no password is ever chosen,
 * transmitted, or stored by us. The role rides along in the invitation's
 * `publicMetadata` and is applied to the account when the invite is accepted,
 * which also means an unaccepted invite grants nothing.
 *
 * An address that already has an account is refused rather than silently
 * promoted — promoting an existing person is `grantAdmin`, and conflating the
 * two would let a typo hand admin to an unrelated existing account.
 */
export async function inviteAdmin(
  email: string,
  options: { redirectUrl?: string } = {},
): Promise<InviteAdminResult> {
  const clerk = getClerk()
  if (!clerk) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      message: 'CLERK_SECRET_KEY is not configured.',
    }
  }

  const normalized = email.trim().toLowerCase()
  if (!EMAIL_PATTERN.test(normalized)) {
    return {
      ok: false,
      code: 'INVALID_EMAIL',
      message: `Not a valid email address: ${email}`,
    }
  }

  try {
    const { data: existing } = await clerk.users.getUserList({
      emailAddress: [normalized],
    })
    if (existing.length > 0) {
      return {
        ok: false,
        code: 'ALREADY_EXISTS',
        message: `${normalized} already has an account. Use grant to promote it.`,
      }
    }

    const invitation = await clerk.invitations.createInvitation({
      emailAddress: normalized,
      publicMetadata: { system_role: ADMIN_ROLE },
      ...(options.redirectUrl === undefined
        ? {}
        : { redirectUrl: options.redirectUrl }),
    })

    return {
      ok: true,
      invitationId: invitation.id,
      email: normalized,
      message: 'Invitation sent. The role applies when it is accepted.',
    }
  } catch (error) {
    return {
      ok: false,
      code: 'CLERK_ERROR',
      message:
        error instanceof Error ? error.message : 'Clerk invitation failed.',
    }
  }
}
