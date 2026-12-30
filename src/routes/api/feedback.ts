import { createFileRoute } from '@tanstack/react-router'

import {
  appendEntry,
  readEntries,
  type FeedbackEntry,
} from '@/features/notifications/server/feedback-storage'
import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'
import { readBoundedJson } from '@/lib/bounded-body'
import { checkRateLimit, feedbackHits } from '@/lib/rate-limit'
import { getClientIp, hashClientIp } from '@/lib/client-ip'
import { isAllowedAppOrigin } from '@/shared/http/cors'
import { submitFeedbackRating } from '@/features/notifications/server/feedback-synthesis'
import type { Id } from '../../../convex/_generated/dataModel'

/**
 * Engine feedback log (`.forge/engine-feedback.json`).
 *
 * GET returns EVERY submission — other people's prompts, session ids and
 * rendered preview HTML — so it is not public data. It is readable only from a
 * development build (where the log is the local operator's own file) or by an
 * authenticated admin; everyone else gets a stealth 404 so a probe cannot even
 * confirm the log exists.
 *
 * POST is deliberately still open to the app's own pages so ordinary users can
 * rate a generation, but it is bounded on every axis that used to be
 * unbounded: same-origin only, size-capped body, per-IP rate limit, and
 * per-field length caps. The storage layer rewrites the entire JSON file on
 * every append (read-all → stringify-all → write-all), so N submissions cost
 * O(N²) I/O — the rate limit is what keeps that from being a denial-of-service
 * primitive.
 */

const MAX_FEEDBACK_BYTES = 512_000
const MAX_TEXT_CHARS = 4_000
const MAX_PREVIEW_HTML_CHARS = 400_000
const MAX_SUBMISSIONS_PER_WINDOW = 10

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...init?.headers,
    },
  })

const notFound = () => new Response('Not Found', { status: 404 })

const bearerToken = (request: Request): string | undefined => {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || undefined
}

const isReadAuthorized = async (request: Request): Promise<boolean> => {
  if (process.env.NODE_ENV === 'development') return true
  const token = bearerToken(request)
  if (token === undefined) return false
  const identity = await verifyClerkJwtAndGetAdminIdentity(token)
  return identity?.isAdmin === true
}

const cappedString = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : ''

const parseRating = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const rounded = Math.round(value)
  return rounded >= 0 && rounded <= 10 ? rounded : undefined
}

export const Route = createFileRoute('/api/feedback')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        if (!(await isReadAuthorized(request))) return notFound()
        const entries = await readEntries()
        return json(entries)
      },
      POST: async ({ request }: { request: Request }) => {
        if (request.headers.has('origin') && !isAllowedAppOrigin(request)) {
          return json({ error: 'Origin is not allowed.' }, { status: 403 })
        }

        const ipHash = hashClientIp(getClientIp(request))
        if (!checkRateLimit(ipHash, feedbackHits, MAX_SUBMISSIONS_PER_WINDOW)) {
          return json(
            { error: 'Too many submissions. Please wait a few minutes.' },
            { status: 429 },
          )
        }

        const parsed = await readBoundedJson(request, MAX_FEEDBACK_BYTES)
        if (!parsed.ok) {
          return parsed.reason === 'too_large'
            ? json({ error: 'Feedback is too large.' }, { status: 413 })
            : json({ error: 'Invalid JSON body.' }, { status: 400 })
        }
        if (
          parsed.value === null ||
          typeof parsed.value !== 'object' ||
          Array.isArray(parsed.value)
        ) {
          return json({ error: 'Invalid JSON body.' }, { status: 400 })
        }

        const body = parsed.value as Record<string, unknown>
        const rating = parseRating(body.rating)
        if (rating === undefined) {
          return json(
            { error: 'rating must be a number between 0 and 10.' },
            { status: 400 },
          )
        }

        // Rebuilt field by field rather than spread: the stored shape is fixed,
        // so an unexpected key can never reach the on-disk log.
        const entry: FeedbackEntry = {
          prompt: cappedString(body.prompt, MAX_TEXT_CHARS),
          sessionId: cappedString(body.sessionId, 256),
          rating,
          rationale: cappedString(body.rationale, MAX_TEXT_CHARS),
          previewHtml: cappedString(body.previewHtml, MAX_PREVIEW_HTML_CHARS),
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
        }
        await appendEntry(entry)

        const anonymousOwnerSecret =
          typeof body.anonymousOwnerSecret === 'string'
            ? body.anonymousOwnerSecret.slice(0, 256)
            : undefined
        const learning = entry.sessionId
          ? await submitFeedbackRating({
              sessionId: entry.sessionId as Id<'sessions'>,
              rating: entry.rating,
              rationale: entry.rationale,
              anonymousOwnerSecret,
              bearerToken: bearerToken(request),
            })
          : { status: 'not_eligible' as const }

        if (learning.status === 'unavailable') {
          console.warn('[feedback] Engine learning intake unavailable')
        }

        return json(
          { ...entry, learningStatus: learning.status },
          { status: 201 },
        )
      },
    },
  },
})
