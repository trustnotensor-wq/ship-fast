import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from 'convex/react'

import { api } from '../../../../convex/_generated/api'
import {
  usePromptClassification,
  type PromptClassification,
  type PromptLanguageCandidate,
} from '@/features/home/services/prompt-language-classifier'
import {
  mergeLanguageCatalog,
  type LanguageCatalogEntry,
} from '@/features/localization/language-catalog'
import {
  dominantScript,
  languageScripts,
} from '@/features/localization/prompt-script'
import { PREFERRED_LANGUAGE_KEY } from '@/lib/home/constants'
import { isSubmittablePrompt } from '@/lib/home/prompt-admission'
import { normalizeLanguageCode } from '@/lib/home/prompt-language-labels'

type LanguageOption = readonly [string, string]

export const PROMPT_LANGUAGE_CONFIDENCE_THRESHOLD = 0.75

/**
 * Floor on Jev's per-candidate probability (see `PromptClassification.candidates`)
 * for a catalog language to appear in the default (no-search) dropdown list.
 *
 * The catalog has ~40+ languages, so a uniform guess would land near 1/40
 * (~2.5%) per entry; requiring several times that keeps the list to languages
 * the model actually finds plausible for the prompt on screen instead of the
 * whole catalog. The currently selected value and the pinned detection are
 * always kept regardless of this floor — see `filterLanguageOptionsByCandidates`.
 */
export const LANGUAGE_OPTION_CANDIDATE_THRESHOLD = 0.08

/**
 * Narrows the full catalog to what Jev's distribution says is plausible for
 * the current prompt, so the dropdown reads as a short, relevant list instead
 * of every supported language. `keepCodes` (the pinned detection and the
 * currently selected/stored value) are always kept even below the floor —
 * hiding the language already in effect would be worse than one extra row.
 *
 * Falls back to the full `options` list whenever there is nothing useful to
 * filter by (no candidates yet — short prompt, in-flight request, classifier
 * down, older cached response) or when filtering would leave fewer than two
 * options: a single-option list would also hide the whole picker, which is a
 * layout decision this filter must not make as a side effect.
 */
export function filterLanguageOptionsByCandidates(
  options: ReadonlyArray<LanguageOption>,
  candidates: ReadonlyArray<PromptLanguageCandidate> | undefined,
  keepCodes: ReadonlyArray<string | undefined>,
): LanguageOption[] {
  if (!candidates || candidates.length === 0) return [...options]

  const keep = new Set(
    keepCodes.filter((code): code is string => Boolean(code)),
  )
  const relevant = new Set(
    candidates
      .filter(
        (entry) => entry.probability >= LANGUAGE_OPTION_CANDIDATE_THRESHOLD,
      )
      .map((entry) => entry.code),
  )

  const filtered = options.filter(
    ([code]) => keep.has(code) || relevant.has(code),
  )
  return filtered.length > 1 ? filtered : [...options]
}

/**
 * What the picker may show for text the classifier hasn't judged yet.
 *
 * Every keystroke clears the verdict, and a fresh one takes a second or two.
 * Showing the stored language (a pick made for some earlier prompt) in that
 * gap is how a Marathi prompt read "Hindi" and a Hindi one "Nepali". The
 * script on screen is free evidence: a fallback is only shown if it is written
 * in that script. When the script alone settles the language (Tamil, Bengali,
 * or Latin → English) it is shown at once; when several languages share it
 * (Devanagari: Hindi, Nepali, Marathi…) the answer is `null`, meaning
 * "detecting", until the verdict lands.
 */
export function unverifiedLanguageForPrompt(
  prompt: string,
  {
    sticky,
    stored,
  }: {
    /** Verdict for this prompt's earlier text, kept while the next is in flight. */
    sticky?: string
    /** The last deliberate pick, made for some earlier prompt. */
    stored?: string
  },
  catalog: ReadonlyArray<LanguageCatalogEntry>,
): string | null {
  const script = dominantScript(prompt)
  if (!script) return sticky ?? stored ?? 'en'
  const writtenIn = (code: string | undefined): code is string => {
    if (!code) return false
    const entry = catalog.find(
      (candidate) => candidate.code.toLowerCase() === code.toLowerCase(),
    )
    return entry !== undefined && languageScripts(entry).includes(script)
  }
  // The sticky verdict judged this same prompt a moment ago: keep it while it
  // still fits the script. A stored pick belongs to an earlier prompt; in a
  // script several languages share it is a guess, so it only applies to Latin
  // text (a French writer stays French instead of flipping to English).
  if (writtenIn(sticky)) return sticky
  if (script === 'Latin') return writtenIn(stored) ? stored : 'en'
  const pure = catalog.filter(
    (entry) =>
      !/-(?:en|latn)$/i.test(entry.code) &&
      languageScripts(entry).length === 1 &&
      languageScripts(entry)[0] === script,
  )
  return pure.length === 1 ? pure[0].code : null
}

function readStoredLanguage(): string {
  if (typeof window === 'undefined') return 'en'
  try {
    const stored = window.localStorage.getItem(PREFERRED_LANGUAGE_KEY)
    return normalizeLanguageCode(stored ?? '') || 'en'
  } catch {
    return 'en'
  }
}

/**
 * Remembers a deliberate pick — English included. Skipping English here would
 * leave an older language stored, and it would come back on the next reload
 * even though the user had explicitly moved off it.
 */
function persistPreferredLanguage(language: string): void {
  if (typeof window === 'undefined') return
  const normalized = normalizeLanguageCode(language)
  if (!normalized) return
  try {
    window.localStorage.setItem(PREFERRED_LANGUAGE_KEY, normalized)
  } catch {
    // Storage may be blocked; the in-session choice still applies.
  }
}

/**
 * The language the classifier is confident enough to switch to, or `null` when
 * it has not given one.
 *
 * A confident English answer is an answer. Treating it as `null` would leave
 * the picker showing whatever language was last stored, so typing English
 * after a Nepali prompt would still read "Nepali".
 */
function detectedLanguage(
  classification: PromptClassification | null,
): LanguageOption | null {
  if (classification === null) return null
  if (classification.confidence < PROMPT_LANGUAGE_CONFIDENCE_THRESHOLD) {
    return null
  }
  const code = normalizeLanguageCode(classification.code)
  if (!code) return null
  return [code, classification.name]
}

export interface UsePromptLanguageResult {
  /** The verdict for the text on screen, or `null` when there isn't one. */
  classification: PromptClassification | null
  preferredLanguage: string
  /**
   * True while the text on screen has no verdict and its script doesn't settle
   * the language; the picker shows "Detecting…" instead of a stale guess.
   */
  languageDetecting: boolean
  /**
   * What session create should receive: a code when the user picked one or
   * the verdict for the CURRENT text already landed; `null` when neither
   * exists — the server then resolves the language via Jev. Never falls back
   * to `storedLanguage`: that would silently submit "English" for a prompt
   * nobody ever classified.
   */
  submittedLanguage: string | null
  /** Threshold-filtered — the short, prompt-relevant default list. */
  languageOptions: LanguageOption[]
  /** The unfiltered full catalog — used as the dropdown's search fallback. */
  allLanguageOptions: LanguageOption[]
  languageRowVisible: boolean
  selectLanguage: (value: string) => void
}

/**
 * Owns the prompt classification and derives the language selection from it.
 *
 * The only state is the manual override. The effective language, the option
 * list, and the row's visibility are all derived on render, so there is nothing
 * to keep in sync.
 *
 * Classification starts only once the prompt is a submittable brief
 * (prompt-admission.ts).
 * Short fragments are not useful generation requests, so spending a
 * classifier call on them is pure cost with no signal. The optional second
 * parameter remains accepted for compatibility with older callers but never
 * gates language detection.
 */
export function usePromptLanguage(
  prompt: string,
  _classificationReady?: boolean,
): UsePromptLanguageResult {
  const languageRowVisible = isSubmittablePrompt(prompt)
  const classification = usePromptClassification(prompt)
  const customLanguages = useQuery(api.customLanguages.list, {})
  const [override, setOverride] = useState<string | null>(null)
  // Read once: a reload keeps the last language the user wrote in until the
  // classifier has an opinion about the new prompt.
  const [storedLanguage] = useState(readStoredLanguage)

  /**
   * The most recent language the classifier gave, kept while the next verdict
   * is in flight.
   *
   * Every keystroke clears the verdict, because no gate may act on an answer
   * about text the user has already changed. The picker is not a gate, though
   * — dropping to English between keystrokes and back a second later would
   * just be a flicker on every character typed in Nepali.
   */
  const lastDetectedRef = useRef<LanguageOption | null>(null)
  const detected = detectedLanguage(classification)
  if (detected !== null) lastDetectedRef.current = detected
  if (!languageRowVisible) lastDetectedRef.current = null
  const shownDetected = detected ?? lastDetectedRef.current

  // Same flicker-avoidance as `shownDetected`, applied to the candidate
  // distribution the option list is filtered by: keep the last non-empty
  // distribution while the next verdict is in flight, so the dropdown's
  // option list does not expand to the full catalog and back on every
  // keystroke.
  const lastCandidatesRef = useRef<PromptLanguageCandidate[] | undefined>(
    undefined,
  )
  if (classification && classification.candidates.length > 0) {
    lastCandidatesRef.current = classification.candidates
  }
  if (!languageRowVisible) lastCandidatesRef.current = undefined
  const shownCandidates =
    classification && classification.candidates.length > 0
      ? classification.candidates
      : lastCandidatesRef.current

  // Clearing the textarea abandons the manual pick, so the next prompt is
  // detected fresh instead of inheriting the previous one's language.
  useEffect(() => {
    if (!languageRowVisible) setOverride(null)
  }, [languageRowVisible])

  const catalog = useMemo(
    () => mergeLanguageCatalog(customLanguages ?? []),
    [customLanguages],
  )
  // Without a verdict for the current text, the sticky verdict and the stored
  // pick are only shown when they fit the script being typed.
  const unverified =
    detected === null && override === null
      ? unverifiedLanguageForPrompt(
          prompt,
          { sticky: shownDetected?.[0], stored: storedLanguage },
          catalog,
        )
      : undefined
  const languageDetecting = languageRowVisible && unverified === null
  const preferredLanguage = !languageRowVisible
    ? 'en'
    : (override ?? detected?.[0] ?? unverified ?? storedLanguage)

  // `detected`, not `shownDetected`: the sticky verdict describes text the
  // user already edited away from. If the current text has no verdict yet,
  // `null` lets the server classify the submitted prompt itself.
  const submittedLanguage = !languageRowVisible
    ? null
    : (override ?? detected?.[0] ?? null)

  const selectLanguage = useCallback((value: string) => {
    const normalized = normalizeLanguageCode(value) || 'en'
    setOverride(normalized)
    persistPreferredLanguage(normalized)
  }, [])

  // The full supported catalog — static KNOWN_LANGUAGES merged with DB-backed
  // custom languages — so the picker can switch to any language we can render,
  // not just the detected one.
  const allLanguageOptions = useMemo(() => {
    const label = (entry: LanguageCatalogEntry) => {
      if (!entry.nativeName || entry.nativeName === entry.name) {
        return entry.name
      }
      // Hinglish's native name is "Hinglish (Hindi–English)": it already leads
      // with the English name, so the "name — native" template repeats it and
      // overflows the picker. When the native name starts with the English name
      // as its own token, the native name alone carries the same label in less
      // space — the em-dash form stays for native-script names (Hindi — हिंदी).
      const rest = entry.nativeName.slice(entry.name.length)
      if (entry.nativeName.startsWith(entry.name) && !/^[a-z]/i.test(rest)) {
        return entry.nativeName
      }
      return `${entry.name} — ${entry.nativeName}`
    }
    return catalog.map((entry): LanguageOption => [entry.code, label(entry)])
  }, [catalog])

  // The default dropdown list: the full catalog narrowed to what Jev's
  // distribution says is plausible for this prompt, with the detected
  // language pinned to the top so the classifier's suggestion stays one
  // click away. English is always kept even when Jev doesn't rate it
  // plausible for the prompt — users writing in another language still need
  // a one-click way back to English.
  const languageOptions = useMemo(() => {
    const detectedCode = shownDetected?.[0]
    const visible = filterLanguageOptionsByCandidates(
      allLanguageOptions,
      shownCandidates,
      [detectedCode, preferredLanguage, 'en'],
    )
    if (!detectedCode || !shownDetected) return visible
    const pinned =
      visible.find(([code]) => code === detectedCode) ?? shownDetected
    return [pinned, ...visible.filter(([code]) => code !== detectedCode)]
  }, [allLanguageOptions, shownCandidates, shownDetected, preferredLanguage])

  return {
    classification,
    preferredLanguage,
    languageDetecting,
    submittedLanguage,
    languageOptions,
    allLanguageOptions,
    languageRowVisible,
    selectLanguage,
  }
}
