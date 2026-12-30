/** Retrieved metadata is owned by the server; model output may select IDs only. */
import { hasControlOrWhitespace } from '@/shared/control-chars'
export type StoryMediaAsset = {
  assetId: string
  kind: 'image' | 'video'
  url: string
  posterUrl?: string
  alt: string
  provider: 'pexels' | 'unsplash'
  providerAssetId: string
  providerUrl: string
  creator?: string
  creatorUrl?: string
  downloadLocation?: string
  width?: number
  height?: number
}

export type StoryMediaSelection = {
  chapterIndex: number
  asset: StoryMediaAsset
  alt: string
  narrative: string
  fit: 'cover' | 'contain'
}

export type StoryMediaScene = {
  kind: 'media'
  opening: { title: string; premise: string }
  selections: StoryMediaSelection[]
}

type RetrievedStoryPhoto = {
  provider: 'pexels' | 'unsplash'
  providerAssetId: string
  url: string
  alt: string
  providerUrl: string
  photographer?: string
  photographerUrl?: string
  downloadLocation?: string
  width?: number
  height?: number
}

type RetrievedStoryVideo = {
  provider?: 'pexels'
  providerAssetId?: string
  url: string
  posterUrl?: string
  alt: string
  providerUrl?: string
  videographer?: string
  videographerUrl?: string
  width?: number
  height?: number
}

export const STORY_MEDIA_SCENE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'opening', 'selections'],
  properties: {
    kind: { type: 'string', const: 'media' },
    opening: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'premise'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 160, pattern: '\\S' },
        premise: {
          type: 'string',
          minLength: 1,
          maxLength: 1200,
          pattern: '\\S',
        },
      },
    },
    selections: {
      type: 'array',
      minItems: 2,
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['chapterIndex', 'assetId', 'alt', 'narrative', 'fit'],
        properties: {
          chapterIndex: { type: 'integer', minimum: 0, maximum: 11 },
          assetId: { type: 'string', minLength: 1, maxLength: 200 },
          alt: { type: 'string', minLength: 1, maxLength: 500, pattern: '\\S' },
          narrative: {
            type: 'string',
            minLength: 1,
            maxLength: 1200,
            pattern: '\\S',
          },
          fit: { type: 'string', enum: ['cover', 'contain'] },
        },
      },
    },
  },
} as const

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Story media: expected an object')
  return value as Record<string, unknown>
}

const isProviderUrl = (
  value: string | undefined,
  hosts: readonly string[],
): boolean => {
  if (!value || hasControlOrWhitespace(value) || /[<>"'`\\]/.test(value))
    return false
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      hosts.includes(url.hostname)
    )
  } catch {
    return false
  }
}

const validateStoryMediaAsset = (asset: StoryMediaAsset): void => {
  if (
    !asset.providerAssetId ||
    asset.assetId.length > 200 ||
    asset.assetId !== `${asset.provider}:${asset.kind}:${asset.providerAssetId}`
  )
    throw new Error('Story media: invalid inventory identity')
  const providerHosts =
    asset.provider === 'pexels'
      ? ['www.pexels.com', 'pexels.com']
      : ['unsplash.com', 'www.unsplash.com']
  const mediaHosts =
    asset.kind === 'video'
      ? ['videos.pexels.com']
      : asset.provider === 'pexels'
        ? ['images.pexels.com']
        : ['images.unsplash.com']
  if (
    !isProviderUrl(asset.url, mediaHosts) ||
    !isProviderUrl(asset.providerUrl, providerHosts)
  )
    throw new Error('Story media: invalid retrieved source or provider URL')
  if (
    asset.kind === 'video' &&
    (asset.provider !== 'pexels' ||
      !isProviderUrl(asset.posterUrl, ['images.pexels.com']))
  )
    throw new Error('Story media: video requires its retrieved Pexels poster')
  if (
    Boolean(asset.creator?.trim()) !== Boolean(asset.creatorUrl) ||
    (asset.creatorUrl && !isProviderUrl(asset.creatorUrl, providerHosts))
  )
    throw new Error('Story media: incomplete retrieved creator credit')
  if (
    asset.provider === 'unsplash' &&
    (!asset.creator?.trim() ||
      !isProviderUrl(asset.downloadLocation, ['api.unsplash.com']))
  )
    throw new Error(
      'Story media: Unsplash requires creator credit and download tracking metadata',
    )
}

/** Convert existing retrieval results without searches, substitutions or invented credits. */
export const createStoryMediaInventory = (
  photos: readonly RetrievedStoryPhoto[],
  videos: readonly RetrievedStoryVideo[],
): StoryMediaAsset[] => {
  const candidates: StoryMediaAsset[] = photos.map((photo) => ({
    assetId: `${photo.provider}:image:${photo.providerAssetId}`,
    kind: 'image',
    provider: photo.provider,
    providerAssetId: photo.providerAssetId,
    url: photo.url,
    alt: photo.alt,
    providerUrl: photo.providerUrl,
    ...(photo.photographer ? { creator: photo.photographer } : {}),
    ...(photo.photographerUrl ? { creatorUrl: photo.photographerUrl } : {}),
    ...(photo.downloadLocation
      ? { downloadLocation: photo.downloadLocation }
      : {}),
    ...(photo.width ? { width: photo.width } : {}),
    ...(photo.height ? { height: photo.height } : {}),
  }))
  for (const video of videos) {
    if (
      video.provider !== 'pexels' ||
      !video.providerAssetId ||
      !video.providerUrl
    )
      continue
    candidates.push({
      assetId: `pexels:video:${video.providerAssetId}`,
      kind: 'video',
      provider: 'pexels',
      providerAssetId: video.providerAssetId,
      url: video.url,
      posterUrl: video.posterUrl,
      alt: video.alt,
      providerUrl: video.providerUrl,
      ...(video.videographer ? { creator: video.videographer } : {}),
      ...(video.videographerUrl ? { creatorUrl: video.videographerUrl } : {}),
      ...(video.width ? { width: video.width } : {}),
      ...(video.height ? { height: video.height } : {}),
    })
  }
  const inventory = new Map<string, StoryMediaAsset>()
  for (const asset of candidates) {
    try {
      validateStoryMediaAsset(asset)
    } catch {
      continue
    }
    if (!inventory.has(asset.assetId)) inventory.set(asset.assetId, asset)
  }
  return [...inventory.values()]
}

/** Resolve every chapter against the supplied inventory without inventing URLs or credits. */
export const parseStoryMediaScene = (
  source: string,
  inventory: readonly StoryMediaAsset[],
  chapterCount: number,
): StoryMediaScene => {
  const value = object(
    JSON.parse(
      source
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    ),
  )
  if (
    value.kind !== 'media' ||
    Object.keys(value).some(
      (key) => !['kind', 'opening', 'selections'].includes(key),
    )
  ) {
    throw new Error('Story media: expected kind, opening and selections only')
  }
  const opening = object(value.opening)
  if (Object.keys(opening).some((key) => key !== 'title' && key !== 'premise'))
    throw new Error('Story media: opening may contain title and premise only')
  if (
    typeof opening.title !== 'string' ||
    !opening.title.trim() ||
    opening.title.length > 160
  )
    throw new Error(
      'Story media: opening title must be nonempty text of at most 160 characters',
    )
  if (
    typeof opening.premise !== 'string' ||
    !opening.premise.trim() ||
    opening.premise.length > 1200
  )
    throw new Error(
      'Story media: opening premise must be nonempty text of at most 1200 characters',
    )
  if (!Number.isInteger(chapterCount) || chapterCount < 2 || chapterCount > 12)
    throw new Error('Story media: expected two to twelve chapters')
  if (
    !Array.isArray(value.selections) ||
    value.selections.length !== chapterCount
  )
    throw new Error('Story media: select exactly one asset for every chapter')
  const assets = new Map(inventory.map((asset) => [asset.assetId, asset]))
  if (assets.size !== inventory.length)
    throw new Error('Story media: duplicate inventory identifier')
  const chapters = new Set<number>()
  const selections = value.selections.map((raw): StoryMediaSelection => {
    const selection = object(raw)
    if (
      Object.keys(selection).some(
        (key) =>
          !['chapterIndex', 'assetId', 'alt', 'narrative', 'fit'].includes(key),
      )
    )
      throw new Error(
        'Story media: selections may not supply URLs, credits or arbitrary fields',
      )
    const chapterIndex = selection.chapterIndex
    if (
      typeof chapterIndex !== 'number' ||
      !Number.isInteger(chapterIndex) ||
      chapterIndex < 0 ||
      chapterIndex >= chapterCount ||
      chapters.has(chapterIndex)
    )
      throw new Error('Story media: invalid or duplicate chapter index')
    chapters.add(chapterIndex)
    if (typeof selection.assetId !== 'string' || selection.assetId.length > 200)
      throw new Error('Story media: expected a supplied asset identifier')
    const asset = assets.get(selection.assetId)
    if (!asset)
      throw new Error(
        'Story media: selected asset was not supplied by retrieval',
      )
    validateStoryMediaAsset(asset)
    if (
      typeof selection.alt !== 'string' ||
      !selection.alt.trim() ||
      selection.alt.length > 500
    )
      throw new Error('Story media: an accessible description is required')
    if (
      typeof selection.narrative !== 'string' ||
      !selection.narrative.trim() ||
      selection.narrative.length > 1200
    )
      throw new Error(
        'Story media: narrative must be nonempty text of at most 1200 characters grounded in the selected asset',
      )
    if (selection.fit !== 'cover' && selection.fit !== 'contain')
      throw new Error('Story media: fit must be cover or contain')
    return {
      chapterIndex,
      asset: { ...asset },
      alt: selection.alt.trim(),
      narrative: selection.narrative.trim(),
      fit: selection.fit,
    }
  })
  return {
    kind: 'media',
    opening: { title: opening.title.trim(), premise: opening.premise.trim() },
    selections: selections.sort((a, b) => a.chapterIndex - b.chapterIndex),
  }
}
