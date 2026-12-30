export const generationLaunchStoragePrefix = 'ship-fast:generation-launch:'
const generationLaunchTimestampSuffix = ':started-at'
const generationLaunchPromptSuffix = ':prompt'
// This one-shot marker only survives admission → dashboard mount. Existing
// sites must not replay the launch after the product's 30-second window.
const generationLaunchMaxAgeMs = 30_000

export type GenerationLaunchStorage = Pick<
  Storage,
  'getItem' | 'removeItem' | 'setItem'
>

export function getGenerationLaunchStorageKey(sessionId: string): string {
  return `${generationLaunchStoragePrefix}${sessionId}`
}

const getGenerationLaunchTimestampStorageKey = (sessionId: string): string =>
  `${getGenerationLaunchStorageKey(sessionId)}${generationLaunchTimestampSuffix}`

const getGenerationLaunchPromptStorageKey = (sessionId: string): string =>
  `${getGenerationLaunchStorageKey(sessionId)}${generationLaunchPromptSuffix}`

export function rememberGenerationLaunchHandoff(
  storage: Pick<Storage, 'setItem'>,
  sessionId: string,
  prompt?: string,
): void {
  storage.setItem(getGenerationLaunchStorageKey(sessionId), '1')
  storage.setItem(
    getGenerationLaunchTimestampStorageKey(sessionId),
    String(Date.now()),
  )
  // Cache the prompt text so the loading screen can render it synchronously
  // before the Convex generationView query resolves. The user typed it on the
  // previous screen — there is no reason to wait for a round-trip to show it.
  if (typeof prompt === 'string' && prompt.length > 0) {
    storage.setItem(getGenerationLaunchPromptStorageKey(sessionId), prompt)
  }
}

/**
 * Reads the one-shot launch marker without consuming it. The root-level brand
 * choreography needs to remain mounted while Dashboard later consumes the
 * marker to begin the actual loader.
 */
export function hasGenerationLaunchHandoff(
  storage: Pick<Storage, 'getItem'>,
  sessionId: string,
): boolean {
  if (storage.getItem(getGenerationLaunchStorageKey(sessionId)) !== '1')
    return false

  const startedAt = Number(
    storage.getItem(getGenerationLaunchTimestampStorageKey(sessionId)),
  )
  const age = Date.now() - startedAt
  return (
    Number.isFinite(startedAt) && age >= 0 && age <= generationLaunchMaxAgeMs
  )
}

export function readGenerationLaunchPrompt(
  storage: Pick<Storage, 'getItem'>,
  sessionId: string,
): string | null {
  const prompt = storage.getItem(getGenerationLaunchPromptStorageKey(sessionId))
  return typeof prompt === 'string' && prompt.length > 0 ? prompt : null
}

export function takeGenerationLaunchHandoff(
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  sessionId: string,
): boolean {
  const key = getGenerationLaunchStorageKey(sessionId)
  const shouldShowIntro = hasGenerationLaunchHandoff(storage, sessionId)
  if (shouldShowIntro) {
    storage.removeItem(key)
    storage.removeItem(getGenerationLaunchTimestampStorageKey(sessionId))
    storage.removeItem(getGenerationLaunchPromptStorageKey(sessionId))
  }
  return shouldShowIntro
}
