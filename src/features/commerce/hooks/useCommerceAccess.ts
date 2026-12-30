import { useMutation, useQuery } from 'convex/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import type { GeneratedCommerceProduct } from '../services/generated-commerce-products'
import {
  requestLocalCommerceProvision,
  shouldUseLocalCommerceProvisioning,
} from '../services/local-commerce-provisioning'
import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { captureLogRocketException } from '@/features/logrocket/client/logrocket-init'

const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message : fallback

const isPaymentRequiredError = (error: unknown): boolean =>
  /PAYMENT_REQUIRED|payment required|402/.test(errorMessage(error, ''))

const openPaywall = (featureLabel: string) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('ship-fast:open-paywall', {
        detail: { featureLabel },
      }),
    )
  }
}

const pendingInstanceStatuses = new Set(['provisioning', 'resuming'])
const pendingStoreStatuses = new Set([
  'not_enabled',
  'provisioning',
  'syncing_products',
])

const hasPendingLocalProvision = (access: {
  authState: string
  enabled?: boolean
  instanceStatus?: string | null
  storeStatus?: string | null
}): boolean =>
  access.authState === 'paid' &&
  access.enabled === true &&
  (pendingInstanceStatuses.has(access.instanceStatus ?? '') ||
    pendingStoreStatuses.has(access.storeStatus ?? ''))

// Backs the paid-entitlement CommercePanel: a thin wrapper over the
// customer-isolated commerce Convex API (see convex/commerceInstances.ts).
// Replaces the old credential-based useCommerceController for the new UI —
// that hook still exists for the legacy shared-Medusa provision route, which
// is retired separately (see the plan's decommission sequence).
export const useCommerceAccess = (
  sessionId: string,
  visualProducts: Array<GeneratedCommerceProduct> = [],
  skip = false,
) => {
  const { getToken, isSignedIn } = useOptionalAuth()
  const access = useQuery(
    api.commerceInstances.getCommerceAccess,
    skip ? 'skip' : { sessionId: sessionId as Id<'sessions'> },
  )
  const enableCommerceMutation = useMutation(
    api.commerceInstances.enableCommerce,
  )
  const recordLocalProvisionResultMutation = useMutation(
    api.commerceInstances.recordLocalProvisionResult,
  )
  const requestAdminSsoMutation = useMutation(
    api.commerceInstances.requestAdminSso,
  )

  const [isEnabling, setIsEnabling] = useState(false)
  const [enableError, setEnableError] = useState<string>()
  const [isOpeningAdmin, setIsOpeningAdmin] = useState(false)
  const [adminError, setAdminError] = useState<string>()
  const localProvisionInFlightRef = useRef(false)
  const autoAttemptedSessionRef = useRef<string | undefined>(undefined)

  const provisionLocally = useCallback(async () => {
    if (
      !shouldUseLocalCommerceProvisioning(import.meta.env.DEV) ||
      localProvisionInFlightRef.current
    ) {
      return undefined
    }

    localProvisionInFlightRef.current = true
    try {
      const anonymousOwnerSecret =
        typeof window === 'undefined'
          ? undefined
          : readAnonymousOwnerSecret(window.localStorage, sessionId)
      const authToken = isSignedIn
        ? await getToken({ template: 'convex' })
        : null
      const handoff = await requestLocalCommerceProvision({
        anonymousOwnerSecret,
        authToken,
        fetch,
        products: visualProducts,
        sessionId,
      })
      await recordLocalProvisionResultMutation({
        sessionId: sessionId as Id<'sessions'>,
        result: { kind: 'ready', ...handoff },
      })
      return handoff
    } catch (error) {
      const message = errorMessage(error, 'Enabling commerce failed.')
      try {
        await recordLocalProvisionResultMutation({
          sessionId: sessionId as Id<'sessions'>,
          result: { errorMessage: message, kind: 'failed' },
        })
      } catch {
        // Preserve the actionable provisioning error if persistence also fails.
      }
      captureLogRocketException(
        error instanceof Error ? error : new Error('commerce_provision_failed'),
        { tags: { surface: 'useCommerceAccess', stage: 'provision_locally' } },
      )
      throw new Error(message)
    } finally {
      localProvisionInFlightRef.current = false
    }
  }, [
    getToken,
    isSignedIn,
    recordLocalProvisionResultMutation,
    sessionId,
    visualProducts,
  ])

  const enableCommerce = async () => {
    setEnableError(undefined)
    setIsEnabling(true)
    try {
      const result = await enableCommerceMutation({
        sessionId: sessionId as Id<'sessions'>,
      })
      await provisionLocally()
      return result
    } catch (error) {
      if (isPaymentRequiredError(error)) {
        openPaywall('E-commerce')
        return undefined
      }
      setEnableError(errorMessage(error, 'Enabling commerce failed.'))
      captureLogRocketException(
        error instanceof Error ? error : new Error('commerce_enable_failed'),
        { tags: { surface: 'useCommerceAccess', stage: 'enable_commerce' } },
      )
      return undefined
    } finally {
      setIsEnabling(false)
    }
  }

  useEffect(() => {
    if (
      access === undefined ||
      !shouldUseLocalCommerceProvisioning(import.meta.env.DEV) ||
      !hasPendingLocalProvision(access) ||
      autoAttemptedSessionRef.current === sessionId
    ) {
      return
    }

    autoAttemptedSessionRef.current = sessionId
    void provisionLocally().catch((error: unknown) => {
      setEnableError(errorMessage(error, 'Enabling commerce failed.'))
      captureLogRocketException(
        error instanceof Error
          ? error
          : new Error('commerce_auto_provision_failed'),
        { tags: { surface: 'useCommerceAccess', stage: 'auto_provision' } },
      )
    })
  }, [access, provisionLocally, sessionId])

  const openAdmin = async () => {
    setAdminError(undefined)
    setIsOpeningAdmin(true)
    try {
      const result = await requestAdminSsoMutation({
        sessionId: sessionId as Id<'sessions'>,
      })
      if (typeof window !== 'undefined') {
        window.open(result.url, '_blank', 'noopener,noreferrer')
      }
      return result
    } catch (error) {
      setAdminError(errorMessage(error, 'Could not open the admin.'))
      return undefined
    } finally {
      setIsOpeningAdmin(false)
    }
  }

  return {
    access,
    adminError,
    enableCommerce,
    enableError,
    isEnabling,
    isOpeningAdmin,
    openAdmin,
  }
}
