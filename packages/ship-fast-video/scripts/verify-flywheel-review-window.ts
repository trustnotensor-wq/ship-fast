import assert from 'node:assert/strict'

import {
  confirmMetricoolHostedMedia,
  METRICOOL_REVIEW_WINDOW_MS,
  metricoolReviewDate,
  metricoolReviewDateFromConfig,
  parseMetricoolScheduleAck,
  verifyMetricoolHostedMedia,
} from '../src/metricool-client'
import {
  applySiteLinkCtaToCaption,
  applySiteLinkCtaToPlatformMetadata,
  resolveGeneratedSiteUrl,
  type PlatformMetadata,
} from '../src/platform-metadata'
import { formatMetricoolScheduleNotice } from '../src/slack-video-sender'
import { parsePositiveIntegerHours } from '../../../convex/lib/feature_flags'

const siteUrl = 'https://generated.example/site'
const sourceMediaUrl =
  'https://staging.ship-fast.ai/api/video/file?token=private'
const plannerUrl = 'https://app.metricool.com/planner'
const expected = {
  dateTime: '2026-10-26T09:00:00',
  timezone: 'Europe/Zurich',
  text: 'Build something useful.',
  networks: ['instagram', 'youtube'],
  sourceMediaUrl,
}
const storedPost = {
  id: 42,
  publicationDate: {
    dateTime: expected.dateTime,
    timezone: expected.timezone,
  },
  text: expected.text,
  providers: [{ network: 'youtube' }, { network: 'instagram' }],
  media: ['https://static.metricool.com/media/video.mp4'],
}
const metadata: PlatformMetadata = {
  instagram: {
    caption:
      'Build something useful.\n\nComment "SITE" 👇\nwe\'ll DM you the link',
    hashtags: ['#shipfast'],
  },
  youtube: {
    title: 'Build something useful',
    description:
      'Build something useful.\n\nComment "SITE" 👇\nwe\'ll DM you the link',
    hashtags: ['#shorts'],
    tags: ['AI website builder'],
  },
  tiktok: {
    title: 'Build something useful',
    caption:
      'Build something useful.\n\nComment "SITE" 👇\nwe\'ll DM you the link',
    hashtags: ['#shipfast'],
    commercialContentOwnBrand: false,
    commercialContentThirdParty: false,
    autoAddMusic: false,
  },
}

const run = async (): Promise<void> => {
  for (const appRoot of [
    'https://ship-fast.ai/',
    'https://www.ship-fast.ai/?source=render#home',
    'https://staging.ship-fast.ai/',
    'https://dev.ship-fast.ai/?preview=1',
    'ship-fast.ai',
    'www.ship-fast.ai/?source=render#home',
    'staging.ship-fast.ai/',
    'dev.ship-fast.ai/?preview=1',
  ]) {
    assert.equal(resolveGeneratedSiteUrl(appRoot), undefined)
  }
  assert.equal(resolveGeneratedSiteUrl(undefined), undefined)
  assert.equal(
    resolveGeneratedSiteUrl('https://user:pass@tenant.ship-fast.ai'),
    undefined,
  )
  assert.equal(
    resolveGeneratedSiteUrl('ftp://tenant.ship-fast.ai/site'),
    undefined,
  )
  assert.equal(
    resolveGeneratedSiteUrl('http://tenant.ship-fast.ai/custom/path?q=1'),
    'http://tenant.ship-fast.ai/custom/path?q=1',
  )
  assert.equal(
    resolveGeneratedSiteUrl('tenant.ship-fast.ai'),
    'https://tenant.ship-fast.ai/',
  )
  assert.equal(
    resolveGeneratedSiteUrl('custom.example/custom/path?q=1'),
    'https://custom.example/custom/path?q=1',
  )
  assert.equal(resolveGeneratedSiteUrl('/relative/path'), undefined)
  assert.equal(resolveGeneratedSiteUrl('javascript:alert(1)'), undefined)
  assert.equal(
    resolveGeneratedSiteUrl('https://custom.example/site/page'),
    'https://custom.example/site/page',
  )

  assert.equal(METRICOOL_REVIEW_WINDOW_MS, 24 * 60 * 60 * 1000)
  assert.equal(
    metricoolReviewDate(Date.parse('2026-10-25T08:00:00.000Z')).toISOString(),
    '2026-10-26T08:00:00.000Z',
  )
  assert.equal(
    metricoolReviewDate(
      Date.parse('2026-10-25T08:00:00.000Z'),
      72,
    ).toISOString(),
    '2026-10-28T08:00:00.000Z',
  )
  assert.throws(() => metricoolReviewDate(Date.now(), 0), /positive whole/u)
  assert.throws(() => metricoolReviewDate(Date.now(), 1.5), /positive whole/u)
  for (const invalid of [
    undefined,
    null,
    Number.NaN,
    Infinity,
    -2,
    0,
    '',
    '   ',
    '2.5',
    '4abc',
  ]) {
    assert.equal(parsePositiveIntegerHours(invalid), 24)
  }
  assert.equal(parsePositiveIntegerHours(' 72 '), 72)
  assert.equal(parsePositiveIntegerHours(Number.POSITIVE_INFINITY), 24)
  assert.throws(
    () => metricoolReviewDate(Number.MAX_VALUE, 24),
    /valid future date/u,
  )
  let delayIndex = 0
  const configuredDelays = [72, 48]
  const readDelayHours = async () => configuredDelays[delayIndex++]
  assert.equal(
    (
      await metricoolReviewDateFromConfig(
        readDelayHours,
        Date.parse('2026-10-25T08:00:00.000Z'),
      )
    ).toISOString(),
    '2026-10-28T08:00:00.000Z',
  )
  assert.equal(
    (
      await metricoolReviewDateFromConfig(
        readDelayHours,
        Date.parse('2026-10-25T08:00:00.000Z'),
      )
    ).toISOString(),
    '2026-10-27T08:00:00.000Z',
  )
  assert.equal(delayIndex, 2)
  assert.equal(
    (
      await metricoolReviewDateFromConfig(
        async () => 72,
        Date.parse('2026-10-25T08:00:00.000Z'),
      )
    ).toISOString(),
    '2026-10-28T08:00:00.000Z',
  )
  await assert.rejects(
    metricoolReviewDateFromConfig(async () => {
      throw new Error('configuration read failed')
    }),
    /configuration read failed/u,
  )

  const scheduleAck = {
    content: [{ type: 'text', text: JSON.stringify({ plannerUrl }) }],
  }
  assert.deepEqual(parseMetricoolScheduleAck(scheduleAck), { plannerUrl })
  assert.throws(
    () =>
      parseMetricoolScheduleAck({
        isError: true,
        content: [{ type: 'text', text: 'provider error' }],
      }),
    /returned an error/u,
  )
  assert.throws(
    () =>
      parseMetricoolScheduleAck({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              plannerUrl: 'https://metricool.com@attacker.invalid/plan',
            }),
          },
        ],
      }),
    /unsafe planner URL/u,
  )

  assert.equal(confirmMetricoolHostedMedia([storedPost], expected), storedPost)
  assert.throws(
    () =>
      confirmMetricoolHostedMedia(
        [{ ...storedPost, media: [sourceMediaUrl] }],
        expected,
      ),
    /no normalized hosted media/u,
  )
  assert.throws(
    () =>
      confirmMetricoolHostedMedia(
        [
          {
            ...storedPost,
            media: ['https://attacker@static.metricool.com/media/video.mp4'],
          },
        ],
        expected,
      ),
    /no normalized hosted media/u,
  )
  assert.throws(
    () =>
      confirmMetricoolHostedMedia([storedPost], {
        ...expected,
        networks: ['instagram'],
      }),
    /found 0/u,
  )

  const hostedHead = Object.assign(
    async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      assert.equal(init?.method, 'HEAD')
      assert.equal(init?.redirect, 'manual')
      return new Response(null, {
        status: 200,
        headers: { 'content-type': 'video/mp4', 'content-length': '128' },
      })
    },
    { preconnect: () => undefined },
  ) as typeof fetch
  await verifyMetricoolHostedMedia(storedPost.media[0], hostedHead)
  const redirectingHead = Object.assign(
    async (): Promise<Response> => new Response(null, { status: 302 }),
    { preconnect: () => undefined },
  ) as typeof fetch
  await assert.rejects(
    verifyMetricoolHostedMedia(storedPost.media[0], redirectingHead),
    /unexpectedly redirected/u,
  )
  await assert.rejects(
    verifyMetricoolHostedMedia('https://example.invalid/video.mp4', hostedHead),
    /outside the trusted host/u,
  )

  const disabled = applySiteLinkCtaToPlatformMetadata(
    metadata,
    'en',
    siteUrl,
    false,
  )
  assert.deepEqual(disabled, metadata)
  const enabled = applySiteLinkCtaToPlatformMetadata(
    metadata,
    'en',
    siteUrl,
    true,
  )
  for (const caption of [
    enabled.instagram.caption,
    enabled.youtube.description,
    enabled.tiktok.caption,
  ]) {
    assert.match(caption, /https:\/\/ship-fast\.ai/u)
    assert.doesNotMatch(caption, /generated\.example/u)
    assert.doesNotMatch(caption, /Comment "SITE"/u)
  }
  assert.deepEqual(
    applySiteLinkCtaToPlatformMetadata(metadata, 'en', ' ', true),
    metadata,
  )
  assert.deepEqual(
    applySiteLinkCtaToPlatformMetadata(
      metadata,
      'en',
      'https://ship-fast.ai/?source=render',
      true,
    ),
    metadata,
  )
  assert.equal(
    applySiteLinkCtaToCaption('Generated site', 'en', siteUrl, true),
    'Generated site\n\nhttps://ship-fast.ai',
  )
  assert.doesNotMatch(
    applySiteLinkCtaToCaption('Generated site', 'en', siteUrl, true),
    /generated\.example/u,
  )

  const notice = formatMetricoolScheduleNotice({
    scheduledAt: '2026-10-26T09:00:00+01:00',
    timezone: 'Europe/Zurich',
    networks: ['instagram', 'youtube'],
    plannerUrls: [plannerUrl],
  })
  assert.match(notice, /Europe\/Zurich/u)
  assert.match(notice, /instagram, youtube/u)
  assert.match(notice, /app\.metricool\.com\/planner/u)
  assert.doesNotMatch(notice, /ship-fast\.ai\/api\/video\/file/u)

  console.log('Flywheel review-window self-check passed (mock-only).')
}

await run()
