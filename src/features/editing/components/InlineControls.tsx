import type { ReactNode } from 'react'

/**
 * Stub — module inline controls are not available without the
 */

export type InlineControlsHandle = {
  commit: () => Promise<void>
  discard: () => void
}

export function InlineControls(_props: Record<string, unknown>): ReactNode {
  return null
}
