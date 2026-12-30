/**
 * Client-side generation prompt style.
 *
 * The playground's PromptSystemPanel exposes four options:
 *  - 'default'      — the production default (no promptStyle sent; the server
 *                     uses its own default, currently art-director, which can
 *                     be overridden via the Convex `generation.promptStyle`
 *                     feature flag without a client redeploy).
 *  - 'simple'       — explicitly selects the reliable SIMPLE_PROMPT.
 *  - 'art-director' — explicitly selects the ART_DIRECTOR_PROMPT.
 *  - 'custom'       — uses a user-supplied system prompt, persisted via the
 *                     legend-state playground UI store.
 *
 * The value is a shared module-level store so any launcher (playground hooks,
 * random generation) picks up the current choice. The server default stays
 * 'art-director' when the field is absent, so production behaviour is unchanged.
 */

import {
  getPlaygroundCustomSystemPrompt,
  setPlaygroundCustomSystemPrompt,
} from '@/features/playground/state/playground-ui-store'

export type PromptStyle = 'simple' | 'art-director' | 'custom' | 'default'

/** The wire-level prompt style sent to the server. `undefined` for 'default'
 *  so the server uses its own default (feature-flag controllable). */
export type WirePromptStyle = 'simple' | 'art-director' | 'custom' | undefined

let currentStyle: PromptStyle = 'default'

const listeners = new Set<(style: PromptStyle) => void>()

export function getPromptStyle(): PromptStyle {
  return currentStyle
}

/** Returns the wire-level prompt style: `undefined` for 'default' (server
 *  decides), otherwise the explicit style string. Pass this to
 *  `buildCreateSessionPayload` as `promptStyle`. */
export function getWirePromptStyle(): WirePromptStyle {
  const style = currentStyle
  return style === 'default' ? undefined : style
}

export function setPromptStyle(style: PromptStyle): void {
  if (currentStyle === style) return
  currentStyle = style
  for (const listener of listeners) listener(style)
}

export function subscribePromptStyle(
  listener: (style: PromptStyle) => void,
): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Returns the user-supplied custom system prompt. Only consulted by the
 * engine when promptStyle is 'custom'; ignored otherwise. Delegates to the
 * legend-state playground UI store (auto-persisted to localStorage).
 */
export function getCustomSystemPrompt(): string {
  return getPlaygroundCustomSystemPrompt()
}

export function setCustomSystemPrompt(prompt: string): void {
  setPlaygroundCustomSystemPrompt(prompt)
}
