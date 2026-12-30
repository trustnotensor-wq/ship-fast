// v2 judgment layer — every semantic decision is a measured Jev call with
// confidence/probability gating; code consumes typed answers, never free text.
import { TypeSafeClient, choice, noul, score } from '@typesafe-ai/sdk'
import type {
  ChoiceQuestion,
  EntryType,
  NoulQuestion,
  RequestOptions,
  ScoreQuestion,
} from '@typesafe-ai/sdk'

// Built on first judgment, not at import: the SDK throws without TYPESAFE_API_KEY, so a module-level client made every
// importer of the sitegen pipeline (polish, cinematic, dead-id repairs, their tests, scripts) crash on load even when it
// never asks a judgment question.
let typesafe: TypeSafeClient | undefined
const client = (): TypeSafeClient => (typesafe ??= new TypeSafeClient())
export { choice, noul, score }
export type { ChoiceQuestion, NoulQuestion, ScoreQuestion }
export type Question = ChoiceQuestion | NoulQuestion | ScoreQuestion

export const CONF_ACT = 0.7 // wire/route below this → fall back / drop loudly
export const P_FIRE = 0.7 // noul above this → verification fired
export const P_NEED = 0.5 // noul above this → include (probe verifies downstream)

export interface JudgeUsage {
  input_tokens?: number
  output_tokens?: number
}

export const judge = async (
  questions: Record<string, Question>,
  state: Record<string, unknown>,
  options?: RequestOptions,
): Promise<{
  answers: Record<string, any>
  usage?: JudgeUsage
  sec: number
}> => {
  const t0 = Date.now()
  const res = await client().systemOne(
    { state: state as EntryType, questions },
    options,
  )
  const sec = +((Date.now() - t0) / 1000).toFixed(1)
  const answers = res.answers as Record<string, any>
  console.log(
    `    [jev] ${Object.keys(questions).length}q ${sec}s in:${res.usage?.input_tokens}`,
  )
  return { answers, usage: res.usage, sec }
}

export const pick = (a: any): string => a?.choice ?? ''
export const prob = (a: any): number => a?.noul ?? 0
export const conf = (a: any): number => a?.confidence ?? 0
/** Per-label probabilities from a `choice()` answer, keyed by criteria label. */
export const probs = (a: any): Record<string, number> => a?.probabilities ?? {}
