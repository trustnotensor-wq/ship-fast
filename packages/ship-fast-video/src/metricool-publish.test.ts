import { describe, expect, it } from 'vite-plus/test'

import {
  parseMetricoolScheduledPosts,
  type MetricoolBrand,
  type MetricoolScheduledPost,
  type SchedulePostArgs,
} from './metricool-client'
import {
  postFlywheelWinnerToMetricool,
  VERIFY_DRAFT_OFFSET_DAYS,
  type MetricoolPublishClient,
} from './metricool-publish'
import type { PlatformMetadata } from './platform-metadata'

const NOW = Date.parse('2026-11-06T10:00:00.000Z')
const TIMEZONE = 'Europe/Zurich' // UTC+01:00 in November and December
const PLANNER = 'https://app.metricool.com/planner/42'
const HOSTED = 'https://static.metricool.com/media/video.mp4'

const brand: MetricoolBrand = {
  id: 7,
  userId: 1,
  label: 'Ship Fast',
  timezone: TIMEZONE,
  networksData: { youtubeData: 'yt', instagramData: 'ig' },
}

const metadata: PlatformMetadata = {
  instagram: { caption: 'IG caption', hashtags: ['#shipfast'] },
  youtube: {
    title: 'YT title',
    description: 'YT description',
    hashtags: ['#shorts'],
    tags: ['ai'],
  },
  tiktok: {
    title: 'TT title',
    caption: 'TT caption',
    hashtags: ['#shipfast'],
    commercialContentOwnBrand: false,
    commercialContentThirdParty: false,
    autoAddMusic: false,
  },
}

type FakeOptions = {
  /** Shape the stored read-back post from the created payload. */
  stored?: (
    args: SchedulePostArgs,
    index: number,
  ) => MetricoolScheduledPost | null
}

const fakeClient = (options: FakeOptions = {}) => {
  const created: SchedulePostArgs[] = []
  const readBacks: { fromDate: string; toDate: string }[] = []
  const heads: string[] = []
  const defaultStored = (args: SchedulePostArgs, index: number) => ({
    id: index + 1,
    publicationDate: args.info.publicationDate,
    text: args.info.text,
    providers: args.info.providers,
    media: [HOSTED],
    draft: args.info.draft,
  })
  const client: MetricoolPublishClient = {
    getBrands: async () => [brand],
    createScheduledPost: async (args) => {
      created.push(args)
      return { plannerUrl: PLANNER }
    },
    getScheduledPosts: async ({ fromDate, toDate }) => {
      readBacks.push({ fromDate, toDate })
      const index = created.length - 1
      const stored = (options.stored ?? defaultStored)(created[index], index)
      return stored ? [stored] : []
    },
    verifyHostedMedia: async (url) => {
      heads.push(url)
    },
  }
  return { client, created, readBacks, heads }
}

const baseArgs = (client: MetricoolPublishClient) => ({
  videoPath: '/app/packages/ship-fast-video/out/showcase-abc.mp4',
  inputProps: { promptText: 'A bakery site', platformMetadata: metadata },
  shortenedPrompt: 'Bakery in seconds',
  siteLinkCtaEnabled: false,
  appBaseUrl: 'https://staging.ship-fast.ai',
  videoTokenSecret: 'test-secret',
  client,
  now: () => NOW,
})

describe('postFlywheelWinnerToMetricool — publish mode', () => {
  it('sends the unchanged production payload after the configured delay', async () => {
    const fake = fakeClient()
    let delayReads = 0
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      mode: 'publish',
      readDelayHours: async () => {
        delayReads++
        return 24
      },
    })

    expect(delayReads).toBe(1)
    expect(fake.created).toHaveLength(2)
    const [youtube, instagram] = fake.created
    expect(youtube.blogId).toBe('7')
    expect(youtube.date).toBe('2026-11-07T11:00:00+01:00')
    const media = youtube.info.media[0]
    expect(media).toMatch(
      /^https:\/\/staging\.ship-fast\.ai\/api\/video\/file\?name=showcase-abc\.mp4&token=/u,
    )
    // Exact payload, key order included (the MCP receives JSON.stringify(info)).
    expect(JSON.stringify(youtube.info)).toBe(
      JSON.stringify({
        publicationDate: {
          dateTime: '2026-11-07T11:00:00',
          timezone: TIMEZONE,
        },
        text: 'YT description',
        media: [media],
        autoPublish: true,
        draft: false,
        saveExternalMediaFiles: true,
        providers: [{ network: 'youtube' }],
        youtubeData: {
          title: 'YT title',
          type: 'short',
          privacy: 'public',
          tags: ['ai'],
          madeForKids: false,
        },
      }),
    )
    expect(JSON.stringify(instagram.info)).toBe(
      JSON.stringify({
        publicationDate: {
          dateTime: '2026-11-07T11:00:00',
          timezone: TIMEZONE,
        },
        text: 'IG caption',
        media: [media],
        autoPublish: true,
        draft: false,
        saveExternalMediaFiles: true,
        providers: [{ network: 'instagram' }],
        instagramData: {
          type: 'REEL',
          autoPublish: true,
          showReelOnFeed: true,
        },
      }),
    )
    expect(fake.readBacks[0]).toEqual({
      fromDate: '2026-11-07T10:55:00+01:00',
      toDate: '2026-11-07T11:05:00+01:00',
    })
    expect(fake.heads).toEqual([HOSTED, HOSTED])
    expect(result.notice).toEqual({
      scheduledAt: '2026-11-07T11:00:00+01:00',
      timezone: TIMEZONE,
      networks: ['youtube', 'instagram'],
      plannerUrls: [PLANNER],
    })
    expect(result.ok).toBe(true)
    expect(result.posts.every((post) => post.draftConfirmed === null)).toBe(
      true,
    )
  })

  it('still throws the partial-progress error when a later read-back fails', async () => {
    const fake = fakeClient({
      stored: (args, index) =>
        index === 0
          ? {
              id: 1,
              publicationDate: args.info.publicationDate,
              text: args.info.text,
              providers: args.info.providers,
              media: [HOSTED],
            }
          : null,
    })
    await expect(
      postFlywheelWinnerToMetricool({
        ...baseArgs(fake.client),
        mode: 'publish',
        readDelayHours: async () => 24,
      }),
    ).rejects.toThrow(
      `Metricool scheduling did not fully complete. Accepted networks: youtube, instagram. Hosted media confirmed for: youtube. Review: ${PLANNER}. Remaining schedule or media confirmation failed: Metricool media confirmation expected one matching scheduled post, found 0`,
    )
  })

  it('uses the injected caption generator when no platform metadata exists', async () => {
    const fake = fakeClient()
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      inputProps: { promptText: 'A bakery site' },
      generateCaption: async () => 'Generated caption #shipfast',
      mode: 'publish',
      readDelayHours: async () => 24,
    })
    expect(fake.created).toHaveLength(1)
    expect(fake.created[0].info.text).toBe('Generated caption #shipfast')
    expect(fake.created[0].info.providers).toEqual([
      { network: 'youtube' },
      { network: 'instagram' },
    ])
    expect(result.ok).toBe(true)
  })
})

describe('postFlywheelWinnerToMetricool — verify mode', () => {
  it('creates drafts that cannot publish, dated 30 days out', async () => {
    const fake = fakeClient()
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      mode: 'verify',
    })

    expect(VERIFY_DRAFT_OFFSET_DAYS).toBe(30)
    expect(fake.created).toHaveLength(2)
    for (const args of fake.created) {
      expect(args.date).toBe('2026-12-06T11:00:00+01:00')
      expect(args.info.publicationDate).toEqual({
        dateTime: '2026-12-06T11:00:00',
        timezone: TIMEZONE,
      })
      expect(args.info.draft).toBe(true)
      expect(args.info.autoPublish).toBe(false)
    }
    expect(fake.created[0].info.youtubeData?.privacy).toBe('private')
    expect(fake.created[1].info.instagramData?.autoPublish).toBe(false)
    expect(fake.readBacks[0]).toEqual({
      fromDate: '2026-12-06T10:55:00+01:00',
      toDate: '2026-12-06T11:05:00+01:00',
    })
    expect(result.notice).toBeNull()
    expect(result.ok).toBe(true)
    expect(result.posts).toEqual([
      {
        networks: ['youtube'],
        acknowledged: true,
        readBackMatched: true,
        draftConfirmed: true,
        mediaHosted: true,
        plannerUrl: PLANNER,
      },
      {
        networks: ['instagram'],
        acknowledged: true,
        readBackMatched: true,
        draftConfirmed: true,
        mediaHosted: true,
        plannerUrl: PLANNER,
      },
    ])
  })

  it('fails and stops creating posts when a matched post is not a draft', async () => {
    const fake = fakeClient({
      stored: (args, index) => ({
        id: index + 1,
        publicationDate: args.info.publicationDate,
        text: args.info.text,
        providers: args.info.providers,
        media: [HOSTED],
        draft: false,
      }),
    })
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      mode: 'verify',
    })
    expect(result.ok).toBe(false)
    expect(fake.created).toHaveLength(1)
    expect(fake.heads).toEqual([])
    expect(result.posts).toHaveLength(1)
    expect(result.posts[0]).toMatchObject({
      acknowledged: true,
      readBackMatched: true,
      draftConfirmed: false,
      mediaHosted: false,
      plannerUrl: PLANNER,
      failure: { stage: 'draft' },
    })
    expect(result.posts[0].failure?.message).toMatch(/is NOT a draft/u)
  })

  it('fails distinctly when the read-back does not report a draft flag', async () => {
    const fake = fakeClient({
      stored: (args, index) => ({
        id: index + 1,
        publicationDate: args.info.publicationDate,
        text: args.info.text,
        providers: args.info.providers,
        media: [HOSTED],
      }),
    })
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      mode: 'verify',
    })
    expect(result.ok).toBe(false)
    expect(result.posts).toHaveLength(2)
    expect(result.posts[0].failure?.stage).toBe('draft')
    expect(result.posts[0].failure?.message).toMatch(
      /did not report a draft flag/u,
    )
  })

  it('reports "draft not returned by getScheduledPosts" when the read-back omits the draft', async () => {
    const fake = fakeClient({ stored: () => null })
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      mode: 'verify',
    })
    expect(result.ok).toBe(false)
    // Every post is still attempted and reported.
    expect(result.posts).toHaveLength(2)
    for (const post of result.posts) {
      expect(post).toMatchObject({
        acknowledged: true,
        readBackMatched: false,
        draftConfirmed: false,
        mediaHosted: false,
        plannerUrl: PLANNER,
        failure: { stage: 'draft-not-returned' },
      })
      expect(post.failure?.message).toMatch(
        /^draft not returned by getScheduledPosts/u,
      )
    }
  })

  it('reports other read-back mismatches as read-back failures, not missing drafts', async () => {
    const fake = fakeClient({
      stored: (args, index) => ({
        id: index + 1,
        publicationDate: args.info.publicationDate,
        text: args.info.text,
        providers: args.info.providers,
        media: ['https://staging.ship-fast.ai/api/video/file?token=x'],
        draft: true,
      }),
    })
    const result = await postFlywheelWinnerToMetricool({
      ...baseArgs(fake.client),
      mode: 'verify',
    })
    expect(result.posts[0].failure).toEqual({
      stage: 'read-back',
      message: 'Metricool media confirmation found no normalized hosted media',
    })
  })
})

describe('parseMetricoolScheduledPosts', () => {
  const post = {
    id: 1,
    publicationDate: { dateTime: '2026-12-06T11:00:00', timezone: TIMEZONE },
    text: 'x',
    providers: [{ network: 'youtube' }],
    media: [HOSTED],
  }
  const toolResult = (posts: unknown[]) => ({
    content: [
      { type: 'text', text: JSON.stringify({ data: { data: posts } }) },
    ],
  })

  it('keeps a boolean draft flag and drops anything else', () => {
    const parsed = parseMetricoolScheduledPosts(
      toolResult([
        { ...post, draft: true },
        { ...post, id: 2, draft: false },
        { ...post, id: 3, draft: 'true' },
        { ...post, id: 4 },
      ]),
    )
    expect(parsed.map((p) => p.draft)).toEqual([
      true,
      false,
      undefined,
      undefined,
    ])
    expect('draft' in parsed[2]).toBe(false)
  })
})
