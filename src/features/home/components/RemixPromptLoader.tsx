import { useEffect } from 'react'

import { REMIX_PROMPT_STORAGE_KEY } from '@/features/gallery/components/PublicGallery'

/**
 * Reads a remixed prompt from the URL (`?prompt=…`) or `sessionStorage` on
 * mount and pre-fills the homepage prompt textarea via the native value
 * setter so React's controlled input picks up the change.
 *
 * Renders nothing — it is a side-effect-only component.
 */
export function RemixPromptLoader() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    let prompt = params.get('prompt')

    if (prompt === null) {
      try {
        prompt = sessionStorage.getItem(REMIX_PROMPT_STORAGE_KEY)
      } catch {
        prompt = null
      }
    }

    // Always clean up the storage entry so a refresh doesn't re-apply it.
    try {
      sessionStorage.removeItem(REMIX_PROMPT_STORAGE_KEY)
    } catch {
      // ignore
    }

    if (!prompt) return

    // Clean the URL so a refresh or share doesn't carry the prompt param.
    const cleanUrl =
      window.location.origin + window.location.pathname + window.location.hash
    window.history.replaceState(null, '', cleanUrl)

    const textarea = document.getElementById(
      'prompt-input',
    ) as HTMLTextAreaElement | null
    if (!textarea) return

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value',
    )?.set
    nativeInputValueSetter?.call(textarea, prompt)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    // Scroll to top so the beginning of the prompt is visible — focusing a
    // textarea with content otherwise scrolls to the cursor (end of text).
    textarea.scrollTop = 0
    textarea.focus()
  }, [])

  return null
}
