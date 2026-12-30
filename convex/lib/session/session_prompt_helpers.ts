import { ConvexError } from 'convex/values'

export const MAX_PROMPT_LENGTH = 5000

const genericPromptWords = new Set([
  'website',
  'site',
  'page',
  'landing',
  'app',
  'make',
  'build',
  'create',
  'generate',
  'nice',
  'good',
  'cool',
])

const keyboardMashPatterns = new Set([
  'asdf',
  'jkl',
  'jkl;',
  'asdfgh',
  'asdfghjkl',
  'asdfjkl',
  'qwerty',
  'qwertz',
  'azerty',
  'zxcv',
  'zxcvbn',
  'zxcvbnm',
  'qwertyuiop',
  'poiuytrewq',
  'lkjhgfdsa',
  'mnbvcxz',
  'hjkl',
  'ghjkl',
  'fghjkl',
  'dfghjkl',
  '123456',
  '12345678',
  '123456789',
  '111111',
  '000000',
])

const keyboardMashSequences = [
  'asdf',
  'jkl',
  'qwerty',
  'zxcv',
  'asdfgh',
  'hjkl',
  'ghjkl',
]

export function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/**
 * Canonical, lossless normalization of a prompt + language pair.
 *
 * This value still contains the user's prompt text and must never be persisted,
 * logged, or emitted. It exists only as the deterministic input to
 * {@link promptCacheDigest}. Persist the digest instead.
 */
export function normalizePromptCacheKey(
  prompt: string,
  preferredLanguage = 'en',
): string {
  return `${normalizeSpaces(preferredLanguage).toLowerCase() || 'en'}:${normalizeSpaces(
    prompt,
  )
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}\p{N}]+/gu, ' ')
    .trim()}`
}

/**
 * Version tag on every stored prompt-cache key.
 *
 * It makes the digest scheme upgradable without a destructive migration: rows
 * written under an older version simply stop matching and age out, and a read
 * can tell at a glance which scheme produced a row.
 */
export const PROMPT_CACHE_KEY_VERSION = 'v1'

const promptCacheEncoder = new TextEncoder()

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Versioned, non-reversible cache key for a prompt + language pair.
 *
 * The previous key embedded the normalized prompt verbatim, so every cached
 * plan row — and every index entry, log line, and metric derived from it —
 * carried the user's raw brief. A SHA-256 digest preserves the only property
 * the cache needs (identical prompts collide, different prompts do not) while
 * making the stored value non-reversible.
 */
export async function promptCacheDigest(
  prompt: string,
  preferredLanguage = 'en',
): Promise<string> {
  const normalized = normalizePromptCacheKey(prompt, preferredLanguage)
  const digest = await crypto.subtle.digest(
    'SHA-256',
    promptCacheEncoder.encode(normalized),
  )
  return `${PROMPT_CACHE_KEY_VERSION}:${toHex(digest)}`
}

/** True when a stored key is a raw-prompt key from before the digest scheme. */
export function isLegacyPromptCacheKey(key: string): boolean {
  return !key.startsWith(`${PROMPT_CACHE_KEY_VERSION}:`)
}

/**
 * Bounded, script-aware gibberish admission.
 *
 * There is deliberately **no generic minimum-length rejection**: a substantive
 * brief can be very short in a dense script (`咖啡店`, `متجر`, `दुकान`), and a
 * character-count floor silently rejects those users while doing nothing about
 * a long keyboard mash. Every signal below is therefore a property of the
 * *content* — letter density, character variety, generic-word-only, keyboard
 * runs — never of the length alone.
 *
 * Density counts `\p{M}` alongside `\p{L}` so abugidas and scripts with heavy
 * combining-mark use (Devanagari, Thai, Arabic vowel points) are not penalised
 * for marks that carry meaning.
 */
export function isLikelyGibberishPrompt(prompt: string): boolean {
  const text = normalizeSpaces(prompt)
  if (text.length === 0) return true
  const letters = (text.match(/[\p{L}\p{M}]/gu) ?? []).length
  const alnum = (text.match(/[\p{L}\p{N}]/gu) ?? []).length
  if (alnum === 0 || letters / Math.max(1, text.length) < 0.35) return true

  // Character-variety signals. A brief built from one or two distinct letters
  // carries no description regardless of how long it is, and this catches the
  // short repeats (`aaa`, `ццц`) that the old length floor caught by accident.
  const letterChars = text.toLowerCase().match(/[\p{L}]/gu) ?? []
  const distinctLetters = new Set(letterChars).size
  if (letterChars.length >= 3 && distinctLetters === 1) return true
  // An absolute distinct count, not a ratio: natural language draws on a
  // bounded alphabet, so `distinct / total` falls naturally as a real brief
  // gets longer and would reject ordinary sentences. Genuine low-variety input
  // (`abababab`) stays at two or three distinct letters no matter its length.
  if (letterChars.length >= 8 && distinctLetters <= 3) return true

  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []
  // `tokens.length >= 1` matters: scripts written in single-character words
  // (`私 の 店`) produce no two-character tokens at all, and an empty array
  // vacuously satisfies `every`, which would reject a valid brief.
  // Only reject a SINGLE generic word ("website", "app") as gibberish —
  // two generic words ("make website", "build app") is vague but valid
  // intent that the model can expand on.
  if (tokens.length === 1 && genericPromptWords.has(tokens[0])) return true

  // Detect keyboard-mashing patterns (e.g. "asdf jkl", "qwerty zxcv")
  if (
    tokens.length > 0 &&
    tokens.every((token) => keyboardMashPatterns.has(token))
  )
    return true

  const lower = text.toLowerCase()
  if (keyboardMashSequences.some((seq) => lower.includes(seq))) {
    if (text.length <= 24) return true
    if (
      tokens.length > 0 &&
      tokens.every((token) => keyboardMashPatterns.has(token))
    )
      return true
  }

  const collapsed = lower.replace(/[^a-z]/g, '')
  return collapsed.length >= 8 && /(.)\1{5,}/.test(collapsed)
}

export function normalizeOptionalHttpsUrl(
  value: string | undefined,
  label: string,
): string | undefined {
  const raw = value?.trim()
  if (!raw) return undefined
  try {
    const upgraded = raw.replace(/^http:\/\//i, 'https://')
    const parsed = new URL(upgraded)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    throw new ConvexError({
      code: 'INVALID_DESIGN_REFERENCE',
      message: `${label} must be a valid HTTPS URL.`,
    })
  }
}

export function createFingerprint(values: string[]): string | undefined {
  const input = values.filter(Boolean).join('\n')
  if (!input) return undefined
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function assertPrompt(prompt: string): void {
  prompt.trim().length > 0 ||
    (() => {
      throw new ConvexError({
        code: 'INVALID_PROMPT',
        message: 'Prompt is required',
      })
    })()

  prompt.length <= MAX_PROMPT_LENGTH ||
    (() => {
      throw new ConvexError({
        code: 'PROMPT_TOO_LONG',
        message: `Prompt must be under ${MAX_PROMPT_LENGTH} characters`,
      })
    })()

  !isLikelyGibberishPrompt(prompt) ||
    (() => {
      throw new ConvexError({
        code: 'GIBBERISH_PROMPT',
        message: 'Describe a real website before generating',
      })
    })()
  // Harmfulness is not judged here. It is decided semantically at the request
  // boundary by `enforceUserInputModeration`, which blocks when the classifier
  // is unavailable rather than falling through.
}
