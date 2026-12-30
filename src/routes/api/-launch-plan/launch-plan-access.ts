import { createHash, timingSafeEqual } from 'node:crypto'

const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1'])

const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * Tokenless access is limited to a local dev server. `isDev` is a build-time
 * constant (import.meta.env.DEV); the Host header alone is client-controlled
 * and must never open the plan on a deployed (staging) build.
 * Everywhere else the token must match LAUNCH_PLAN_TOKEN (constant-time).
 */
export const isLaunchPlanAccessAllowed = ({
  host,
  providedToken,
  expectedToken,
  isDev,
}: {
  host: string
  providedToken: string
  expectedToken: string | undefined
  isDev: boolean
}): boolean => {
  if (isDev && LOCAL_DEV_HOSTS.has(host) && !providedToken) return true
  if (!expectedToken || !providedToken) return false
  return timingSafeEqual(digest(providedToken), digest(expectedToken))
}
