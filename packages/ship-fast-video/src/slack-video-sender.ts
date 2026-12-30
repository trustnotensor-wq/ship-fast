/**
 * Post a rendered showcase video to a Slack channel as a file attachment.
 *
 * When `threadTs` is provided, the video is posted as a threaded reply to
 * that message (typically the "Generation Completed" notification for the
 * same session) instead of a new top-level message. This keeps the channel
 * clean — one thread per session, with the video as a reply.
 *
 * Uses the Slack Web API modern file upload flow:
 *   1. files.getUploadURLExternal — get a presigned upload URL
 *   2. POST the file to the upload URL
 *   3. files.completeUploadExternal — finalize and share to channel
 *
 * The legacy files.upload method was deprecated by Slack.
 */

import * as fs from 'node:fs/promises'
import * as path from 'node:path'

const SLACK_API_BASE = 'https://slack.com/api'

export type SlackVideoConfig = {
  botToken: string
  channel: string
}

export type SlackVideoResult = {
  ok: true
  fileUrl: string
  permalink: string
}

export type MetricoolScheduleNotice = {
  scheduledAt: string
  timezone: string
  networks: string[]
  plannerUrls: string[]
}

export const formatMetricoolScheduleNotice = ({
  scheduledAt,
  timezone,
  networks,
  plannerUrls,
}: MetricoolScheduleNotice): string => {
  if (networks.length === 0 || plannerUrls.length === 0) {
    throw new Error('Metricool schedule notice needs confirmed plans')
  }
  const links = plannerUrls.map((url, index) =>
    plannerUrls.length === 1
      ? `<${url}|Review in Metricool>`
      : `<${url}|Review plan ${index + 1}>`,
  )
  return [
    `🗓️ Metricool posts scheduled for ${scheduledAt} (${timezone})`,
    `Networks: ${networks.join(', ')}`,
    links.join('\n'),
  ].join('\n')
}

export async function postMetricoolScheduleNotice(
  config: SlackVideoConfig,
  notice: MetricoolScheduleNotice,
  threadTs?: string,
): Promise<void> {
  const body: Record<string, unknown> = {
    channel: config.channel,
    text: formatMetricoolScheduleNotice(notice),
  }
  if (threadTs) body.thread_ts = threadTs

  const response = await fetch(`${SLACK_API_BASE}/chat.postMessage`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `Bearer ${config.botToken}`,
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(`Slack schedule notice HTTP ${response.status}`)
  }
  const result = await response.json()
  if (!result?.ok) {
    throw new Error(
      `Slack schedule notice error: ${result?.error ?? 'unknown'}`,
    )
  }
}

/**
 * Search the channel history for the "Generation Completed" notification
 * message containing the given session ID. Returns the message `ts` if
 * found, so the video can be posted as a threaded reply.
 *
 * The notification message contains the session ID in a Block Kit attachment
 * field like `Session: kh79bc2fa4bxh5ztpyb0cqkmq18e0q45`. We search recent
 * messages (last ~200) for one whose text or attachments contain the session
 * ID.
 */
export async function findSlackMessageTsBySessionId(
  config: SlackVideoConfig,
  sessionId: string,
): Promise<string | null> {
  // Fetch recent messages from the channel
  const resp = await fetch(
    `${SLACK_API_BASE}/conversations.history?channel=${encodeURIComponent(config.channel)}&limit=200`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.botToken}` },
    },
  )
  if (!resp.ok) {
    console.warn(`Slack conversations.history HTTP ${resp.status}`)
    return null
  }
  const body = await resp.json()
  if (!body?.ok) {
    console.warn(
      `Slack conversations.history error: ${body?.error ?? 'unknown'}`,
    )
    return null
  }

  const messages = body?.messages ?? []
  for (const msg of messages) {
    // The notification text contains the emoji + title (e.g. ":tada: [STAGING] Generation Completed")
    // and the session ID is in the attachment fields. Check both text and
    // the raw message for the session ID.
    const text = msg.text ?? ''
    const hasSessionId = text.includes(sessionId)

    // Also check attachment field values (they're not in .text for Block Kit
    // attachments, but Slack may include them in the message body)
    const attachments = msg.attachments ?? []
    const attachmentText = attachments
      .map((a: { fields?: { value: string }[] }) =>
        (a.fields ?? []).map((f: { value: string }) => f.value).join(' '),
      )
      .join(' ')

    if (hasSessionId || attachmentText.includes(sessionId)) {
      // Verify it's a "Generation Completed" message, not something else
      // that happens to mention the session ID
      if (text.includes('Generation Completed')) {
        return msg.ts
      }
    }
  }

  return null
}

export async function postVideoToSlack(
  config: SlackVideoConfig,
  videoPath: string,
  caption: string,
  title?: string,
  threadTs?: string,
): Promise<SlackVideoResult> {
  const videoBuffer = await fs.readFile(videoPath)
  const filename = path.basename(videoPath)

  // Step 1: Get upload URL
  const params = new URLSearchParams({
    filename,
    length: String(videoBuffer.byteLength),
  })
  if (title) {
    params.set('title', title)
  }

  const uploadUrlResp = await fetch(
    `${SLACK_API_BASE}/files.getUploadURLExternal?${params}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.botToken}` },
    },
  )
  if (!uploadUrlResp.ok) {
    throw new Error(
      `Slack getUploadURLExternal HTTP ${uploadUrlResp.status}: ${await uploadUrlResp.text()}`,
    )
  }
  const uploadUrlBody = await uploadUrlResp.json()
  if (!uploadUrlBody?.ok) {
    throw new Error(
      `Slack getUploadURLExternal error: ${uploadUrlBody?.error ?? 'unknown'}`,
    )
  }

  const uploadUrl = uploadUrlBody.upload_url
  const fileId = uploadUrlBody.file_id

  // Step 2: Upload the file to the presigned URL
  const uploadResp = await fetch(uploadUrl, {
    method: 'POST',
    body: videoBuffer,
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(videoBuffer.byteLength),
    },
  })
  if (!uploadResp.ok) {
    throw new Error(
      `Slack file upload HTTP ${uploadResp.status}: ${await uploadResp.text()}`,
    )
  }

  // Step 3: Complete the upload and share to channel
  // When threadTs is set, the file is shared into the thread as a reply.
  // The caption rides on the file share as initial_comment so video + text
  // land as a single Slack message instead of two.
  const completeBody: Record<string, unknown> = {
    files: [
      {
        id: fileId,
        title: title ?? filename,
      },
    ],
    channel_id: config.channel,
  }
  if (threadTs) {
    completeBody.thread_ts = threadTs
  }
  if (caption && caption.trim().length > 0) {
    completeBody.initial_comment = caption
  }

  const completeResp = await fetch(
    `${SLACK_API_BASE}/files.completeUploadExternal`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Bearer ${config.botToken}`,
      },
      body: JSON.stringify(completeBody),
    },
  )
  if (!completeResp.ok) {
    throw new Error(
      `Slack completeUploadExternal HTTP ${completeResp.status}: ${await completeResp.text()}`,
    )
  }
  const completeJson = await completeResp.json()
  if (!completeJson?.ok) {
    throw new Error(
      `Slack completeUploadExternal error: ${completeJson?.error ?? 'unknown'}`,
    )
  }

  const file = completeJson?.files?.[0]

  return {
    ok: true,
    fileUrl: file?.url_private ?? '',
    permalink: file?.permalink ?? '',
  }
}

const RENDER_ERROR_PREFIX = '❌ Video render failed'
const ERROR_DEDUP_WINDOW_MS = 15 * 60 * 1000

/**
 * Post a render-failure message to Slack.
 *
 * If another top-level render-failure message was posted within the dedup
 * window, this failure is threaded under it — one channel notification per
 * failure burst instead of one ping per failed job. When `threadTs` is
 * provided (per-generation verification path), the error is posted in that
 * session's thread instead, which never pings the channel.
 */
export async function postRenderErrorToSlack(
  config: SlackVideoConfig,
  sessionId: string,
  message: string,
  threadTs?: string,
): Promise<void> {
  let parentTs = threadTs

  if (!parentTs) {
    const resp = await fetch(
      `${SLACK_API_BASE}/conversations.history?channel=${encodeURIComponent(config.channel)}&limit=30`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${config.botToken}` },
      },
    )
    const body = resp.ok ? await resp.json() : null
    const cutoff = Date.now() / 1000 - ERROR_DEDUP_WINDOW_MS / 1000
    const recentError = (body?.messages ?? []).find(
      (m: { text?: string; thread_ts?: string; ts?: string }) =>
        !m.thread_ts &&
        typeof m.ts === 'string' &&
        parseFloat(m.ts) > cutoff &&
        (m.text ?? '').startsWith(RENDER_ERROR_PREFIX),
    )
    if (recentError) parentTs = recentError.ts
  }

  const msgBody: Record<string, unknown> = {
    channel: config.channel,
    text: `${RENDER_ERROR_PREFIX}: ${message} (session ${sessionId})`,
  }
  if (parentTs) {
    msgBody.thread_ts = parentTs
  }
  const msgResp = await fetch(`${SLACK_API_BASE}/chat.postMessage`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `Bearer ${config.botToken}`,
    },
    body: JSON.stringify(msgBody),
  })
  if (!msgResp.ok) {
    console.warn(`Slack error post failed: HTTP ${msgResp.status}`)
  }
}
