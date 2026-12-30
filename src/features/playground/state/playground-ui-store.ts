import { useEffect, useState } from 'react'
import { observable } from '@legendapp/state'
import { ObservablePersistLocalStorage } from '@legendapp/state/persist-plugins/local-storage'
import { configureSynced, syncObservable } from '@legendapp/state/sync'

import type { WebsiteCategory } from '../../../routes/api/random-prompt'

// ── Playground UI store (Legend-State + sync plugin) ───────────────────────
// Same pattern as shared/auth/auth-user-store.ts: module-level observable
// auto-persisted to localStorage via syncObservable + ObservablePersistLocalStorage.
// Hydrates from localStorage at module load — BEFORE React renders — so the
// free-text prompt and selected category survive reloads with no flash.

const PLAYGROUND_UI_STORAGE_KEY = 'ship-fast:playground:ui-state'

type PlaygroundUiState = {
  /** Last free-text prompt entered in the playground input. */
  freeText: string
  /** Last website category clicked in the category bar. */
  selectedCategory: WebsiteCategory | null
  /** Last custom system prompt entered in the PromptSystemPanel textarea. */
  customSystemPrompt: string
}

const initialState: PlaygroundUiState = {
  freeText: '',
  selectedCategory: null,
  customSystemPrompt: '',
}

export const playgroundUiStore$ = observable<PlaygroundUiState>(initialState)

const syncPlugin = configureSynced({
  persist: {
    plugin: ObservablePersistLocalStorage,
  },
})

syncObservable(
  playgroundUiStore$,
  syncPlugin({ persist: { name: PLAYGROUND_UI_STORAGE_KEY } }),
)

// ── Mutators ────────────────────────────────────────────────────────────────

export function setPlaygroundFreeText(value: string): void {
  playgroundUiStore$.freeText.set(value)
}

export function setPlaygroundCustomSystemPrompt(value: string): void {
  playgroundUiStore$.customSystemPrompt.set(value)
}

export function getPlaygroundCustomSystemPrompt(): string {
  return playgroundUiStore$.customSystemPrompt.get()
}

export function setPlaygroundSelectedCategory(
  category: WebsiteCategory | null,
): void {
  playgroundUiStore$.selectedCategory.set(category)
}

/** Toggle: clicking the active category again keeps it selected (matches the
 *  existing handleSelect behavior in PlaygroundPage). */
export function togglePlaygroundSelectedCategory(
  category: WebsiteCategory,
): void {
  const prev = playgroundUiStore$.selectedCategory.get()
  playgroundUiStore$.selectedCategory.set(prev === category ? prev : category)
}

// ── React binding ───────────────────────────────────────────────────────────

/** React hook that subscribes to the playground UI store and re-renders on
 *  any change. Uses useState + useEffect with legend-state's onChange
 *  subscription — the most reliable pattern that doesn't depend on
 *  useSelector/useObservable internals. Returns plain values. */
export function usePlaygroundUiStore(): PlaygroundUiState {
  const [state, setState] = useState<PlaygroundUiState>(() => ({
    freeText: playgroundUiStore$.freeText.get(),
    selectedCategory: playgroundUiStore$.selectedCategory.get(),
    customSystemPrompt: playgroundUiStore$.customSystemPrompt.get(),
  }))

  useEffect(() => {
    // Subscribe to all property changes on the store
    const dispose = playgroundUiStore$.onChange(() => {
      setState({
        freeText: playgroundUiStore$.freeText.get(),
        selectedCategory: playgroundUiStore$.selectedCategory.get(),
        customSystemPrompt: playgroundUiStore$.customSystemPrompt.get(),
      })
    })
    // Sync immediately in case the store changed between initial render and
    // effect (e.g. hydration from localStorage completing after first render)
    setState({
      freeText: playgroundUiStore$.freeText.get(),
      selectedCategory: playgroundUiStore$.selectedCategory.get(),
      customSystemPrompt: playgroundUiStore$.customSystemPrompt.get(),
    })
    return dispose
  }, [])

  return state
}
