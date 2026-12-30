// Chat-based masked-region repair through the shared Vercel AI Gateway.
import { AI, MODEL } from './ai.ts'

const ai = new AI()
const TIMEOUT_MS = 5_000

export const fimAvailable = !!process.env.AI_GATEWAY_API_KEY

export const buildFimCall = (
  prefix: string,
  suffix: string,
  maxTokens = 2048,
) => ({
  system:
    'Repair the missing region between a prefix and suffix of JavaScript or HTML. Return only the text to insert. Do not repeat, change, or wrap the supplied prefix or suffix.',
  user: `PREFIX (JSON string): ${JSON.stringify(prefix)}\nSUFFIX (JSON string): ${JSON.stringify(suffix)}\nReturn only the insertion between them.`,
  model: MODEL,
  maxTokens,
})

export const fim = async (
  prefix: string,
  suffix: string,
  maxTokens = 2048,
): Promise<string | null> => {
  if (!fimAvailable) return null
  const request = buildFimCall(prefix, suffix, maxTokens)
  try {
    const { text } = await ai.call(request.system, request.user, {
      model: request.model,
      maxTokens: request.maxTokens,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return text || null
  } catch {
    return null
  }
}
