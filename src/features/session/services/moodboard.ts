export const MOODBOARD_OPTIONS = {
  tone: ['calm-minimal', 'editorial', 'playful', 'bold', 'premium'],
  colorTreatment: ['neutral', 'warm', 'cool', 'muted', 'high-contrast'],
  typography: [
    'clean-sans',
    'editorial-serif',
    'expressive-display',
    'technical-mono',
    'mixed',
  ],
  density: ['compact', 'balanced', 'airy'],
  imagery: [
    'photographic',
    'illustrated',
    'abstract-textural',
    'product-interface',
    'none',
  ],
} as const

type MoodboardOptionKey = keyof typeof MOODBOARD_OPTIONS

export type Moodboard = {
  [Key in MoodboardOptionKey]?: (typeof MOODBOARD_OPTIONS)[Key][number]
} & {
  direction?: string
}

const MOODBOARD_KEYS = new Set<string>([
  ...Object.keys(MOODBOARD_OPTIONS),
  'direction',
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export class MoodboardValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MoodboardValidationError'
  }
}

const normalizeDirection = (direction: string): string =>
  direction.trim().replace(/\s+/g, ' ')

const isTone = (value: unknown): value is NonNullable<Moodboard['tone']> =>
  typeof value === 'string' &&
  MOODBOARD_OPTIONS.tone.some((option) => option === value)

const isColorTreatment = (
  value: unknown,
): value is NonNullable<Moodboard['colorTreatment']> =>
  typeof value === 'string' &&
  MOODBOARD_OPTIONS.colorTreatment.some((option) => option === value)

const isTypography = (
  value: unknown,
): value is NonNullable<Moodboard['typography']> =>
  typeof value === 'string' &&
  MOODBOARD_OPTIONS.typography.some((option) => option === value)

const isDensity = (
  value: unknown,
): value is NonNullable<Moodboard['density']> =>
  typeof value === 'string' &&
  MOODBOARD_OPTIONS.density.some((option) => option === value)

const isImagery = (
  value: unknown,
): value is NonNullable<Moodboard['imagery']> =>
  typeof value === 'string' &&
  MOODBOARD_OPTIONS.imagery.some((option) => option === value)

export const normalizeMoodboard = (value: unknown): Moodboard | undefined => {
  if (value === undefined) return undefined
  if (!isRecord(value)) {
    throw new MoodboardValidationError('Moodboard must be an object.')
  }

  for (const key of Object.keys(value)) {
    if (!MOODBOARD_KEYS.has(key)) {
      throw new MoodboardValidationError(
        `Moodboard field \"${key}\" is not supported.`,
      )
    }
  }

  const moodboard: Moodboard = {}
  if (value.tone !== undefined) {
    if (!isTone(value.tone)) {
      throw new MoodboardValidationError('Moodboard tone is not supported.')
    }
    moodboard.tone = value.tone
  }
  if (value.colorTreatment !== undefined) {
    if (!isColorTreatment(value.colorTreatment)) {
      throw new MoodboardValidationError(
        'Moodboard colorTreatment is not supported.',
      )
    }
    moodboard.colorTreatment = value.colorTreatment
  }
  if (value.typography !== undefined) {
    if (!isTypography(value.typography)) {
      throw new MoodboardValidationError(
        'Moodboard typography is not supported.',
      )
    }
    moodboard.typography = value.typography
  }
  if (value.density !== undefined) {
    if (!isDensity(value.density)) {
      throw new MoodboardValidationError('Moodboard density is not supported.')
    }
    moodboard.density = value.density
  }
  if (value.imagery !== undefined) {
    if (!isImagery(value.imagery)) {
      throw new MoodboardValidationError('Moodboard imagery is not supported.')
    }
    moodboard.imagery = value.imagery
  }

  if (value.direction !== undefined) {
    if (typeof value.direction !== 'string') {
      throw new MoodboardValidationError('Moodboard direction must be text.')
    }
    const direction = normalizeDirection(value.direction)
    if (direction.length > 800) {
      throw new MoodboardValidationError(
        'Moodboard direction must be 800 characters or fewer.',
      )
    }
    if (direction) moodboard.direction = direction
  }

  return Object.keys(moodboard).length > 0 ? moodboard : undefined
}

const titleCase = (value: string): string =>
  value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

export const formatMoodboardPromptBlock = (
  moodboard: Moodboard | undefined,
): string[] => {
  if (moodboard === undefined) return []

  const lines = ['Moodboard direction:']
  if (moodboard.tone) lines.push(`- Tone: ${titleCase(moodboard.tone)}`)
  if (moodboard.colorTreatment) {
    lines.push(`- Color treatment: ${titleCase(moodboard.colorTreatment)}`)
  }
  if (moodboard.typography) {
    lines.push(`- Typography: ${titleCase(moodboard.typography)}`)
  }
  if (moodboard.density) {
    lines.push(`- Density: ${titleCase(moodboard.density)}`)
  }
  if (moodboard.imagery) {
    lines.push(`- Imagery: ${titleCase(moodboard.imagery)}`)
  }
  if (moodboard.direction)
    lines.push(`- Additional direction: ${moodboard.direction}`)
  lines.push(
    'Use this Moodboard only to guide palette, typography, spacing, imagery, and visual rhythm. Create an original site; do not copy brands, text, logos, artwork, or page structure from any reference.',
  )
  return lines
}
