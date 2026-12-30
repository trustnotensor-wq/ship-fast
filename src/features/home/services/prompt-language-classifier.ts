import { useEffect, useRef, useState } from 'react'

import { isSubmittablePrompt } from '@/lib/home/prompt-admission'

export interface PromptLanguageCandidate {
  code: string
  probability: number
}

export interface PromptClassification {
  code: string
  name: string
  confidence: number
  /** The model's judgement that the text is an intelligible build request. */
  coherent: boolean
  /** The model's probability that the user has finished writing this prompt. */
  completion: {
    confidence: number
  }
  /**
   * Every catalog language with its Jev-reported probability for this prompt,
   * sorted highest first. Older cached responses (or a degraded classifier)
   * may omit this — treat a missing/empty array as "no distribution to judge
   * relevance by", never as "no language is relevant".
   */
  candidates: PromptLanguageCandidate[]
}

function isConfidence(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  )
}

function isPromptLanguageCandidate(
  value: unknown,
): value is PromptLanguageCandidate {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.code === 'string' &&
    candidate.code.trim().length > 0 &&
    isConfidence(candidate.probability)
  )
}

/**
 * Parses the wire payload into a `PromptClassification`, or `null` when the
 * required fields are missing or malformed.
 *
 * `candidates` is normalized to `[]` rather than required: a cached response
 * written before this field existed, or a degraded classifier response,
 * must not fail the whole verdict over a field callers already treat as
 * optional-in-effect.
 */
function parsePromptClassification(
  value: unknown,
): PromptClassification | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>
  const completion = candidate.completion
  const isValid =
    typeof candidate.code === 'string' &&
    candidate.code.trim().length > 0 &&
    typeof candidate.name === 'string' &&
    candidate.name.trim().length > 0 &&
    isConfidence(candidate.confidence) &&
    typeof candidate.coherent === 'boolean' &&
    typeof completion === 'object' &&
    completion !== null &&
    isConfidence((completion as Record<string, unknown>).confidence)
  if (!isValid) return null

  const rawCandidates = candidate.candidates
  const candidates = Array.isArray(rawCandidates)
    ? rawCandidates.filter(isPromptLanguageCandidate)
    : []

  return {
    code: candidate.code as string,
    name: candidate.name as string,
    confidence: candidate.confidence as number,
    coherent: candidate.coherent as boolean,
    completion: completion as { confidence: number },
    candidates,
  }
}

/**
 * Fetches the combined language + coherence + completion verdict.
 *
 * Errors and aborts are thrown rather than turned into a resolved `null`: an
 * aborted request must not look like an answer, and a failed one must not look
 * like a clean bill of health.
 */
export async function classifyPrompt(
  prompt: string,
  signal?: AbortSignal,
): Promise<PromptClassification> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  const response = await fetch('/api/prompt-language', {
    body: JSON.stringify({ prompt }),
    headers,
    method: 'POST',
    signal,
  })
  if (!response.ok) {
    throw new Error(`prompt-language responded ${response.status}`)
  }
  const classification = parsePromptClassification(await response.json())
  if (!classification) {
    throw new Error('prompt-language returned an unrecognised payload')
  }
  return classification
}

/**
 * Minimum pause between classification requests, in milliseconds.
 *
 * The first request fires immediately (leading edge) so the language picker
 * reacts without perceptible delay. Subsequent keystrokes within this window
 * are coalesced into a single trailing request once the user stops typing, so
 * a long prompt does not produce one network call per character and exhaust
 * the server-side rate limit.
 *
 * Set to 2_000 to match the server limit of 30 requests per 60 seconds
 * (60_000 / 30 = 2_000). A lower value would allow the client to exceed the
 * server's rate limit, causing 429s that silently swallow the language picker.
 */
const CLASSIFY_THROTTLE_MS = 2_000

/**
 * The model's verdict on the text currently in the textarea, or `null` when
 * there isn't one.
 *
 * One effect owns the whole lifecycle. The first request for a typing burst
 * fires immediately; further keystrokes within `CLASSIFY_THROTTLE_MS` are
 * deferred to a single trailing request once typing pauses. The previous
 * request is aborted on every keystroke, so the current text is always the
 * only classification allowed to settle.
 *
 * `null` is deliberately the single "no answer" value. Typing, waiting on the
 * throttle, waiting on the request, and the classifier being down are all
 * indistinguishable to callers, because in every one of those cases the only
 * thing established about the current text is nothing.
 */
export function usePromptClassification(
  prompt: string,
): PromptClassification | null {
  const trimmed = prompt.trim()
  const [classification, setClassification] =
    useState<PromptClassification | null>(null)

  const lastFireRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    // Anything already known describes text the user has edited away from.
    setClassification(null)
    if (!isSubmittablePrompt(trimmed)) return

    const fire = () => {
      controllerRef.current = new AbortController()
      const controller = controllerRef.current
      lastFireRef.current = Date.now()
      classifyPrompt(trimmed, controller.signal)
        .then(setClassification)
        .catch(() => {
          // Aborted, offline, or the classifier is down. There is no verdict,
          // which is exactly what `null` already says; `sessions/create`
          // runs moderation server-side and remains the authority.
        })
    }

    const elapsed = Date.now() - lastFireRef.current
    if (elapsed >= CLASSIFY_THROTTLE_MS) {
      fire()
    } else {
      timerRef.current = setTimeout(fire, CLASSIFY_THROTTLE_MS - elapsed)
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [trimmed])

  return classification
}
