import type { GeneratedCommerceProduct } from '@/features/commerce/services/generated-commerce-products'

type FetchLike = typeof fetch

export type LocalCommerceProvisionInput = {
  anonymousOwnerSecret: string | undefined
  authToken: string | null
  fetch: FetchLike
  products: Array<GeneratedCommerceProduct>
  sessionId: string
}

export type LocalCommerceProvisionResult = {
  adminUrl: string
  backendUrl: string
  storefrontUrl: string
  productCount: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const stringValue = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : undefined
}

const requestInit = (input: LocalCommerceProvisionInput): RequestInit => ({
  body: JSON.stringify({
    anonymousOwnerSecret: input.anonymousOwnerSecret,
    products: input.products,
  }),
  headers: {
    ...(input.authToken === null
      ? {}
      : { Authorization: `Bearer ${input.authToken}` }),
    'Content-Type': 'application/json',
    ...(input.anonymousOwnerSecret === undefined
      ? {}
      : { 'x-ship-fast-owner-secret': input.anonymousOwnerSecret }),
  },
  method: 'POST',
})

const provisionError = (payload: unknown): Error => {
  if (!isRecord(payload)) return new Error('Commerce provisioning failed.')
  const message = stringValue(payload.error) ?? 'Commerce provisioning failed.'
  const code = stringValue(payload.code)
  return new Error(code === undefined ? message : `${message} (${code})`)
}

const provisionResult = (payload: unknown): LocalCommerceProvisionResult => {
  if (!isRecord(payload) || !isRecord(payload.handoff)) {
    throw new Error('Commerce provisioning returned an invalid handoff.')
  }
  if (payload.liveStoreApiReady !== true) {
    throw new Error(
      stringValue(payload.warning) ?? 'Medusa Store API is unavailable.',
    )
  }

  const adminUrl = stringValue(payload.handoff.adminUrl)
  const backendUrl = stringValue(payload.handoff.backendUrl)
  const storefrontUrl = stringValue(payload.handoff.storefrontUrl)
  const productCount = payload.syncedProducts
  if (
    adminUrl === undefined ||
    backendUrl === undefined ||
    storefrontUrl === undefined ||
    typeof productCount !== 'number' ||
    !Number.isInteger(productCount) ||
    productCount < 0
  ) {
    throw new Error('Commerce provisioning returned an invalid handoff.')
  }

  return { adminUrl, backendUrl, productCount, storefrontUrl }
}

export const shouldUseLocalCommerceProvisioning = (
  isDevelopment: boolean,
): boolean => isDevelopment

export const requestLocalCommerceProvision = async (
  input: LocalCommerceProvisionInput,
): Promise<LocalCommerceProvisionResult> => {
  const response = await input.fetch(
    `/api/sessions/${encodeURIComponent(input.sessionId)}/provision/medusa`,
    requestInit(input),
  )
  const payload: unknown = await response.json()
  if (!response.ok) throw provisionError(payload)
  return provisionResult(payload)
}
