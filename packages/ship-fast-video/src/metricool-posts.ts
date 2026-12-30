/**
 * Builds Metricool `createScheduledPost` payloads for a flywheel reel.
 *
 * Metricool carries one `text` per post, so when per-platform metadata exists
 * (flywheel viral spec) Instagram, YouTube and TikTok each get their own post
 * with their own caption; every other connected network shares one post with
 * the Instagram caption. Without metadata everything goes in one post with
 * the fallback caption (previous behaviour).
 *
 * TikTok never sets the branded-content flags and never auto-adds music — a
 * branded-content flag likely got our launch video muted.
 */
import type { PlatformMetadata } from './platform-metadata'

export type MetricoolNetworksData = Partial<
  Record<
    | 'tiktokData'
    | 'youtubeData'
    | 'instagramData'
    | 'facebookData'
    | 'twitterData'
    | 'linkedinData'
    | 'threadsData'
    | 'blueskyData',
    unknown
  >
>

export type MetricoolPostPlan = {
  /** Networks in this post, e.g. ['tiktok']. */
  networks: string[]
  text: string
  /** `providers` + `<network>Data` fields, merged into the post info. */
  fields: { providers: { network: string }[] } & Record<string, unknown>
}

export const TWITTER_LIMIT = 280
export const BLUESKY_LIMIT = 300

/**
 * BLOCKED: every TikTok posted through the Metricool API comes out muted
 * ("This sound isn't available"). Three private tests (music+sfx, sfx-only,
 * voice-only, all with commercialContentOwnBrand=false, autoAddMusic=false)
 * were muted, cause unknown (API path vs account). See the investigation of
 * 2026-10-19. While false, TikTok is left out of every Metricool post. The
 * TikTok metadata is still generated, so turning this back on is a one-line
 * change.
 */
export const TIKTOK_AUTOPOST_ENABLED = false

export type BuildMetricoolPostsInput = {
  connected: MetricoolNetworksData
  /** Fallback caption (no metadata) — also the X/Bluesky/etc. text then. */
  fallbackCaption: string
  /** Fallback title (no metadata): shortened prompt. */
  fallbackTitle: string
  metadata?: PlatformMetadata
  /** Defaults to TIKTOK_AUTOPOST_ENABLED; explicit for tests. */
  tiktokAutopost?: boolean
}

const tiktokData = (title: string) => ({
  title: title.slice(0, 100),
  privacyOption: 'PUBLIC_TO_EVERYONE',
  disableComment: false,
  disableDuet: false,
  disableStitch: false,
  autoAddMusic: false,
  commercialContentOwnBrand: false,
  commercialContentThirdParty: false,
})

const youtubeData = (title: string, tags: string[]) => ({
  title: title.slice(0, 100),
  type: 'short',
  privacy: 'public',
  tags,
  madeForKids: false,
})

const instagramData = () => ({
  type: 'REEL',
  autoPublish: true,
  showReelOnFeed: true,
})

/** Pure: one plan per Metricool post to create. */
export const buildMetricoolPosts = ({
  connected,
  fallbackCaption,
  fallbackTitle,
  metadata,
  tiktokAutopost = TIKTOK_AUTOPOST_ENABLED,
}: BuildMetricoolPostsInput): {
  posts: MetricoolPostPlan[]
  skipped: string[]
} => {
  const posts: MetricoolPostPlan[] = []
  const skipped: string[] = []
  const shared: MetricoolPostPlan = {
    networks: [],
    text: metadata ? metadata.instagram.caption : fallbackCaption,
    fields: { providers: [] },
  }
  const addShared = (network: string, data: unknown) => {
    shared.networks.push(network)
    shared.fields[`${network}Data`] = data
  }

  if (connected.tiktokData && !tiktokAutopost) {
    skipped.push('tiktok (TIKTOK_AUTOPOST_ENABLED=false: API posts muted)')
  } else if (connected.tiktokData) {
    if (metadata) {
      posts.push({
        networks: ['tiktok'],
        text: metadata.tiktok.caption,
        fields: {
          providers: [],
          tiktokData: tiktokData(metadata.tiktok.title),
        },
      })
    } else addShared('tiktok', tiktokData(fallbackTitle))
  }
  if (connected.youtubeData) {
    if (metadata) {
      posts.push({
        networks: ['youtube'],
        text: metadata.youtube.description,
        fields: {
          providers: [],
          youtubeData: youtubeData(
            metadata.youtube.title,
            metadata.youtube.tags,
          ),
        },
      })
    } else
      addShared(
        'youtube',
        youtubeData(fallbackTitle, [
          'shipfast',
          'ai',
          'nocode',
          'buildinpublic',
        ]),
      )
  }
  if (connected.instagramData) {
    if (metadata) {
      posts.push({
        networks: ['instagram'],
        text: metadata.instagram.caption,
        fields: { providers: [], instagramData: instagramData() },
      })
    } else addShared('instagram', instagramData())
  }
  if (connected.facebookData) addShared('facebook', { type: 'REEL' })
  if (connected.twitterData) {
    if (shared.text.length <= TWITTER_LIMIT) addShared('twitter', { tags: [] })
    else
      skipped.push(`twitter (caption ${shared.text.length} > ${TWITTER_LIMIT})`)
  }
  if (connected.linkedinData)
    addShared('linkedin', { type: 'post', previewIncluded: true })
  if (connected.threadsData) addShared('threads', {})
  if (connected.blueskyData) {
    if (shared.text.length <= BLUESKY_LIMIT)
      addShared('bluesky', { postLanguages: ['en'] })
    else
      skipped.push(`bluesky (caption ${shared.text.length} > ${BLUESKY_LIMIT})`)
  }
  if (shared.networks.length > 0) posts.push(shared)

  for (const p of posts) {
    p.fields.providers = p.networks.map((network) => ({ network }))
  }
  return { posts, skipped }
}
