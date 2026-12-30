/** Auth/config failures should not silently degrade to placeholder site output. */
export function isHardLlmFailure(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err)
  return /invalid api key|401|403|unauthorized|authentication|api[_ ]?key|groq_api_key|gemini_api_key/i.test(
    msg,
  )
}

export function formatLlmFailureMessage(err: unknown): string {
  const detail = String((err as { message?: string })?.message ?? err).trim()
  return detail
    ? `Model API unavailable (${detail}). Check OPENROUTER_API_KEY and restart the dev server after updating .env.`
    : 'Model API unavailable. Check OPENROUTER_API_KEY and restart the dev server after updating .env.'
}
