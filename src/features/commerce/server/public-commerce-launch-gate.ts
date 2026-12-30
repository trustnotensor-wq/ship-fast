/**
 * Public storefront commerce is deliberately unavailable for the invite-only
 * launch. Provider credentials alone must never expose a checkout: an operator
 * has to opt in after the production commerce acceptance checks are complete.
 */
export const PUBLIC_COMMERCE_DISABLED_CODE = 'PUBLIC_COMMERCE_DISABLED'

export const PUBLIC_COMMERCE_DISABLED_MESSAGE =
  'Commerce is not available during the invite-only launch.'

export const arePublicCommerceRoutesEnabled = (): boolean => false

export const createPublicCommerceDisabledResponse = (): Response =>
  Response.json(
    {
      code: PUBLIC_COMMERCE_DISABLED_CODE,
      error: PUBLIC_COMMERCE_DISABLED_MESSAGE,
    },
    {
      headers: { 'cache-control': 'no-store' },
      status: 503,
    },
  )
