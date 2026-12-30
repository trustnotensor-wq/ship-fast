/**
 * Whop checkout for Ship Fast Pro. The signed-in user's id travels as
 * `metadata.shipfastUserId`; Whop copies checkout metadata onto the payment and
 * membership, and the webhook grants Pro from it (whop-api-facts.md §4, §5).
 */

export const WHOP_DEFAULT_API_BASE_URL = 'https://api.whop.com/api/v1'

/** Reads WHOP_API_KEY, WHOP_PRO_PLAN_ID, WHOP_API_BASE_URL. */
export type WhopCheckoutEnv = Readonly<Record<string, string | undefined>>

export type WhopCheckoutInput = {
  planId: string
  userId: string
  redirectUrl: string
  affiliateCode: string | null
}

export type WhopCheckoutBody = {
  variant_id: string
  metadata: { shipfastUserId: string }
  redirect_url: string
  affiliate_code?: string
}

/**
 * The current API (2026-10-29-8) names the plan `variant_id`; the older docs
 * page still says `plan_id`, and whether that alias still works is NOT
 * VERIFIED, so only `variant_id` is sent.
 */
export function buildWhopCheckoutBody(
  input: WhopCheckoutInput,
): WhopCheckoutBody {
  return {
    variant_id: input.planId,
    metadata: { shipfastUserId: input.userId },
    redirect_url: input.redirectUrl,
    ...(input.affiliateCode ? { affiliate_code: input.affiliateCode } : {}),
  }
}

/** Where Whop sends the buyer after checkout: back to this app's pricing page. */
export function whopRedirectUrl(request: Request): string {
  // Behind the edge proxy `request.url` can be the internal origin; prefer
  // the forwarded public host when it is a plain hostname.
  const requestUrl = new URL(request.url)
  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase()
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
  const origin =
    forwardedHost && /^[a-z0-9.-]+(:\d+)?$/.test(forwardedHost)
      ? `${forwardedProto === 'http' ? 'http' : 'https'}://${forwardedHost}`
      : requestUrl.origin
  return `${origin}/pricing?checkout=whop`
}

export type WhopCheckoutResult =
  | {
      ok: true
      purchaseUrl: string
      checkoutId: string | null
      /** Whop rejected the affiliate code; the checkout carries no creator. */
      affiliateCodeDropped: boolean
    }
  | { ok: false; status: number; error: string }

const WHOP_CHECKOUT_TIMEOUT_MS = 8_000

function isRetryableWithoutAffiliate(status: number): boolean {
  return (
    status >= 400 &&
    status < 500 &&
    status !== 401 &&
    status !== 403 &&
    status !== 429
  )
}

/**
 * Make the creator an affiliate of the store before the checkout carries
 * their code. Whop credits `affiliate_code` only to an existing affiliate: a
 * Whop user who never joined was silently not credited (staging sandbox,
 * 2026-11-05). Owner decision 2026-11-05: any Whop username that brings a
 * buyer is enrolled automatically. `POST /affiliates` returns the existing
 * affiliate when there is one, and 404 for an unknown username (the
 * checkout then drops the code as before). Best-effort: never blocks the
 * checkout.
 */
async function enrolWhopAffiliate(
  env: WhopCheckoutEnv,
  apiKey: string,
  baseUrl: string,
  username: string,
  fetchImpl: typeof fetch,
): Promise<void> {
  const companyId = env.WHOP_COMPANY_ID?.trim()
  if (!companyId) return
  try {
    await fetchImpl(`${baseUrl}/affiliates`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        company_id: companyId,
        user_identifier: username,
      }),
      signal: AbortSignal.timeout(4_000),
    })
  } catch {
    // The checkout still sends the code; a missed enrolment only loses credit.
  }
}

export async function createWhopCheckoutConfiguration(
  env: WhopCheckoutEnv,
  input: WhopCheckoutInput,
  fetchImpl: typeof fetch = fetch,
): Promise<WhopCheckoutResult> {
  const apiKey = env.WHOP_API_KEY?.trim()
  if (!apiKey) {
    return { ok: false, status: 503, error: 'Whop checkout is not configured.' }
  }
  const baseUrl = (
    env.WHOP_API_BASE_URL?.trim() || WHOP_DEFAULT_API_BASE_URL
  ).replace(/\/+$/, '')

  const post = async (
    body: WhopCheckoutBody,
  ): Promise<{ response: Response; data: unknown } | null> => {
    let response: Response
    try {
      response = await fetchImpl(`${baseUrl}/checkout_configurations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        // A hung Whop call must not leave the buyer on "Opening Pro
        // checkout..." indefinitely.
        signal: AbortSignal.timeout(WHOP_CHECKOUT_TIMEOUT_MS),
      })
    } catch {
      return null
    }
    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    return { response, data }
  }

  if (input.affiliateCode)
    await enrolWhopAffiliate(
      env,
      apiKey,
      baseUrl,
      input.affiliateCode,
      fetchImpl,
    )

  const body = buildWhopCheckoutBody(input)
  let attempt = await post(body)
  let affiliateCodeDropped = false
  // An unknown or stale `?a=` code must never block the buyer: when Whop
  // rejects the request with a client error and an affiliate code was sent,
  // retry once without it. 401/403 (bad API key) and 429 are not about the
  // code, so they are not retried.
  if (
    attempt !== null &&
    body.affiliate_code !== undefined &&
    isRetryableWithoutAffiliate(attempt.response.status)
  ) {
    attempt = await post(
      buildWhopCheckoutBody({ ...input, affiliateCode: null }),
    )
    affiliateCodeDropped = true
  }
  if (attempt === null) {
    return { ok: false, status: 502, error: 'Whop checkout failed.' }
  }
  const { response, data } = attempt
  if (!response.ok) {
    // Whop 401/403 means our API key is wrong, not that the user is signed
    // out; never surface it as our own 401 (the client would ask for sign-in).
    return { ok: false, status: 502, error: 'Whop checkout failed.' }
  }

  const record =
    data !== null && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null
  const purchaseUrl =
    typeof record?.purchase_url === 'string' ? record.purchase_url : ''
  if (!/^https:\/\//.test(purchaseUrl)) {
    return { ok: false, status: 502, error: 'Whop checkout failed.' }
  }
  return {
    ok: true,
    purchaseUrl,
    checkoutId: typeof record?.id === 'string' ? record.id : null,
    affiliateCodeDropped,
  }
}
