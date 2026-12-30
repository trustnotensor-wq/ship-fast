export type StockPhotoCandidate = {
  provider: 'pexels' | 'unsplash'
  providerAssetId: string
  url: string
  alt: string
  width: number
  height: number
  query: string
  photographer: string
  photographerUrl: string
  providerUrl: string
  downloadLocation?: string
}

type StockPhotoRetrievalInput = {
  query: string
  orientation?: 'landscape' | 'portrait' | 'square'
  signal?: AbortSignal
  fetch?: typeof fetch
  keys?: { pexels?: string; unsplash?: string }
  /** Candidates per provider (default 4 with both providers, else 8). */
  perProvider?: number
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : ''
const dimension = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const httpsUrl = (value: unknown, domain: string): string => {
  try {
    const url = new URL(text(value))
    return url.protocol === 'https:' &&
      (url.hostname === domain || url.hostname.endsWith(`.${domain}`))
      ? url.href
      : ''
  } catch {
    return ''
  }
}

const candidateFromResult = (
  value: unknown,
  provider: StockPhotoCandidate['provider'],
  query: string,
): StockPhotoCandidate | null => {
  const photo = record(value)
  const urls = record(provider === 'pexels' ? photo.src : photo.urls)
  const user = record(photo.user)
  const links = record(photo.links)
  const userLinks = record(user.links)
  const domain = provider === 'pexels' ? 'pexels.com' : 'unsplash.com'
  const id = typeof photo.id === 'number' ? String(photo.id) : text(photo.id)
  const url = httpsUrl(
    provider === 'pexels'
      ? urls.large2x || urls.large || urls.original
      : urls.regular || urls.full || urls.small,
    `images.${domain}`,
  )
  const photographer = text(
    provider === 'pexels' ? photo.photographer : user.name,
  )
  const photographerUrl = httpsUrl(
    provider === 'pexels' ? photo.photographer_url : userLinks.html,
    domain,
  )
  const providerUrl = httpsUrl(
    provider === 'pexels' ? photo.url : links.html,
    domain,
  )
  const downloadLocation =
    provider === 'unsplash'
      ? httpsUrl(links.download_location, 'api.unsplash.com')
      : undefined
  // Do not promote a candidate whose source attribution cannot be retained.
  if (
    !id ||
    !url ||
    !photographer ||
    !photographerUrl ||
    !providerUrl ||
    (provider === 'unsplash' && !downloadLocation)
  )
    return null
  return {
    provider,
    providerAssetId: id,
    url,
    alt:
      text(
        provider === 'pexels'
          ? photo.alt
          : photo.alt_description || photo.description,
      ) || query,
    width: dimension(photo.width),
    height: dimension(photo.height),
    query,
    photographer,
    photographerUrl,
    providerUrl,
    ...(downloadLocation ? { downloadLocation } : {}),
  }
}

/**
 * Bounded metadata retrieval only. Returned candidates still require placement
 * relevance and image decoding checks before selection. Unsplash download
 * tracking belongs to committed selection, never search or candidate listing.
 */
export const retrieveStockPhotoCandidates = async ({
  query,
  orientation = 'landscape',
  signal,
  fetch: runtimeFetch = fetch,
  keys = {
    pexels: process.env.PEXELS_API_KEY,
    unsplash: process.env.UNSPLASH_ACCESS_KEY,
  },
  perProvider: requestedPerProvider,
}: StockPhotoRetrievalInput): Promise<StockPhotoCandidate[]> => {
  const trimmedQuery = query.trim().slice(0, 160)
  if (!trimmedQuery || signal?.aborted) return []
  const enabled = (['pexels', 'unsplash'] as const).filter((provider) =>
    keys[provider]?.trim(),
  )
  const perProvider = requestedPerProvider ?? (enabled.length === 2 ? 4 : 8)
  const groups = await Promise.all(
    enabled.map(async (provider) => {
      const url = new URL(
        provider === 'pexels'
          ? 'https://api.pexels.com/v1/search'
          : 'https://api.unsplash.com/search/photos',
      )
      url.searchParams.set('query', trimmedQuery)
      url.searchParams.set('per_page', String(perProvider))
      url.searchParams.set(
        'orientation',
        provider === 'unsplash' && orientation === 'square'
          ? 'squarish'
          : orientation,
      )
      const timeout = AbortSignal.timeout(2_000)
      try {
        const response = await runtimeFetch(url, {
          headers: {
            Authorization: `${provider === 'unsplash' ? 'Client-ID ' : ''}${keys[provider]?.trim()}`,
          },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        })
        if (!response.ok) return []
        const data = record(await response.json())
        const items = provider === 'pexels' ? data.photos : data.results
        if (!Array.isArray(items)) return []
        return items.slice(0, perProvider).flatMap((item) => {
          const candidate = candidateFromResult(item, provider, trimmedQuery)
          return candidate ? [candidate] : []
        })
      } catch {
        return []
      }
    }),
  )
  // Stable interleaving gives both configured providers room in the prompt.
  return Array.from({ length: perProvider }, (_, index) =>
    groups.flatMap((group) => (group[index] ? [group[index]] : [])),
  ).flat()
}
