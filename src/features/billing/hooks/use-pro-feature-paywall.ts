import {
  useCallback,
  useState,
  type Dispatch,
  type MouseEventHandler,
  type SetStateAction,
} from 'react'

export type ProFeatureEntitlement = {
  allowed: boolean
  code: string
}

type UseProFeaturePaywallOptions = {
  /** Server-side entitlement query (may be undefined while loading). */
  entitlement: ProFeatureEntitlement | null | undefined
  /** Client-side Pro status — when false + signed in, paywall is immediate. */
  hasPro: boolean
  /** Client-side auth status — needed to distinguish auth_required from payment_required. */
  isSignedIn: boolean
  /** Admin bypass — admins never see the paywall. */
  isAdmin: boolean
}

type UseProFeaturePaywall = (options: UseProFeaturePaywallOptions) => {
  interceptProFeatureClick: MouseEventHandler<HTMLElement>
  isPaywallOpen: boolean
  setIsPaywallOpen: Dispatch<SetStateAction<boolean>>
}

export const useProFeaturePaywall: UseProFeaturePaywall = ({
  entitlement,
  hasPro,
  isSignedIn,
  isAdmin,
}) => {
  const [isPaywallOpen, setIsPaywallOpen] = useState(false)

  // Short-circuit: authenticated, not admin, no Pro → payment_required
  // immediately, without waiting for the server entitlement query.
  const effectiveEntitlement: ProFeatureEntitlement | null | undefined =
    isSignedIn && !isAdmin && !hasPro
      ? { allowed: false, code: 'payment_required' }
      : entitlement

  const interceptProFeatureClick = useCallback<MouseEventHandler<HTMLElement>>(
    (event) => {
      if (
        effectiveEntitlement?.allowed !== false ||
        effectiveEntitlement.code !== 'payment_required'
      ) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      setIsPaywallOpen(true)
    },
    [effectiveEntitlement],
  )

  return {
    interceptProFeatureClick,
    isPaywallOpen,
    setIsPaywallOpen,
  }
}
