import { useCallback, useEffect, useState } from 'react'

import { useOptionalAuth } from '@/shared/auth/use-optional-auth'

/**
 * Controller for admin role management.
 *
 * Talks to `/api/admin/roles` rather than to Clerk or Convex directly: changing
 * the role requires `CLERK_SECRET_KEY`, which stays on the server. This hook
 * only carries the caller's Clerk session token so the route can verify who is
 * asking; it performs no authorization of its own, and every guard (no
 * self-revoke, no removing the last admin) is enforced server-side.
 */

export type AdminUser = {
  userId: string
  email: string | undefined
  name: string | undefined
  lastSignInAt: number | null
}

export type RoleActionState = {
  status: 'idle' | 'running' | 'done' | 'error'
  message?: string
}

const idle: RoleActionState = { status: 'idle' }

type RolesResponse = {
  ok: boolean
  message?: string
  changed?: boolean
  warning?: string
  admins?: AdminUser[]
  truncated?: boolean
}

export const useAdminRoles = () => {
  const { getToken } = useOptionalAuth()

  const [admins, setAdmins] = useState<AdminUser[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [grantState, setGrantState] = useState<RoleActionState>(idle)
  const [inviteState, setInviteState] = useState<RoleActionState>(idle)
  const [revoking, setRevoking] = useState<string | null>(null)
  const [grantTarget, setGrantTarget] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')

  const post = useCallback(
    async (body: Record<string, unknown>): Promise<RolesResponse> => {
      const token = await getToken()
      if (!token) return { ok: false, message: 'Not signed in.' }

      const response = await fetch('/api/admin/roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

      if (response.status === 404) {
        return { ok: false, message: 'Not permitted.' }
      }
      try {
        const parsed: RolesResponse = await response.json()
        return parsed
      } catch {
        return { ok: false, message: `Request failed (${response.status}).` }
      }
    },
    [getToken],
  )

  const refresh = useCallback(async () => {
    const result = await post({ action: 'list' })
    if (result.ok && result.admins) {
      setAdmins(result.admins)
      setLoadError(null)
      return
    }
    setLoadError(result.message ?? 'Could not load admins.')
  }, [post])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // `target` is a Clerk user id when it looks like one, and an email otherwise.
  // Guessing wrong is safe: the server resolves ids and emails separately and
  // refuses anything that does not match exactly one account.
  function asTarget(value: string): { userId: string } | { email: string } {
    return value.startsWith('user_') ? { userId: value } : { email: value }
  }

  const grant = useCallback(async () => {
    const value = grantTarget.trim()
    if (!value) return
    setGrantState({ status: 'running' })
    const result = await post({ action: 'grant', ...asTarget(value) })
    setGrantState({
      status: result.ok ? 'done' : 'error',
      message: [result.message, result.warning].filter(Boolean).join(' · '),
    })
    if (result.ok) {
      setGrantTarget('')
      await refresh()
    }
  }, [grantTarget, post, refresh])

  const invite = useCallback(async () => {
    const value = inviteEmail.trim()
    if (!value) return
    setInviteState({ status: 'running' })
    const result = await post({ action: 'invite', email: value })
    setInviteState({
      status: result.ok ? 'done' : 'error',
      message: [result.message, result.warning].filter(Boolean).join(' · '),
    })
    if (result.ok) setInviteEmail('')
  }, [inviteEmail, post])

  const revoke = useCallback(
    async (userId: string) => {
      setRevoking(userId)
      const result = await post({ action: 'revoke', userId })
      setRevoking(null)
      setGrantState({
        status: result.ok ? 'done' : 'error',
        message: [result.message, result.warning].filter(Boolean).join(' · '),
      })
      if (result.ok) await refresh()
    },
    [post, refresh],
  )

  return {
    admins,
    loadError,
    grantTarget,
    setGrantTarget,
    inviteEmail,
    setInviteEmail,
    grantState,
    inviteState,
    revoking,
    grant,
    invite,
    revoke,
    refresh,
  }
}
