const modelConfigurationHelp =
  'Configure it in Convex/Doppler environment variables, redeploy if needed, and generate again.'

/**
 * Zero Data Retention (ZDR) contract.
 *
 * ⚠️ ACTION REQUIRED — the provider boundary moved on 2026-08-30. Every LLM call
 * that previously hit Groq directly now goes through OpenRouter, so ZDR is no
 * longer governed by the Groq account setting alone: OpenRouter is now the
 * party that receives the prompt first.
 *
 * To preserve the original guarantee, ZDR must be enabled on the OpenRouter
 * account whose key is configured here (OpenRouter Settings → Privacy: disable
 * prompt logging and disable training), in addition to the account-level ZDR
 * that remains enabled in the Groq Console for traffic OpenRouter routes onward
 * (https://console.groq.com/docs/your-data).
 *
 * Neither provider exposes a per-request ZDR flag, so account settings are the
 * only enforcement point. This constant is the single source of truth for that
 * intent: it must stay `true`, and no code path may send a request that opts out
 * of ZDR. If either provider ships a per-request flag, wire it into every caller
 * (packages/ship-fast-engine/src/llm/openrouter-chat.ts,
 * packages/ship-fast-engine/src/llm/openrouter.ts, convex/customLanguages.ts,
 * convex/lib/content_moderation_classifier.ts,
 * src/features/localization/server/prompt-language-classifier.ts) instead of
 * relying on the account-level default.
 */
export const LLM_ZDR = true

/**
 * Pre-flight check that the generation engine has the API key it needs.
 *
 * The sole live generation path is the world-lane composition engine, whose
 * default model runs through OpenRouter. A HOMEPAGE_MODEL override pointing at
 * Gemini still needs its own key; the direct-Groq branch was removed
 * 2026-08-30 when Groq became reachable only via OpenRouter.
 */
export function getModelConfigurationFailure(): string | null {
  // World-lane engine (sole live path) — needs OPENROUTER_API_KEY.
  if (!process.env.OPENROUTER_API_KEY?.trim()) {
    return `Model API unavailable: OPENROUTER_API_KEY is missing. ${modelConfigurationHelp}`
  }

  // A non-OpenRouter HOMEPAGE_MODEL override still needs its own provider key.
  // Only Gemini remains overridable — the direct Groq path was removed
  // 2026-08-30, so a Groq-specific pre-flight check no longer has a code path
  // behind it.
  const overrideModel = (process.env.HOMEPAGE_MODEL ?? '').trim()
  if (
    overrideModel &&
    /^gemini[-/]/i.test(overrideModel) &&
    !process.env.GEMINI_API_KEY?.trim() &&
    !process.env.GOOGLE_API_KEY?.trim()
  ) {
    return `Model API unavailable: GEMINI_API_KEY or GOOGLE_API_KEY is missing. ${modelConfigurationHelp}`
  }

  return null
}
