import type { ReactNode } from 'react'

type WaitlistGateProps = {
  children: ReactNode
}

/**
 * Gates the prompt input behind Clerk's waitlist mode.
 *
 * Waitlist has been removed — this component now always renders children
 * to ensure the prompt form displays immediately without loading states.
 *
 * Previously gated behind Clerk's waitlist mode, but since waitlist is
 * disabled, this component is now a pass-through.
 */
export function WaitlistGate({ children }: WaitlistGateProps) {
  // Waitlist removed — always render children immediately
  return <>{children}</>
}
