/**
 * Shared Slack notification functionality — used by both Convex and src/
 *
 * This module contains the core notification building and sending logic
 * to avoid duplication between convex/lib and src/features/notifications.
 */

// ─── Types ──────────────────────────────────────────────────────────────────

type SlackAttachmentField = {
  title: string
  value: string
  short?: boolean
}

type SlackAttachment = {
  color: string
  fields: SlackAttachmentField[]
  image_url?: string
  footer?: string
}

type SlackWebhookPayload = {
  text: string
  attachments: SlackAttachment[]
}

export type NotificationEnv = {
  SLACK_WEBHOOK_URL?: string
  SLACK_BOT_TOKEN?: string
  SLACK_CHANNEL?: string
  SLACK_PRODUCTION_CHANNEL?: string
  OPENROUTER_BALANCE_THRESHOLD?: string
  GATEWAY_BALANCE_THRESHOLD?: string
  NODE_ENV?: string
  STAGING?: string
}

export type FetchLike = typeof fetch

export type SharedNotificationEvent = {
  emoji: string
  title: string
  color: string
  fields: { label: string; value: string }[]
  footer?: string
  imageUrl?: string
  imageAlt?: string
}

export type NotificationSendResult =
  | { sent: true; ts?: string }
  | { sent: false; reason: string }

// ─── Emoji ──────────────────────────────────────────────────────────────────

/**
 * Map a unicode emoji to its Slack shortcode so the message text renders as
 * a proper Slack emoji (e.g. `:tada:`) rather than a raw unicode glyph.
 */
export const EMOJI_SHORTCODE: Record<string, string> = {
  '⚠️': ':warning:',
  '📨': ':incoming_envelope:',
  '🤝': ':handshake:',
  '👋': ':wave:',
  '💰': ':moneybag:',
  '🎉': ':tada:',
  '⛔': ':no_entry:',
  '🛑': ':octagonal_sign:',
  '❌': ':x:',
  '🎁': ':gift:',
  '📦': ':package:',
  '🐛': ':bug:',
  '🚨': ':rotating_light:',
  '🚧': ':construction:',
  '⚡': ':zap:',
  '🔄': ':arrows_counterclockwise:',
  '📡': ':satellite_antenna:',
  '🔍': ':mag:',
}

function toSlackEmoji(emoji: string): string {
  return EMOJI_SHORTCODE[emoji] ?? emoji
}

/**
 * Deterministic product-notification detector, derived from the emoji
 * shortcodes the notification system emits. A message is a product
 * notification when its text begins with one of these shortcodes (e.g.
 * `:tada:`, `:moneybag:`, `:no_entry:`). Used by the cleanup script so it
 * never hardcodes bot IDs or timestamps — it stays in sync with the actual
 * notification bodies.
 */
export function isProductNotificationText(text: string): boolean {
  const shortcodes = Object.values(EMOJI_SHORTCODE)
  return shortcodes.some(
    (shortcode) => text.startsWith(`${shortcode} `) || text === shortcode,
  )
}

// ─── Colors ─────────────────────────────────────────────────────────────────

export const SLACK_COLORS = {
  SUCCESS_GREEN: '#22C55E',
  BLOCKER_RED: '#EF4444',
  CONFIG_AMBER: '#F59E0B',
  EXECUTION_ORANGE: '#F97316',
  LIFECYCLE_PURPLE: '#8B5CF6',
  SHIP_BLUE: '#1D9BF0',
  COMPLETE_SLATE: '#64748B',
} as const

// ─── Helpers ────────────────────────────────────────────────────────────────

function isDevEnv(env: NotificationEnv): boolean {
  return env.NODE_ENV !== 'production'
}

function isStagingEnv(env: NotificationEnv): boolean {
  return env.STAGING === 'true'
}

function buildAttachmentFields(
  event: SharedNotificationEvent,
): SlackAttachmentField[] {
  return event.fields.map((f) => ({
    title: f.label,
    value: f.value,
    short: false,
  }))
}

export function buildPayload(
  event: SharedNotificationEvent,
  env: NotificationEnv,
): SlackWebhookPayload {
  const staging = isStagingEnv(env)
  const dev = !staging && isDevEnv(env)
  const prefix = staging ? '[STAGING] ' : dev ? '[DEV] ' : ''
  const title = `${toSlackEmoji(event.emoji)} ${prefix}${event.title}`

  const attachment: SlackAttachment = {
    color: event.color,
    fields: buildAttachmentFields(event),
  }

  if (event.footer) {
    attachment.footer = event.footer
  }

  if (event.imageUrl) {
    attachment.image_url = event.imageUrl
  }

  return {
    text: title,
    attachments: [attachment],
  }
}

// ─── Core send function ─────────────────────────────────────────────────────

const SLACK_CHAT_POST_MESSAGE_URL = 'https://slack.com/api/chat.postMessage'

async function sendViaWebhook(
  webhookUrl: string,
  payload: SlackWebhookPayload,
  fetchImpl: FetchLike,
): Promise<NotificationSendResult> {
  try {
    const response = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      return { sent: false, reason: `http_${response.status}` }
    }
    return { sent: true }
  } catch (error) {
    return {
      sent: false,
      reason: error instanceof Error ? error.message : 'fetch_failed',
    }
  }
}

async function sendViaBotToken(
  botToken: string,
  channel: string,
  payload: SlackWebhookPayload,
  fetchImpl: FetchLike,
  threadTs?: string,
  replyBroadcast?: boolean,
): Promise<NotificationSendResult> {
  try {
    const response = await fetchImpl(SLACK_CHAT_POST_MESSAGE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Bearer ${botToken}`,
      },
      body: JSON.stringify({
        ...payload,
        channel,
        // `thread_ts` is delivery metadata, not body content: the payload —
        // title, fields, colors — stays byte-identical to a top-level post.
        ...(threadTs ? { thread_ts: threadTs } : {}),
        // reply_broadcast makes a threaded reply ALSO appear in the channel
        // (Slack's "Also send to channel" checkbox). Only meaningful with
        // thread_ts; ignored by Slack otherwise.
        ...(threadTs && replyBroadcast ? { reply_broadcast: true } : {}),
      }),
    })
    if (!response.ok) {
      return { sent: false, reason: `http_${response.status}` }
    }
    const body = await response.json()
    if (!body?.ok) {
      return { sent: false, reason: `slack_api_${body?.error ?? 'unknown'}` }
    }
    return { sent: true, ts: body?.ts }
  } catch (error) {
    return {
      sent: false,
      reason: error instanceof Error ? error.message : 'fetch_failed',
    }
  }
}

/**
 * Correct the Cost line of an ALREADY-SENT notification, in place.
 *
 * This deliberately does not rebuild the message: it takes the exact blocks
 * that were sent, edits only the cost value, and calls chat.update. The
 * notification template, layout and every other field stay byte-identical, so
 * a cost correction can never degrade or redesign the notification.
 */
export async function updateSentNotificationCost(
  ts: string,
  attachments: unknown,
  cost: number,
  env: NotificationEnv = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<NotificationSendResult> {
  const botToken = env.SLACK_BOT_TOKEN
  if (!botToken || botToken.trim().length === 0) {
    return { sent: false, reason: 'no_bot_token' }
  }
  if (!Array.isArray(attachments))
    return { sent: false, reason: 'no_attachments' }
  const channel = env.SLACK_CHANNEL?.trim() || 'C0B8F69RQCB'
  let edited = 0
  const next = attachments.map((raw) => {
    const att = raw as SlackAttachment
    if (!Array.isArray(att?.fields)) return att
    return {
      ...att,
      fields: att.fields.map((f) => {
        // the shared template renders every stat as {title: label, value}
        if (!f || f.title !== 'Cost') return f
        edited++
        return { ...f, value: `\`$${cost.toFixed(4)}\`` }
      }),
    }
  })
  if (edited === 0) return { sent: false, reason: 'no_cost_field' }
  try {
    const res = await fetchImpl('https://slack.com/api/chat.update', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${botToken.trim()}`,
      },
      body: JSON.stringify({ channel, ts, attachments: next }),
    })
    const j = (await res.json()) as {
      ok?: boolean
      ts?: string
      error?: string
    }
    if (!res.ok || !j.ok) {
      return { sent: false, reason: j.error ?? `http_${res.status}` }
    }
    return { sent: true, ts: j.ts ?? ts }
  } catch (e) {
    return { sent: false, reason: e instanceof Error ? e.message : String(e) }
  }
}

export async function sendSharedNotification(
  event: SharedNotificationEvent,
  env: NotificationEnv = process.env,
  fetchImpl: FetchLike = fetch,
  threadTs?: string,
  replyBroadcast?: boolean,
): Promise<NotificationSendResult> {
  const payload = buildPayload(event, env)

  // Prefer bot token (doesn't expire, supports rich attachments)
  const botToken = env.SLACK_BOT_TOKEN
  if (botToken && botToken.trim().length > 0) {
    const channel = env.SLACK_CHANNEL?.trim() || 'C0B8F69RQCB'

    // Guard: never let a non-production environment publish to the production
    // channel. The production channel comes from SLACK_PRODUCTION_CHANNEL
    // (injected via Infisical into dev/staging); production itself is never
    // blocked by this var.
    const productionChannel = env.SLACK_PRODUCTION_CHANNEL?.trim()
    const isProduction = env.NODE_ENV === 'production' && env.STAGING !== 'true'
    if (productionChannel && !isProduction && channel === productionChannel) {
      return {
        sent: false,
        reason: 'blocked_non_prod_to_production_channel',
      }
    }

    return sendViaBotToken(
      botToken,
      channel,
      payload,
      fetchImpl,
      threadTs,
      replyBroadcast,
    )
  }

  // Fall back to incoming webhook
  const webhookUrl = env.SLACK_WEBHOOK_URL
  if (!webhookUrl || webhookUrl.trim().length === 0) {
    return { sent: false, reason: 'no_slack_config' }
  }

  return sendViaWebhook(webhookUrl, payload, fetchImpl)
}

/**
 * Upload image bytes straight into Slack via the external-upload flow
 * (files.getUploadURLExternal → PUT bytes → files.completeUploadExternal).
 *
 * This exists for environments whose APP_BASE_URL is not publicly reachable —
 * local dev serves `/api/images/:id` on localhost, and Slack fetches
 * `image_url` attachments from ITS servers, so a localhost URL can never
 * render. Uploading the bytes lets the same screenshot appear as an image
 * inside the notification thread regardless of where the app runs.
 * Requires the bot token `files:write` scope.
 */
export async function uploadSlackImageFile(input: {
  png: Uint8Array
  filename: string
  title: string
  env?: NotificationEnv
  fetchImpl?: FetchLike
  threadTs?: string
}): Promise<NotificationSendResult> {
  const env = input.env ?? process.env
  const fetchImpl = input.fetchImpl ?? fetch
  const botToken = env.SLACK_BOT_TOKEN
  if (!botToken || botToken.trim().length === 0) {
    return { sent: false, reason: 'no_bot_token' }
  }
  const channel = env.SLACK_CHANNEL?.trim() || 'C0B8F69RQCB'
  // Slack's files.* upload endpoints reject JSON bodies — they only accept
  // application/x-www-form-urlencoded params (verified: JSON returns
  // invalid_arguments "missing required field"). chat.* endpoints accept
  // JSON, but the upload flow does not.
  const formHeaders = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Authorization: `Bearer ${botToken.trim()}`,
  }
  try {
    const step1 = await fetchImpl(
      'https://slack.com/api/files.getUploadURLExternal',
      {
        method: 'POST',
        headers: formHeaders,
        body: new URLSearchParams({
          filename: input.filename,
          length: String(input.png.byteLength),
        }),
      },
    )
    const urlRes = (await step1.json()) as {
      ok?: boolean
      upload_url?: string
      file_id?: string
      error?: string
    }
    if (!urlRes.ok || !urlRes.upload_url || !urlRes.file_id) {
      return {
        sent: false,
        reason: `upload_url_${urlRes.error ?? 'rejected'}`,
      }
    }

    const step2 = await fetchImpl(urlRes.upload_url, {
      method: 'POST',
      body: input.png.slice().buffer,
    })
    if (!step2.ok) {
      return { sent: false, reason: `upload_bytes_${step2.status}` }
    }

    const step3 = await fetchImpl(
      'https://slack.com/api/files.completeUploadExternal',
      {
        method: 'POST',
        headers: formHeaders,
        body: new URLSearchParams({
          files: JSON.stringify([{ id: urlRes.file_id, title: input.title }]),
          channel_id: channel,
          ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
        }),
      },
    )
    const doneRes = (await step3.json()) as { ok?: boolean; error?: string }
    if (!doneRes.ok) {
      return {
        sent: false,
        reason: `upload_complete_${doneRes.error ?? 'rejected'}`,
      }
    }
    return { sent: true }
  } catch (error) {
    return {
      sent: false,
      reason: error instanceof Error ? error.message : 'upload_failed',
    }
  }
}

// ─── Shared helpers ─────────────────────────────────────────────────────────

/**
 * Extract the clean subject (e.g. `user_abc123`) from a Clerk tokenIdentifier.
 * Convex `getUserId` returns `tokenIdentifier ?? subject`, and the
 * tokenIdentifier is `issuer|subject` (e.g.
 * `https://foo.clerk.accounts.dev|user_abc123`). For human-readable Slack
 * notifications we want just the subject part.
 */
function cleanUserId(userId: string): string {
  const pipeIndex = userId.lastIndexOf('|')
  if (pipeIndex === -1) return userId
  const subject = userId.slice(pipeIndex + 1)
  return subject.trim() || userId
}

/**
 * Format a user as "Name email (userId)".
 * Falls back to just userId if name/email are missing.
 */
export function formatUser(args: {
  userId?: string
  userName?: string
  userEmail?: string
}): string {
  const { userId, userName, userEmail } = args
  if (!userId && !userName && !userEmail) return '_Anonymous_'

  const parts: string[] = []
  if (userName && userName.trim()) parts.push(`*${userName}*`)
  // Make the email a clickable mailto: link so an operator can contact the
  // user directly from the Slack notification — one click to open a draft.
  if (userEmail && userEmail.trim()) {
    parts.push(`<mailto:${userEmail}|${userEmail}>`)
  }
  if (userId && userId.trim()) parts.push(`(\`${cleanUserId(userId)}\`)`)
  return parts.length > 0 ? parts.join(' ') : '_Unknown_'
}

const normalizeSlackSingleLine = (value: string): string =>
  value.replace(/[\r\n\u2028\u2029]+/g, ' ↵ ').replaceAll('\t', ' ')

const escapeSlackInlineCode = (value: string): string =>
  normalizeSlackSingleLine(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('`', '｀')

/**
 * Returns a URL safe to place inside a Slack `<url|label>` link, or null.
 *
 * `/api/errors/report` is an unauthenticated endpoint, so `logrocketUrl` is
 * attacker-controlled: interpolating it raw let anyone plant an arbitrary
 * clickable link in the on-call channel. `escapeSlackInlineCode` is the wrong
 * tool here — it would mangle legitimate query strings — so instead we accept
 * only https LogRocket URLs and reject anything containing Slack's link
 * delimiters.
 */
const safeSlackLinkUrl = (value: string | undefined): string | null => {
  if (!value) return null
  if (/[<>|\s]/.test(value)) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  const host = parsed.hostname.toLowerCase()
  if (host !== 'logrocket.com' && !host.endsWith('.logrocket.com')) return null
  return parsed.href
}

const escapeSlackMrkdwn = (value: string): string =>
  escapeSlackInlineCode(value)
    .replaceAll('*', '＊')
    .replaceAll('_', '＿')
    .replaceAll('~', '～')

// ─── Event builders ─────────────────────────────────────────────────────────

export function paywallTriggeredEvent(args: {
  userId?: string
  userName?: string
  userEmail?: string
  sessionId: string
  entitlement: string
  reason: string
}): SharedNotificationEvent {
  return {
    emoji: '⚠️',
    title: 'Paywall Triggered',
    color: SLACK_COLORS.CONFIG_AMBER,
    fields: [
      { label: 'Session', value: `\`${args.sessionId}\`` },
      { label: 'Entitlement', value: `\`${args.entitlement}\`` },
      { label: 'User', value: formatUser(args) },
      { label: 'Reason', value: args.reason },
    ],
    footer: 'Ship Fast • Paywall',
  }
}

export function inviteSentEvent(args: {
  referrerUserId: string
  referrerUserName?: string
  referrerUserEmail?: string
  code: string
}): SharedNotificationEvent {
  return {
    emoji: '📨',
    title: 'Referral Invite Created',
    color: SLACK_COLORS.LIFECYCLE_PURPLE,
    fields: [
      {
        label: 'Referrer',
        value: formatUser({
          userId: args.referrerUserId,
          userName: args.referrerUserName,
          userEmail: args.referrerUserEmail,
        }),
      },
      { label: 'Code', value: `\`${args.code}\`` },
    ],
    footer: 'Ship Fast • Referrals',
  }
}

export function inviteeJoinedEvent(args: {
  referredUserId: string
  referredUserName?: string
  referredUserEmail?: string
  referrerUserId: string
  referrerUserName?: string
  referrerUserEmail?: string
  code: string
}): SharedNotificationEvent {
  return {
    emoji: '🤝',
    title: 'Referral Joined',
    color: SLACK_COLORS.SUCCESS_GREEN,
    fields: [
      {
        label: 'New User',
        value: formatUser({
          userId: args.referredUserId,
          userName: args.referredUserName,
          userEmail: args.referredUserEmail,
        }),
      },
      {
        label: 'Referrer',
        value: formatUser({
          userId: args.referrerUserId,
          userName: args.referrerUserName,
          userEmail: args.referrerUserEmail,
        }),
      },
      { label: 'Code', value: `\`${args.code}\`` },
    ],
    footer: 'Ship Fast • Referrals',
  }
}

export function userRegisteredEvent(args: {
  userId: string
  userName?: string
  userEmail?: string
  ipHash?: string
}): SharedNotificationEvent {
  return {
    emoji: '👋',
    title: 'New User Registered',
    color: SLACK_COLORS.SUCCESS_GREEN,
    fields: [
      { label: 'User', value: formatUser(args) },
      ...(args.userName && args.userName.trim()
        ? [{ label: 'Full Name', value: args.userName }]
        : []),
      ...(args.userEmail && args.userEmail.trim()
        ? [
            {
              label: 'Email',
              value: `<mailto:${args.userEmail}|${args.userEmail}>`,
            },
          ]
        : []),
      ...(args.ipHash
        ? [{ label: 'IP Hash', value: `\`${args.ipHash.slice(0, 16)}…\`` }]
        : []),
    ],
    footer: 'Ship Fast • User Registration',
  }
}

export function paymentDoneEvent(args: {
  provider: string
  userId: string
  userName?: string
  userEmail?: string
  type: 'subscription' | 'credit_pack'
  planId?: string
  credits?: number
  amount?: number
  currency?: string
}): SharedNotificationEvent {
  const amountStr =
    args.amount !== undefined && args.currency
      ? `${(args.amount / 100).toFixed(2)} ${args.currency.toUpperCase()}`
      : undefined
  return {
    emoji: '💰',
    title: 'Payment Completed',
    color: SLACK_COLORS.SUCCESS_GREEN,
    fields: [
      { label: 'Provider', value: `\`${args.provider}\`` },
      { label: 'User', value: formatUser(args) },
      { label: 'Type', value: `\`${args.type}\`` },
      ...(args.planId ? [{ label: 'Plan', value: `\`${args.planId}\`` }] : []),
      ...(args.credits
        ? [{ label: 'Credits', value: String(args.credits) }]
        : []),
      ...(amountStr ? [{ label: 'Amount', value: amountStr }] : []),
    ],
    footer: 'Ship Fast • Payment',
  }
}

export function generationDoneEvent(args: {
  sessionId: string
  userId?: string
  userName?: string
  userEmail?: string
  ipHash?: string
  elapsedMs?: number
  provider?: string
  prompt?: string
  publicUrl?: string
  privateUrl?: string
  imageUrl?: string
  language?: string
  cost?: number
  model?: string
  sarvamConsumption?: string
}): SharedNotificationEvent {
  const owner = args.userId
    ? formatUser(args)
    : args.ipHash
      ? `IP \`${args.ipHash.slice(0, 16)}…\``
      : '_Unknown_'
  const elapsedStr =
    args.elapsedMs !== undefined
      ? `\`${(args.elapsedMs / 1000).toFixed(1)}s\``
      : undefined
  const promptStr = args.prompt
    ? args.prompt.length > 500
      ? `\`${args.prompt.slice(0, 500)}…\``
      : `\`${args.prompt}\``
    : undefined
  const costStr =
    args.cost !== undefined ? `\`$${args.cost.toFixed(4)}\`` : undefined
  return {
    emoji: '🎉',
    title: 'Generation Completed',
    color: SLACK_COLORS.SHIP_BLUE,
    fields: [
      ...(promptStr ? [{ label: 'Prompt', value: promptStr }] : []),
      ...(elapsedStr ? [{ label: 'Elapsed', value: elapsedStr }] : []),
      ...(costStr ? [{ label: 'Cost', value: costStr }] : []),
      ...(args.publicUrl
        ? [{ label: 'Public Link', value: args.publicUrl }]
        : []),
      ...(args.privateUrl
        ? [{ label: 'Private Link', value: args.privateUrl }]
        : []),
      ...(args.language
        ? [{ label: 'Language', value: `\`${args.language}\`` }]
        : []),
      { label: 'Session', value: `\`${args.sessionId}\`` },
      { label: 'Owner', value: owner },
      ...(args.provider
        ? [{ label: 'Provider', value: `\`${args.provider}\`` }]
        : []),
      ...(args.model ? [{ label: 'Model', value: `\`${args.model}\`` }] : []),
      ...(args.sarvamConsumption
        ? [{ label: 'Sarvam Usage', value: args.sarvamConsumption }]
        : []),
    ],
    footer: 'Ship Fast • Generation',
    imageUrl: args.imageUrl,
    imageAlt: args.imageUrl
      ? `Preview of ${args.prompt?.slice(0, 80) ?? 'generated site'}`
      : undefined,
  }
}

/**
 * Thread reply on a "Generation Completed" notification carrying the vision
 * judge's verdict. Follows the same field/payload shape as every other
 * notification — only the thread target (delivery metadata) differs.
 */
export function llmVisionJudgeEvent(args: {
  sessionId: string
  provider: string
  model: string
  score: number
  findings: { directive: string; verdict: string; detail: string }[]
  suggestion: string
  costUsd?: number | null
}): SharedNotificationEvent {
  const topFindings = args.findings
    .filter((f) => f.verdict !== 'pass')
    .slice(0, 3)
    .map((f) => `• [${f.verdict.toUpperCase()}] ${f.directive} — ${f.detail}`)
    .join('\n')
  const findingField =
    topFindings.length > 0
      ? topFindings
      : 'All checked directives passed — no fixes to suggest.'
  const suggestion =
    args.suggestion.length > 400
      ? `${args.suggestion.slice(0, 400)}…`
      : args.suggestion
  const costStr =
    args.costUsd !== null && args.costUsd !== undefined
      ? `\`$${args.costUsd.toFixed(6)}\``
      : '`unpriced (no catalog row)`'
  return {
    emoji: '🔍',
    title: `LLM Vision Judge — ${args.score.toFixed(1)}/10`,
    color:
      args.score >= 7
        ? SLACK_COLORS.SUCCESS_GREEN
        : args.score >= 4
          ? SLACK_COLORS.CONFIG_AMBER
          : SLACK_COLORS.BLOCKER_RED,
    fields: [
      { label: 'Model', value: `\`${args.provider}/${args.model}\`` },
      { label: 'Score', value: `\`${args.score.toFixed(1)}/10\`` },
      { label: 'Cost', value: costStr },
      { label: 'Findings', value: findingField },
      ...(suggestion
        ? [{ label: 'Prompt suggestion', value: suggestion }]
        : []),
      { label: 'Session', value: `\`${args.sessionId}\`` },
    ],
    footer: 'Ship Fast • LLM Vision Judge',
  }
}

export function generationFailedEvent(args: {
  sessionId: string
  userId?: string
  userName?: string
  userEmail?: string
  ipHash?: string
  error: string
  elapsedMs?: number
  prompt?: string
  publicUrl?: string
  privateUrl?: string
}): SharedNotificationEvent {
  const owner = args.userId
    ? formatUser(args)
    : args.ipHash
      ? `IP \`${args.ipHash.slice(0, 16)}…\``
      : '_Anonymous_'
  const elapsedStr =
    args.elapsedMs !== undefined
      ? `\`${(args.elapsedMs / 1000).toFixed(1)}s\``
      : undefined
  const promptStr = args.prompt
    ? args.prompt.length > 500
      ? `\`${args.prompt.slice(0, 500)}…\``
      : `\`${args.prompt}\``
    : undefined
  return {
    emoji: '⛔',
    title: 'Generation Failed',
    color: SLACK_COLORS.BLOCKER_RED,
    fields: [
      { label: 'Session', value: `\`${args.sessionId}\`` },
      { label: 'Owner', value: owner },
      ...(args.publicUrl
        ? [{ label: 'Public Link', value: args.publicUrl }]
        : []),
      ...(args.privateUrl
        ? [{ label: 'Private Link', value: args.privateUrl }]
        : []),
      { label: 'Error', value: args.error },
      ...(elapsedStr ? [{ label: 'Elapsed', value: elapsedStr }] : []),
      ...(promptStr ? [{ label: 'Prompt', value: promptStr }] : []),
    ],
    footer: 'Ship Fast • Generation',
  }
}

export const contentModerationBlockedEvent = (args: {
  flagId: string
  category: string
  surface: string
  matchedField: string
  ruleId?: string
  decisionSource: 'deterministic' | 'semantic'
  classifierModel?: string
  userId?: string
  userName?: string
  userEmail?: string
  anonymousClientIdHash?: string
  clientIpHash?: string
  sessionId?: string
}): SharedNotificationEvent => {
  const owner = args.userId
    ? {
        label: 'User',
        value: formatUser({
          userId: escapeSlackInlineCode(args.userId),
          userName: args.userName
            ? escapeSlackMrkdwn(args.userName)
            : undefined,
          userEmail: args.userEmail
            ? escapeSlackMrkdwn(args.userEmail)
            : undefined,
        }),
      }
    : {
        label: 'Anonymous',
        value: args.anonymousClientIdHash
          ? `\`${escapeSlackInlineCode(args.anonymousClientIdHash)}\``
          : '_Anonymous_',
      }
  return {
    emoji: '🛑',
    title: 'Harmful Prompt Blocked',
    color: SLACK_COLORS.BLOCKER_RED,
    fields: [
      {
        label: 'Flag ID',
        value: `\`${escapeSlackInlineCode(args.flagId)}\``,
      },
      {
        label: 'Category',
        value: `\`${escapeSlackInlineCode(args.category)}\``,
      },
      {
        label: 'Surface',
        value: `\`${escapeSlackInlineCode(args.surface)}\``,
      },
      {
        label: 'Matched Field',
        value: `\`${escapeSlackInlineCode(args.matchedField)}\``,
      },
      ...(args.ruleId
        ? [
            {
              label: 'Rule',
              value: `\`${escapeSlackInlineCode(args.ruleId)}\``,
            },
          ]
        : []),
      {
        label: 'Source',
        value: `\`${args.decisionSource}\``,
      },
      ...(args.classifierModel
        ? [
            {
              label: 'Model',
              value: `\`${escapeSlackInlineCode(args.classifierModel)}\``,
            },
          ]
        : []),
      owner,
      ...(args.clientIpHash
        ? [
            {
              label: 'IP Hash',
              value: `\`${escapeSlackInlineCode(args.clientIpHash)}\``,
            },
          ]
        : []),
      ...(args.sessionId
        ? [
            {
              label: 'Session',
              value: `\`${escapeSlackInlineCode(args.sessionId)}\``,
            },
          ]
        : []),
    ],
    footer: 'Ship Fast • Content Moderation',
  }
}

export function subscriptionCancelledEvent(args: {
  userId: string
  userName?: string
  userEmail?: string
  provider: string
  planId?: string
}): SharedNotificationEvent {
  return {
    emoji: '❌',
    title: 'Subscription Cancelled',
    color: SLACK_COLORS.BLOCKER_RED,
    fields: [
      { label: 'User', value: formatUser(args) },
      { label: 'Provider', value: `\`${args.provider}\`` },
      ...(args.planId ? [{ label: 'Plan', value: `\`${args.planId}\`` }] : []),
    ],
    footer: 'Ship Fast • Billing',
  }
}

export function referralRewardUnlockedEvent(args: {
  userId: string
  userName?: string
  userEmail?: string
  qualifiedCount: number
  threshold: number
}): SharedNotificationEvent {
  return {
    emoji: '🎁',
    title: 'Referral Reward Unlocked!',
    color: SLACK_COLORS.LIFECYCLE_PURPLE,
    fields: [
      { label: 'User', value: formatUser(args) },
      { label: 'Qualified', value: String(args.qualifiedCount) },
      { label: 'Threshold', value: String(args.threshold) },
    ],
    footer: 'Ship Fast • Referrals',
  }
}

export function exportCompletedEvent(args: {
  userId?: string
  userName?: string
  userEmail?: string
  sessionId: string
  target: string
  ipHash?: string
}): SharedNotificationEvent {
  const owner = args.userId
    ? formatUser(args)
    : args.ipHash
      ? `IP \`${args.ipHash.slice(0, 16)}…\``
      : '_Anonymous_'
  return {
    emoji: '📦',
    title: 'Export Completed',
    color: SLACK_COLORS.COMPLETE_SLATE,
    fields: [
      { label: 'Session', value: `\`${args.sessionId}\`` },
      { label: 'Target', value: `\`${args.target}\`` },
      { label: 'Owner', value: owner },
    ],
    footer: 'Ship Fast • Exports',
  }
}

/**
 * Client-side error caught by the global window error handler, unhandled
 * rejection handler, or React ErrorBoundary. Reported to Slack in real-time
 * alongside the LogRocket session replay so the team can triage without
 * monitoring the LogRocket dashboard (free tier has no native Slack alerts).
 */
export function clientErrorEvent(args: {
  source: 'window-error' | 'unhandled-rejection' | 'error-boundary'
  message: string
  stack?: string
  url?: string
  browser?: string
  os?: string
  logrocketUrl?: string
  userId?: string
  userName?: string
  userEmail?: string
}): SharedNotificationEvent {
  const owner = args.userId ? formatUser(args) : '_Anonymous_'
  const sourceLabel = {
    'window-error': 'Window error',
    'unhandled-rejection': 'Unhandled rejection',
    'error-boundary': 'React ErrorBoundary',
  }[args.source]
  const stackStr = args.stack
    ? `\`\`\`${args.stack.slice(0, 800)}\`\`\``
    : undefined
  return {
    emoji: '🐛',
    title: `Client Error — ${sourceLabel}`,
    color: SLACK_COLORS.BLOCKER_RED,
    fields: [
      { label: 'Error', value: normalizeSlackSingleLine(args.message) },
      { label: 'Page', value: args.url ?? '_unknown_' },
      { label: 'User', value: owner },
      ...(args.browser ? [{ label: 'Browser', value: args.browser }] : []),
      ...(args.os ? [{ label: 'OS', value: args.os }] : []),
      ...(safeSlackLinkUrl(args.logrocketUrl)
        ? [
            {
              label: 'LogRocket',
              value: `<${safeSlackLinkUrl(args.logrocketUrl)}|Watch session>`,
            },
          ]
        : []),
      ...(stackStr ? [{ label: 'Stack', value: stackStr }] : []),
    ],
    footer: 'Ship Fast • Client Errors',
  }
}
