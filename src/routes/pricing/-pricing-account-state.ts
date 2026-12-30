import { observable, observe } from '@legendapp/state'

export type BillingOverview = {
  subscription?: { active?: boolean } | null
}

const billingOverviewStorageKey = 'ship-fast:pricing:billing-overview'

type PersistedBillingOverview = {
  userId: string | null
  overview: BillingOverview
}

const readPersistedBillingOverview = (
  userId?: string | null,
): BillingOverview | undefined => {
  if (typeof window === 'undefined') return undefined

  try {
    const value: unknown = JSON.parse(
      window.localStorage.getItem(billingOverviewStorageKey) ?? 'null',
    )
    if (typeof value !== 'object' || value === null) return undefined
    if (!('overview' in value) || !('userId' in value)) {
      // Legacy format (pre-user-scoping) — discard so it can't leak across
      // accounts.
      window.localStorage.removeItem(billingOverviewStorageKey)
      return undefined
    }

    const persisted = value as PersistedBillingOverview
    // Only use the cached overview if it belongs to the current user.
    // Without this, a previous user's subscription state leaks into the
    // next user's pricing page, showing "Current plan" to a free user.
    if (persisted.userId !== (userId ?? null)) return undefined

    const subscription = persisted.overview.subscription
    if (subscription === null) return { subscription: null }
    if (
      typeof subscription !== 'object' ||
      !('active' in subscription) ||
      typeof subscription.active !== 'boolean'
    ) {
      return undefined
    }

    return { subscription: { active: subscription.active } }
  } catch {
    return undefined
  }
}

export const pricingAccountState$ = observable<{
  billingOverview?: BillingOverview
}>({
  billingOverview: readPersistedBillingOverview(),
})

/** Read the persisted billing overview for a specific user, discarding any
 *  cached data that belongs to a different user. Used by the pricing page
 *  to initialize the React Query cache with user-scoped data. */
export const readUserScopedBillingOverview = (
  userId: string | null,
): BillingOverview | undefined => readPersistedBillingOverview(userId)

/** Persist the billing overview tagged with the user it belongs to. */
export const persistBillingOverviewForUser = (
  userId: string | null,
  overview: BillingOverview,
): void => {
  if (typeof window === 'undefined') return
  try {
    const persisted: PersistedBillingOverview = { userId, overview }
    window.localStorage.setItem(
      billingOverviewStorageKey,
      JSON.stringify(persisted),
    )
  } catch {
    // Private browsing and storage quotas must not block pricing.
  }
}

if (typeof window !== 'undefined') {
  observe(() => {
    const billingOverview = pricingAccountState$.billingOverview.get()
    if (!billingOverview) return

    try {
      // Read the current userId from the persisted entry so we keep the
      // association. The pricing page calls persistBillingOverviewForUser
      // to set it with the correct userId; this observer handles the
      // legacy path where the observable is set directly.
      const existing = window.localStorage.getItem(billingOverviewStorageKey)
      let existingUserId: string | null = null
      if (existing) {
        try {
          const parsed = JSON.parse(existing) as PersistedBillingOverview
          if (parsed && typeof parsed.userId === 'string') {
            existingUserId = parsed.userId
          }
        } catch {
          // ignore
        }
      }
      persistBillingOverviewForUser(existingUserId, billingOverview)
    } catch {
      // Private browsing and storage quotas must not block pricing.
    }
  })
}
