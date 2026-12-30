import { getCookie } from '@tanstack/react-start/server'

import {
  ANONYMOUS_CLIENT_COOKIE,
  OWNER_SECRET_COOKIE,
} from '@/features/session/services/owner-cookies'

/**
 * Server-only. The anonymous identity this document request carries in the
 * browser-written cookie mirrors (see owner-cookies.ts). `sf_owner` is
 * path-scoped, so on `/generate/<sessionId>` it can only be that session's
 * owner secret.
 */
export function readRequestAnonymousIdentity(): {
  ownerSecret: string | undefined
  anonymousClientId: string | undefined
} {
  const read = (name: string): string | undefined => {
    const value = getCookie(name)?.trim()
    return value ? value : undefined
  }
  return {
    ownerSecret: read(OWNER_SECRET_COOKIE),
    anonymousClientId: read(ANONYMOUS_CLIENT_COOKIE),
  }
}
