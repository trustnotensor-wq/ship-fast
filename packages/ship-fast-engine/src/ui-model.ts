export const DEFAULT_UI_GENERATION_MODEL =
  'openrouter/google/gemini-3.1-flash-lite'
export const AI_EDIT_MODEL = 'openrouter/gpt-oss-120b'

export const resolveUiGenerationModel = (explicitModel?: string) =>
  explicitModel ||
  process.env.HOMEPAGE_MODEL ||
  process.env.SHIP_FAST_HTML_MODEL ||
  DEFAULT_UI_GENERATION_MODEL
