/**
 * YouTube title A/B for flywheel reels (brag-output/research/titles.md §4).
 *
 * - Arm A (control): the current hook template, `<hook> — AI website builder
 *   #shorts` (keyword deduped when the hook already contains it).
 * - Arm B: a subject-specific title naming what was built — `{subject}
 *   website` inside the first 40 characters, ≤ 70 characters total, in one of
 *   four frames: outcome, prompt quote (`Prompt: "…"`), debate question, or
 *   maker voice. Build seconds appear only when the generation time was
 *   actually measured for this render.
 *
 * Assignment: arm = hash(render id) % 2, where the render id is the flywheel
 * spec seed (`${windowStartIso}|${sessionId}` — one render per window and
 * session). The arm and frame are stored on the spec (so on the video job's
 * inputProps) and shown in the Slack summary, so results can be compared per
 * arm later. YouTube's own title A/B does not support Shorts.
 *
 * Arm B never invents: when no subject can be read from the prompt (non-Latin
 * script, spec documents, vague asks) it falls back to the control title and
 * records `titleFrame: 'control-fallback'`.
 *
 * Pure — no I/O. Safe for Convex.
 */
import { mixedHash } from './hash'

export type TitleArm = 'A' | 'B'
export type SubjectTitleFrame = 'outcome' | 'prompt-quote' | 'debate' | 'maker'
export type TitleFrame = 'control' | 'control-fallback' | SubjectTitleFrame

export const SUBJECT_TITLE_MAX = 70
/** `{subject} website` must end inside this many characters. */
export const SUBJECT_KEYWORD_WINDOW = 40
const SUBJECT_MAX = 26
const PROMPT_QUOTE_MAX = 60

export const SUBJECT_TITLE_FRAMES: SubjectTitleFrame[] = [
  'outcome',
  'prompt-quote',
  'debate',
  'maker',
]

export const titleArmFor = (renderId: string): TitleArm =>
  mixedHash(renderId) % 2 === 0 ? 'A' : 'B'

const REQUEST_LEAD =
  /^(?:please\s+)?(?:can you\s+)?(?:i\s+(?:want|need)(?:\s+to)?\s+)?(?:create|build|make|design|generate|develop|need|give me)?\s*(?:me\s+)?/i

/** Site-type words: `<type> for <subject>` and `<subject> <type>`. */
const TYPE_WORDS =
  'websites?|web ?sites?|sites?|landing ?page|home ?page|web ?app|apps?|e-?commerce(?: store| site)?|online store|store|shop|ui|portfolio|platform|blog|dashboard'

/** Kept on the subject when it names the kind of site ("cat blog"). */
const KEPT_TYPES = /^(blog|portfolio|dashboard|store|shop|platform|app)$/i
/** Same, for `<type> for <x>` ("blog for dogs" → "dogs blog"). */
const KEPT_TYPES_FOR = /^(blog|portfolio|dashboard|apps?)$/i

/** Style / quality words that describe the design, not what was built. */
const FILLER = new Set(
  (
    'a an the my our modern premium professional sophisticated visually rich ' +
    'immersive stunning beautiful sleek clean simple static responsive ' +
    'polished highly futuristic dark dark-themed dark-mode minimal minimalist ' +
    'trustworthy emotionally engaging fictional high-end elegant luxury ' +
    'creative new small single-page one-page impressive extremely cinematic ' +
    'fully stylized retro moody glassmorphism neumorphism bento visual'
  ).split(' '),
)

/** Words that mean the "subject" is really part of a sentence or not English. */
const STOP = new Set(
  (
    'a an the to of for with in on at by from that this it is are be ' +
    'replicate deploy using like given selling tracking managing showcasing ' +
    'helping creating finding sharing je veux un une le la les des pour avec ' +
    'el los las una para con'
  ).split(' '),
)

const SUBJECT_CUT =
  /\s+(?:in|at|with|named|called|which|that|who|where|using|featuring|including|for|so|to|and|or|based on)\b.*$|\s*[,;:(—–-]\s.*$|\s*[,;:(].*$/i

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const cleanSubject = (raw: string): string | undefined => {
  const cut = raw
    .replace(SUBJECT_CUT, '')
    .replace(/[.!?]+$/, '')
    .trim()
  const words = cut.split(/\s+/).filter(Boolean)
  while (words.length && FILLER.has(words[0]!.toLowerCase())) words.shift()
  if (!words.length || words.length > 5) return undefined
  if (words.every((w) => FILLER.has(w.toLowerCase()))) return undefined
  if (words.some((w) => STOP.has(w.toLowerCase()))) return undefined
  let s = words.join(' ')
  // Latin letters / digits / spaces / & ' - only: no markdown, URLs, scripts
  // we cannot phrase a title around.
  if (!/^[a-z0-9][a-z0-9 &'’-]*$/i.test(s)) return undefined
  if (s.length > SUBJECT_MAX) s = words.slice(-3).join(' ')
  if (s.length > SUBJECT_MAX || s.length < 3) return undefined
  if (/^(website|site|page|app|ui|one|something)$/i.test(s)) return undefined
  return s
}

/**
 * Short noun phrase for what was built, read from the prompt's first
 * sentence ("website for my momo restaurant in Kathmandu" → "momo
 * restaurant"). Undefined when it cannot be read reliably.
 */
export const extractSubject = (prompt: string): string | undefined => {
  const firstLine = prompt.trim().split(/\n/)[0] ?? ''
  const sentence = (firstLine.split(/(?<=[a-z0-9)])[.!?](?:\s|$)/i)[0] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!sentence) return undefined
  const ask = sentence.replace(REQUEST_LEAD, '')

  const forMatch = ask.match(
    new RegExp(`\\b(${TYPE_WORDS})\\s+(?:for|about)\\s+(.+)$`, 'i'),
  )
  if (forMatch) {
    const subject = cleanSubject(forMatch[2]!)
    if (!subject) return undefined
    const type = forMatch[1]!.toLowerCase()
    return KEPT_TYPES_FOR.test(type)
      ? `${subject} ${type.replace(/s$/, '')}`
      : subject
  }

  const beforeType = ask.match(
    new RegExp(`^(.*?)\\s*\\b(${TYPE_WORDS})\\b`, 'i'),
  )
  if (beforeType && beforeType[1]!.trim()) {
    const subject = cleanSubject(beforeType[1]!)
    if (!subject) return undefined
    const type = beforeType[2]!
    return KEPT_TYPES.test(type) ? `${subject} ${type.toLowerCase()}` : subject
  }
  return undefined
}

/** Verbatim prompt for a `Prompt: "…"` quote: first line, cut at a word. */
export const promptQuote = (prompt: string, max = PROMPT_QUOTE_MAX): string => {
  const line = (prompt.trim().split(/\n/)[0] ?? '').replace(/\s+/g, ' ').trim()
  if ([...line].length <= max) return line
  const cut = [...line].slice(0, max - 1).join('')
  return `${cut.replace(/\s+\S*$/, '').replace(/[\s,;:.]+$/, '')}…`
}

/** `{subject} website` ends within SUBJECT_KEYWORD_WINDOW and title ≤ max. */
export const isValidSubjectTitle = (
  title: string,
  subject: string,
): boolean => {
  const phrase = `${subject} website`.toLowerCase()
  const i = title.toLowerCase().indexOf(phrase)
  return (
    i >= 0 &&
    i + phrase.length <= SUBJECT_KEYWORD_WINDOW &&
    [...title].length <= SUBJECT_TITLE_MAX
  )
}

export type SubjectTitleInput = {
  subject: string
  prompt: string
  /** Measured build time for this render; omitted when not measured. */
  buildSeconds?: number
}

const secsText = (s: number) => `${Math.round(s * 10) / 10}s`

export const buildSubjectTitle = (
  frame: SubjectTitleFrame,
  { subject, prompt, buildSeconds }: SubjectTitleInput,
): string | undefined => {
  const measured =
    buildSeconds !== undefined &&
    Number.isFinite(buildSeconds) &&
    buildSeconds > 0
  const candidates: string[] = []
  switch (frame) {
    case 'outcome':
      // Subject-first so `{subject} website` stays inside 40 chars.
      if (measured)
        candidates.push(
          `This ${subject} website was built by AI in ${secsText(buildSeconds!)}`,
        )
      candidates.push(`This ${subject} website was built by AI`)
      break
    case 'prompt-quote': {
      // Only when the prompt's first line fits uncut — a quote chopped to a
      // few words ("Create a premium…") says nothing.
      const head = `${titleCase(subject)} website — Prompt: "`
      const room = Math.min(
        PROMPT_QUOTE_MAX,
        SUBJECT_TITLE_MAX - [...head].length - 1,
      )
      const quote = promptQuote(prompt, room)
      if (!quote.endsWith('…')) candidates.push(`${head}${quote}"`)
      break
    }
    case 'debate':
      if (measured)
        candidates.push(
          `${titleCase(subject)} website, AI-made in ${secsText(buildSeconds!)}: would you launch it?`,
        )
      candidates.push(`Would you launch this ${subject} website?`)
      candidates.push(`${titleCase(subject)} website: would you launch it?`)
      break
    case 'maker':
      candidates.push(`${titleCase(subject)} website, from our AI site builder`)
      break
  }
  return candidates.find((t) => isValidSubjectTitle(t, subject))
}

export type TitleChoice = {
  arm: TitleArm
  frame: TitleFrame
  subject?: string
  /** Arm B title; undefined for arm A or a control fallback. */
  title?: string
}

/**
 * Deterministic: arm from hash(renderId) % 2; arm B's frame from a separate
 * hash, trying the next frame when one does not fit the 40/70-char rules.
 */
export const chooseTitle = (
  renderId: string,
  prompt: string,
  buildSeconds?: number,
): TitleChoice => {
  const arm = titleArmFor(renderId)
  if (arm === 'A') return { arm, frame: 'control' }
  const subject = extractSubject(prompt)
  if (!subject) return { arm, frame: 'control-fallback' }
  const start =
    mixedHash(`${renderId}|title-frame`) % SUBJECT_TITLE_FRAMES.length
  for (let k = 0; k < SUBJECT_TITLE_FRAMES.length; k++) {
    const frame =
      SUBJECT_TITLE_FRAMES[(start + k) % SUBJECT_TITLE_FRAMES.length]!
    const title = buildSubjectTitle(frame, { subject, prompt, buildSeconds })
    if (title) return { arm, frame, subject, title }
  }
  return { arm, frame: 'control-fallback', subject }
}
