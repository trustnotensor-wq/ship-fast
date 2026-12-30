/**
 * Client-side prompt admission — when Generate enables and when the language
 * classifier is worth calling.
 *
 * PRODUCT-SPEC: "No hard character minimum. Gibberish detection is
 * language-aware and bounded; it must not become a generic minimum-length
 * gate." The old gate was `prompt.length >= 15` in UTF-16 code units, which
 * rejected complete briefs in dense scripts — "पोखरामा बेकरी" (a bakery in
 * Pokhara) is 13 code units — while doing nothing against a long keyboard
 * mash. Admission now uses the same content signals the server enforces
 * (`isLikelyGibberishPrompt`) plus one structural requirement: a brief names
 * at least two things (two words, or two characters in scripts written
 * without spaces), so a lone fragment still does not mint a session.
 */
import { isLikelyGibberishPrompt } from '../../../convex/lib/session/session_prompt_helpers'

const WORD = /[\p{L}\p{M}\p{N}]+/gu
// Scripts conventionally written without spaces between words.
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu

export const isSubmittablePrompt = (prompt: string): boolean => {
  const text = prompt.trim()
  if (!text || isLikelyGibberishPrompt(text)) return false
  const words = text.match(WORD) ?? []
  if (words.length >= 2) return true
  const letters = text.match(UNSPACED) ?? []
  return letters.length >= 2
}
