export const GALLERY_PAGE_SIZE = 12
export const GENERATION_LIMIT = 2
export const GENERATION_LIMIT_WITH_BONUS = 3
export const MAX_PROMPT_LENGTH = 5_000
export const PREFERRED_LANGUAGE_KEY = 'sf_preferred_language'
export const SUBMIT_BTN_DEFAULT_LABEL = 'Generate'

export const isLocalDevHost = () =>
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '::1')
