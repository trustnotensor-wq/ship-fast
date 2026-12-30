import type { ReactNode } from 'react'

/**
 */

export type ContextPanelHandle = {
  commit: () => Promise<void>
  discard: () => void
}

export function ContextPanel(_props: Record<string, unknown>): ReactNode {
  return null
}
