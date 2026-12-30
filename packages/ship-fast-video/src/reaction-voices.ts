/**
 * Reaction voice lookup — picks the right pre-generated TTS files
 * based on the prompt's detected language.
 *
 * All 22 Indian scheduled languages + English are pre-generated as
 * static MP3 files. Non-Indian/non-English languages (French, etc.)
 * fall back to English audio with no subtitles.
 *
 * Manifest: public/assets/reaction-manifest.json
 */

import * as fs from 'node:fs/promises'
import * as path from 'node:path'

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  '..',
  'public',
  'assets',
  'reaction-manifest.json',
)

export type ReactionVoiceConfig = {
  voiceLine1: string
  voiceLine2: string
  line1DurationFrames: number
  line2DurationFrames: number
  subtitleLine1?: string
  subtitleLine2?: string
  showSubtitles: boolean
}

let manifestCache: Record<string, ReactionVoiceConfig> | null = null

async function loadManifest(): Promise<Record<string, ReactionVoiceConfig>> {
  if (manifestCache) return manifestCache
  const raw = await fs.readFile(MANIFEST_PATH, 'utf-8')
  manifestCache = JSON.parse(raw)
  return manifestCache!
}

/**
 * Get the reaction voice config for a given language code.
 *
 * - Indian scheduled languages → native voice + English subtitles
 * - English → English voice, no subtitles
 * - Other languages (French, German, etc.) → fall back to English, no subtitles
 */
export async function getReactionVoice(
  languageCode: string,
): Promise<ReactionVoiceConfig> {
  const manifest = await loadManifest()

  // Direct match (e.g. 'hi', 'ta', 'en')
  if (manifest[languageCode]) {
    return manifest[languageCode]
  }

  // Fall back to English for any non-Indian language
  return manifest['en']
}

/**
 * Synchronous version — use when the manifest is already loaded
 * or in Remotion render context (no async file reads).
 */
export function getReactionVoiceSync(
  languageCode: string,
  manifest: Record<string, ReactionVoiceConfig>,
): ReactionVoiceConfig {
  if (manifest[languageCode]) {
    return manifest[languageCode]
  }
  return manifest['en']
}
