/**
 * On-device prompt-completion model — inference runtime.
 *
 * Pure functions, no DOM access, SSR-safe. The math here is a byte-exact
 * port of the Python reference (prompt-complete-model workspace:
 * pcm/features.py + pcm/scoring.py); the app-side parity test
 * (`completion-model-runtime.test.ts`) pins it to the exported Python
 * scores, so a drift in either implementation fails CI.
 *
 * Why plain TypeScript instead of WASM: the whole inference is ~4 pooled
 * hash-embedding lookups plus a 57x48 MLP — tens of microseconds per
 * keystroke (see the spec's performance evidence). A WASM runtime would add
 * its own binary download and compile cost for zero measurable gain at this
 * model size.
 */

import { COMPLETION_MODEL_FORMAT, type CompletionModelArtifact } from './types'

// -------------------------------------------------------------- hashing ----

/** FNV-1a 32-bit over the UTF-8 bytes of `key`. */
export function fnv1a(key: string): number {
  const bytes = new TextEncoder().encode(key)
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i += 1) {
    h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0
  }
  return h
}

/** Signed feature hashing: [bucket, sign]. */
export function hashed(key: string, size: number): [number, number] {
  const h = fnv1a(key)
  return [h % size, (h & 0x80000000) !== 0 ? -1 : 1]
}

// ----------------------------------------------------------- tokenizer ----

/** Codepoint ranges whose characters are each their own token (the scripts
 * that write without spaces between words). Mirrors pcm/text.py. */
const SPACELESS_RANGES: Array<[number, number]> = [
  [0x3040, 0x30ff], // Hiragana + Katakana
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0x3400, 0x4dbf], // CJK Extension A
  [0xac00, 0xd7af], // Hangul syllables
  [0x0e01, 0x0e5b], // Thai
  [0x0e81, 0x0edd], // Lao
  [0x1780, 0x17f9], // Khmer
  [0x1000, 0x109f], // Myanmar
]

function isSpaceless(cp: number): boolean {
  for (const [lo, hi] of SPACELESS_RANGES) {
    if (cp >= lo && cp <= hi) return true
  }
  return false
}

function isWordChar(ch: string): boolean {
  if (ch === '_') return true
  return /\p{L}|\p{N}|\p{M}/u.test(ch)
}

/** Unicode word tokens; matras stay attached, CJK splits per codepoint. */
export function tokenizeWords(text: string): string[] {
  const tokens: string[] = []
  let buf = ''
  const flush = (): void => {
    if (buf !== '') {
      tokens.push(buf)
      buf = ''
    }
  }
  for (const ch of text.toLowerCase()) {
    if (!isWordChar(ch)) {
      flush()
      continue
    }
    if (isSpaceless(ch.codePointAt(0) ?? 0)) {
      flush()
      tokens.push(ch)
      continue
    }
    buf += ch
  }
  flush()
  return tokens
}

const SCRIPT_RANGES: Array<[string, number, number]> = [
  ['japan', 0x3040, 0x30ff],
  ['deva', 0x0900, 0x097f],
  ['tamil', 0x0b80, 0x0bff],
  ['telugu', 0x0c00, 0x0c7f],
  ['bengali', 0x0980, 0x09ff],
  ['arabic', 0x0600, 0x06ff],
  ['cyrl', 0x0400, 0x04ff],
  ['greek', 0x0370, 0x03ff],
  ['hebrew', 0x0590, 0x05ff],
  ['han', 0x4e00, 0x9fff],
  ['hangul', 0xac00, 0xd7af],
  ['thai', 0x0e00, 0x0e7f],
]

const SCRIPT_BUCKET: Record<string, number> = {
  latin: 0,
  deva: 1,
  tamil: 1,
  telugu: 1,
  bengali: 1,
  arabic: 2,
  cyrl: 3,
  greek: 3,
  hebrew: 2,
  han: 4,
  japan: 4,
  hangul: 4,
  thai: 5,
}

/** Dominant script family of the first 40 codepoints. */
export function scriptOf(text: string): string {
  const head = Array.from(text.slice(0, 40))
  for (const [name, lo, hi] of SCRIPT_RANGES) {
    for (const ch of head) {
      const cp = ch.codePointAt(0) ?? 0
      if (cp >= lo && cp <= hi) return name
    }
  }
  for (const ch of head) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) return 'latin'
  }
  return 'other'
}

// ------------------------------------------------------- dense features ----

const TERMINAL_RE = /[.!?…。．！？؟।॥]$/
const CONT_OPEN_RE = /[,;:]$/
const OPERATOR_RE = /[=+*/%^&|<>!~@#\\-]$/
const OPEN_BRACKET_RE = /[{(\[]$/

function countCh(s: string, ch: string): number {
  let n = 0
  for (const c of s) if (c === ch) n += 1
  return n
}

/** The 25 structural flags; order must match pcm/features._dense. */
export function denseFeatures(text: string): number[] {
  const trimmed = text.replace(/\s+$/, '')
  const words = tokenizeWords(text)
  const nChars = Array.from(text).length
  const nWords = words.length
  const f: number[] = []

  f.push(text !== trimmed ? 1 : 0)
  f.push(TERMINAL_RE.test(trimmed) ? 1 : 0)
  f.push(CONT_OPEN_RE.test(trimmed) ? 1 : 0)
  f.push(OPERATOR_RE.test(trimmed) ? 1 : 0)
  f.push(OPEN_BRACKET_RE.test(trimmed) ? 1 : 0)
  f.push(Math.max(0, countCh(trimmed, '(') - countCh(trimmed, ')')))
  f.push(Math.max(0, countCh(trimmed, '{') - countCh(trimmed, '}')))
  f.push(Math.max(0, countCh(trimmed, '[') - countCh(trimmed, ']')))
  f.push(countCh(trimmed, '"') % 2)
  const noContr = trimmed.replace(/([\p{L}\p{N}_])'/gu, '$1')
  f.push(countCh(noContr, "'") % 2)
  f.push(countCh(trimmed, '`') % 2)
  f.push(Math.min(nChars, 240) / 240)
  f.push(Math.min(nWords, 48) / 48)
  f.push(nChars > 240 ? 1 : 0)
  f.push(text.includes('\n') ? 1 : 0)
  let letters = 0
  for (const ch of text) if (/\p{L}/u.test(ch)) letters += 1
  f.push(letters / Math.max(1, nChars))
  let digits = 0
  for (const ch of text) if (/\p{Nd}/u.test(ch)) digits += 1
  f.push(digits / Math.max(1, nChars))
  f.push(trimmed.endsWith('...') || trimmed.endsWith('…') ? 1 : 0)
  const last = words.length > 0 ? words[words.length - 1] : ''
  const lastLen = Array.from(last).length
  f.push(nWords >= 2 && lastLen >= 1 && lastLen <= 2 ? 1 : 0)
  let anyAlpha = false
  for (const ch of text) {
    if (/\p{L}/u.test(ch)) {
      anyAlpha = true
      break
    }
  }
  f.push(nChars >= 4 && text === text.toUpperCase() && anyAlpha ? 1 : 0)
  const bucket = SCRIPT_BUCKET[scriptOf(text)] ?? 0
  for (let i = 0; i < 5; i += 1) f.push(bucket === i ? 1 : 0)
  return f
}

// ------------------------------------------------------- sparse extract ----

interface Sparse {
  idx: number[]
  sgn: number[]
}

/**
 * The four hashed spaces. Entries are keyed by (bucket, sign) exactly like
 * the Python reference: hash-colliding keys merge into one entry with a
 * summed count, which affects the pooling divisor.
 */
export function extractSpaces(text: string): {
  w1: Sparse
  w2: Sparse
  wt: Sparse
  ct: Sparse
  dense: number[]
} {
  const hW1 = 4096
  const hW2 = 4096
  const hWt = 2048
  const hCt = 4096
  const words = tokenizeWords(text)
  const maps = {
    w1: new Map<string, [number, number, number]>(),
    w2: new Map<string, [number, number, number]>(),
    wt: new Map<string, [number, number, number]>(),
    ct: new Map<string, [number, number, number]>(),
  }
  const add = (
    m: Map<string, [number, number, number]>,
    key: string,
    size: number,
  ): void => {
    const [b, s] = hashed(key, size)
    const mk = `${b}:${s}`
    const cur = m.get(mk)
    if (cur !== undefined) cur[2] += 1
    else m.set(mk, [b, s, 1])
  }

  for (const tok of words) add(maps.w1, '1:' + tok, hW1)
  for (let i = 0; i + 1 < words.length; i += 1) {
    add(maps.w2, '2:' + words[i] + '\x01' + words[i + 1], hW2)
  }
  if (words.length > 0) {
    add(maps.wt, 't1:' + words[words.length - 1], hWt)
    if (words.length >= 2) {
      add(
        maps.wt,
        't2:' + words[words.length - 2] + '\x01' + words[words.length - 1],
        hWt,
      )
    }
    if (text !== text.replace(/\s+$/, '')) {
      add(maps.wt, 't1:' + words[words.length - 1] + '\x01<ws>', hWt)
    }
  }
  const tail = Array.from(text).slice(-16).join('')
  const tailChars = Array.from(tail)
  for (let n = 1; n <= 4; n += 1) {
    if (tailChars.length < n) continue
    const g = tailChars.slice(-n).join('')
    add(maps.ct, `c${n}:` + g, hCt)
  }

  const toSparse = (m: Map<string, [number, number, number]>): Sparse => {
    const idx: number[] = []
    const sgn: number[] = []
    for (const [, [b, s, c]] of m) {
      idx.push(b)
      sgn.push(s * Math.min(c, 3))
    }
    return { idx, sgn }
  }
  return {
    w1: toSparse(maps.w1),
    w2: toSparse(maps.w2),
    wt: toSparse(maps.wt),
    ct: toSparse(maps.ct),
    dense: denseFeatures(text),
  }
}

// --------------------------------------------------------------- scorer ----

export interface CompletionScorer {
  /** Calibrated P(finished generation request | text), 0..1. */
  scoreText(text: string): number
  /** Bayesian text-x-idle fusion: fused(0)=s, fused(->inf)->1 for s>0. */
  fuse(textScore: number, idleMs: number): number
  readonly policy: CompletionModelArtifact['policy']
  readonly version: string
}

/**
 * Bayesian fusion of the text verdict with observed silence. The text score
 * is the prior that the prompt is submittable; every millisecond of silence
 * is evidence that the user has stopped. fused(Dt=0) == s, and fused -> 1
 * as idle grows, so an ambiguous-but-real prompt still fires eventually —
 * bounded by policy.maxIdleMs at the decision layer.
 */
export function fuseWithIdle(
  textScore: number,
  idleMs: number,
  tauMs: number,
  eps = 1e-6,
): number {
  const s = Math.max(textScore, eps)
  const tail = Math.exp(-Math.max(0, idleMs) / tauMs)
  return s / (s + (1 - s) * tail)
}

function sigmoid(z: number): number {
  const c = Math.max(-30, Math.min(30, z))
  return 1 / (1 + Math.exp(-c))
}

function b64ToInt8(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

function dequant(b64: string, scale: number, n: number): Float32Array {
  const bytes = b64ToInt8(b64)
  if (bytes.length !== n) {
    throw new Error(`tensor size mismatch: ${bytes.length} != ${n}`)
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const v = bytes[i] > 127 ? bytes[i] - 256 : bytes[i]
    out[i] = v * scale
  }
  return out
}

/**
 * Build a scorer from a validated artifact. Throws on malformed payloads —
 * the store catches that and degrades to "no model" rather than crashing
 * the page.
 */
export function createCompletionScorer(
  artifact: CompletionModelArtifact,
): CompletionScorer {
  if (artifact.format !== COMPLETION_MODEL_FORMAT) {
    throw new Error(`unsupported model format: ${artifact.format}`)
  }
  const { sizes, platt, policy, b2 } = artifact
  const t = artifact.tensors
  const inDim = 4 * sizes.dim + sizes.dense
  if (sizes.dense !== 25) throw new Error('dense size drift')

  const eW1 = dequant(t.eW1.b64, t.eW1.scale, sizes.hW1 * sizes.dim)
  const eW2 = dequant(t.eW2.b64, t.eW2.scale, sizes.hW2 * sizes.dim)
  const eWt = dequant(t.eWt.b64, t.eWt.scale, sizes.hWt * sizes.dim)
  const eCt = dequant(t.eCt.b64, t.eCt.scale, sizes.hCt * sizes.dim)
  const W1 = dequant(t.W1.b64, t.W1.scale, inDim * sizes.hidden)
  const b1 = dequant(t.b1.b64, t.b1.scale, sizes.hidden)
  const W2 = dequant(t.W2.b64, t.W2.scale, sizes.hidden)

  const pooled = (E: Float32Array, sp: Sparse): Float32Array => {
    const acc = new Float32Array(sizes.dim)
    const n = sp.idx.length
    for (let i = 0; i < n; i += 1) {
      const off = sp.idx[i] * sizes.dim
      const s = sp.sgn[i]
      for (let d = 0; d < sizes.dim; d += 1) acc[d] += s * E[off + d]
    }
    const div = Math.max(n, 1)
    for (let d = 0; d < sizes.dim; d += 1) acc[d] /= div
    return acc
  }

  const logit = (text: string): number => {
    const ex = extractSpaces(text)
    const p1 = pooled(eW1, ex.w1)
    const p2 = pooled(eW2, ex.w2)
    const pt = pooled(eWt, ex.wt)
    const pc = pooled(eCt, ex.ct)
    const x = new Float32Array(inDim)
    x.set(p1, 0)
    x.set(p2, sizes.dim)
    x.set(pt, 2 * sizes.dim)
    x.set(pc, 3 * sizes.dim)
    for (let i = 0; i < sizes.dense; i += 1) x[4 * sizes.dim + i] = ex.dense[i]
    let z = b2
    for (let h = 0; h < sizes.hidden; h += 1) {
      let acc = b1[h]
      for (let i = 0; i < inDim; i += 1) {
        acc += x[i] * W1[i * sizes.hidden + h]
      }
      if (acc > 0) z += acc * W2[h]
    }
    return z
  }

  return {
    scoreText: (text: string): number => {
      if (!text || text.trim() === '') return 0
      return sigmoid(platt.a * logit(text) + platt.b)
    },
    fuse: (textScore: number, idleMs: number): number =>
      fuseWithIdle(textScore, idleMs, policy.tauMs),
    policy,
    version: artifact.version,
  }
}
