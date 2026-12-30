/**
 * On-device prompt-completion model — types and semver helpers.
 *
 * The model decides whether the text in the prompt box is a FINISHED
 * generation request ("the user is done typing") so the app can start
 * speculative generation immediately — no debounce, no server round-trip.
 *
 * The weights are NOT bundled: they are downloaded eagerly on first page
 * load, verified by sha256, and cached forever in the Cache Storage under a
 * versioned URL. Updates ship as a new semver version in the manifest; the
 * client re-downloads only when the version changes. See
 * `specs/on-device-prompt-completion-and-speculation.md`.
 */

export const COMPLETION_MODEL_FORMAT = 'pcm-fthash-mlp/1'

/** Names of the int8-quantized tensors inside a model artifact. */
export type CompletionTensorName =
  | 'eW1' // word-unigram embeddings   [hW1 * dim]
  | 'eW2' // word-bigram embeddings    [hW2 * dim]
  | 'eWt' // trailing-word embeddings  [hWt * dim]
  | 'eCt' // trailing-char embeddings  [hCt * dim]
  | 'W1' // MLP input->hidden         [(4*dim + dense) * hidden], row-major
  | 'b1' // MLP hidden bias           [hidden]
  | 'W2' // MLP hidden->logit         [hidden]

export interface CompletionTensor {
  /** base64-encoded int8 values (symmetric quantization). */
  b64: string
  /** Dequantization scale: value = int8 * scale. */
  scale: number
}

export interface CompletionModelArtifact {
  /** Format identifier; the major part is the compatibility contract. */
  format: string
  /** Semantic version of the model weights (MAJOR.MINOR.PATCH). */
  version: string
  sizes: {
    hW1: number
    hW2: number
    hWt: number
    hCt: number
    dim: number
    hidden: number
    dense: number
  }
  /** Platt calibration: P = sigmoid(a * logit + b). */
  platt: { a: number; b: number }
  /** Decision policy picked on validation typing sessions. */
  policy: {
    theta: number
    tauMs: number
    floor: number
    maxIdleMs: number
  }
  b2: number
  tensors: Record<CompletionTensorName, CompletionTensor>
}

/** The manifest lives at /models/prompt-completion/manifest.json. */
export interface CompletionModelManifest {
  model: string
  version: string
  url: string
  sha256: string
  bytes: number
}

export type ParsedSemver = [number, number, number]

/** Parse "1.2.3" into [1,2,3]; null when the string is not semver. */
export function parseSemver(version: string): ParsedSemver | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())
  if (match === null) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** -1 when a < b, 0 when equal, 1 when a > b. Null when either is invalid. */
export function compareSemver(a: string, b: string): number | null {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (pa === null || pb === null) return null
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1
  }
  return 0
}
