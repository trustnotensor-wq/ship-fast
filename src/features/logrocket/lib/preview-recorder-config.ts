import type { PreviewRecorder } from '@/features/generation/lib/preview-recorder-runtime'

/** Hosts whose sessions LogRocket records (same rule as `isLogRocketEnabled`). */
const RECORDING_HOSTS = new Set(['ship-fast.ai', 'staging.ship-fast.ai'])

const appId = (): string | undefined => {
  const value = import.meta.env.VITE_LOGROCKET_APP_ID
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined
}

/**
 * The recorder a dashboard preview served for `origin` carries, or null
 * where the dashboard itself is not recorded (local, preview, unknown hosts).
 * Server and browser both derive it from the dashboard's own origin, so the
 * document they build is the same.
 */
export const previewRecorderFor = (origin: string): PreviewRecorder | null => {
  const id = appId()
  if (!id || !import.meta.env.PROD) return null
  let hostname: string
  try {
    hostname = new URL(origin).hostname
  } catch {
    return null
  }
  return RECORDING_HOSTS.has(hostname)
    ? { appId: id, parentOrigin: origin }
    : null
}
