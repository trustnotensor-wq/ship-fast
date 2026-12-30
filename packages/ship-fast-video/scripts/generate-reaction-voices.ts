/**
 * Pre-generate TTS reaction voice files for all 22 Indian scheduled languages + English.
 *
 * Run once (offline) to produce static MP3 assets:
 *   bun run packages/ship-fast-video/scripts/generate-reaction-voices.ts
 *
 * Output:
 *   public/assets/reaction-{lang}-line1.mp3
 *   public/assets/reaction-{lang}-line2.mp3
 *   public/assets/reaction-manifest.json  (file paths + durations)
 *
 * English line 2 differs ("You have to try this." vs "And it kept the language!")
 * English has no subtitles. All Indian languages get English subtitles.
 * Non-Indian/non-English languages (French, etc.) fall back to English audio.
 */

import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import {
  REACTION_LINES,
  SUBTITLE_LINE1,
  SUBTITLE_LINE2,
} from '../src/reaction-lines.ts'

const OPENAI_API_KEY = process.env.OPENAI_API_KEY!
const GEMINI_API_KEY = process.env.GEMINI_API_KEY!
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY!
const ASSETS_DIR = path.resolve(import.meta.dirname, '..', 'public', 'assets')

// Lines, translations, providers and voices live in src/reaction-lines.ts
// (claim-safe: no numbers or seconds words — enforced by its test).
const LANGUAGES = REACTION_LINES

/**
 * Gemini TTS models in preference order. The free tier allows ~10 requests
 * per model per day; when one is exhausted (429 with a retryDelay of hours)
 * the next model is used with the same voice name.
 */
const GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
  'gemini-3.8-flash-lite-tts',
]
let geminiModelIndex = 0

const durationFrames = async (file: string): Promise<number> => {
  const { execFileSync } = await import('node:child_process')
  const out = execFileSync('ffprobe', [
    '-v',
    'quiet',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    file,
  ])
    .toString()
    .trim()
  return Math.round(parseFloat(out) * 30) // seconds → frames at 30fps
}

/**
 * Gemini TTS (default since 2026-10-19: the OpenAI key's credit is exhausted
 * and no ElevenLabs key exists in Infisical). One voice for every language;
 * the model reads the script of the text. Returns 24 kHz PCM, encoded to MP3.
 */
async function generateTTS_Gemini(
  text: string,
  outPath: string,
  voice = 'Leda',
): Promise<number> {
  // Transient 5xx / empty audio / per-minute quota (429): retry.
  for (let attempt = 1; ; attempt++) {
    try {
      return await geminiOnce(text, outPath, voice)
    } catch (err) {
      if (attempt >= 12) throw err
      const wait = Number(
        /"retryDelay":\s*"(\d+)s"/.exec(String(err))?.[1] ?? 0,
      )
      if (wait > 120) {
        // Daily quota for this model is gone — move to the next model.
        geminiModelIndex++
        if (geminiModelIndex >= GEMINI_TTS_MODELS.length) throw err
        console.warn(
          `  ${GEMINI_TTS_MODELS[geminiModelIndex - 1]} exhausted → ${GEMINI_TTS_MODELS[geminiModelIndex]}`,
        )
        continue
      }
      // Per-minute quota / transient error: honour retryDelay.
      console.warn(`  retry ${attempt}: ${String(err).slice(0, 80)}`)
      await new Promise((r) =>
        setTimeout(r, Math.max(wait + 2, 3 * attempt) * 1000),
      )
    }
  }
}

async function geminiOnce(
  text: string,
  outPath: string,
  voice: string,
): Promise<number> {
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODELS[geminiModelIndex]}:generateContent`,
    {
      method: 'POST',
      signal: AbortSignal.timeout(90_000),
      headers: {
        'x-goog-api-key': GEMINI_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          {
            // Text only: style directives ("Say excitedly: …") were read
            // aloud by this model (whisper-checked), so none are sent.
            parts: [{ text }],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          },
        },
      }),
    },
  )
  if (!resp.ok) {
    throw new Error(
      `Gemini TTS failed for "${text.slice(0, 30)}...": ${resp.status} ${await resp.text()}`,
    )
  }
  const data = (await resp.json()) as {
    candidates?: {
      content?: { parts?: { inlineData?: { data?: string } }[] }
    }[]
  }
  const b64 = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)
    ?.inlineData?.data
  if (!b64)
    throw new Error(`Gemini TTS returned no audio for "${text.slice(0, 30)}"`)
  const pcmPath = `${outPath}.pcm`
  await fs.writeFile(pcmPath, Buffer.from(b64, 'base64'))
  const { execFileSync } = await import('node:child_process')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    's16le',
    '-ar',
    '24000',
    '-ac',
    '1',
    '-i',
    pcmPath,
    // Trim leading/trailing silence so durations match the spoken line.
    '-af',
    'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse',
    '-ar',
    '44100',
    '-b:a',
    '128k',
    outPath,
  ])
  await fs.rm(pcmPath, { force: true })
  return durationFrames(outPath)
}

async function generateTTS_OpenAI(
  text: string,
  outPath: string,
  voice = 'nova',
  speed = 0.85,
): Promise<number> {
  const resp = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'tts-1',
      voice,
      input: text,
      speed,
    }),
  })
  if (!resp.ok) {
    throw new Error(
      `OpenAI TTS failed for "${text.slice(0, 30)}...": ${resp.status} ${await resp.text()}`,
    )
  }
  const buf = await resp.arrayBuffer()
  await fs.writeFile(outPath, new Uint8Array(buf))

  // Get duration via ffprobe
  const { execSync } = await import('node:child_process')
  try {
    const out = execSync(
      `ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${outPath}"`,
    )
      .toString()
      .trim()
    return Math.round(parseFloat(out) * 30) // convert seconds to frames at 30fps
  } catch {
    return Math.round((buf.byteLength / 16000) * 30) // rough estimate
  }
}

async function generateTTS_ElevenLabs(
  text: string,
  outPath: string,
  voiceId: string,
): Promise<number> {
  const resp = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': ELEVENLABS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.35,
          similarity_boost: 0.75,
          style: 0.45,
          use_speaker_boost: true,
        },
      }),
    },
  )
  if (!resp.ok) {
    throw new Error(
      `ElevenLabs TTS failed for "${text.slice(0, 30)}...": ${resp.status} ${await resp.text()}`,
    )
  }
  const buf = await resp.arrayBuffer()
  await fs.writeFile(outPath, new Uint8Array(buf))

  const { execSync } = await import('node:child_process')
  try {
    const out = execSync(
      `ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${outPath}"`,
    )
      .toString()
      .trim()
    return Math.round(parseFloat(out) * 30)
  } catch {
    return Math.round((buf.byteLength / 16000) * 30)
  }
}

async function main() {
  if (!GEMINI_API_KEY && !OPENAI_API_KEY && !ELEVENLABS_API_KEY) {
    console.error(
      'GEMINI_API_KEY, OPENAI_API_KEY or ELEVENLABS_API_KEY must be set',
    )
    process.exit(1)
  }

  // Allow regenerating a single language, e.g. --lang en
  const langFlag = process.argv.find((a) => a.startsWith('--lang='))
  const targetLang = langFlag?.split('=')[1]
  const languages = targetLang
    ? LANGUAGES.filter((l) => l.code === targetLang)
    : LANGUAGES

  if (targetLang && languages.length === 0) {
    console.error(`Unknown language code: ${targetLang}`)
    process.exit(1)
  }

  // Optional override: --voice-id=XYZ forces ElevenLabs voice for English
  const voiceIdFlag = process.argv.find((a) => a.startsWith('--voice-id='))
  const overrideVoiceId = voiceIdFlag?.split('=')[1]

  await fs.mkdir(ASSETS_DIR, { recursive: true })

  // Load existing manifest so we preserve untouched languages when regenerating one
  const manifestPath = path.join(ASSETS_DIR, 'reaction-manifest.json')
  const existingManifest = JSON.parse(
    await fs.readFile(manifestPath, 'utf-8').catch(() => '{}'),
  ) as Record<string, unknown>

  type ManifestEntry = {
    voiceLine1: string
    voiceLine2: string
    line1DurationFrames: number
    line2DurationFrames: number
    subtitleLine1?: string
    subtitleLine2?: string
    showSubtitles: boolean
  }
  const manifest: Record<string, ManifestEntry> = {
    ...(existingManifest as Record<string, ManifestEntry>),
  }

  let count = 0
  const line1Only = process.argv.includes('--line1-only')
  const total = languages.length * (line1Only ? 1 : 2)

  for (const lang of languages) {
    const isEnglish = lang.code === 'en'
    const line1Path = path.join(ASSETS_DIR, `reaction-${lang.code}-line1.mp3`)
    const line2Path = path.join(ASSETS_DIR, `reaction-${lang.code}-line2.mp3`)

    console.log(`\n[${lang.code}] ${lang.name}...`)
    const provider = lang.provider ?? 'gemini'
    const voiceId = overrideVoiceId ?? lang.voiceId
    const speak = (text: string, out: string) =>
      provider === 'elevenlabs' && voiceId
        ? generateTTS_ElevenLabs(text, out, voiceId)
        : provider === 'openai'
          ? generateTTS_OpenAI(text, out, lang.voice, lang.speed)
          : generateTTS_Gemini(text, out, lang.voice)

    console.log(`  Line 1: ${lang.line1.slice(0, 50)}...`)
    const line1Dur = await speak(lang.line1, line1Path)
    count++
    console.log(`  ✓ Line 1 (${line1Dur} frames, ${count}/${total})`)

    // --line1-only: keep the existing line-2 audio + duration (line 2 carries
    // no claim; used when TTS quota only covers line 1).
    const keptLine2 = line1Only
      ? (manifest[lang.code] as ManifestEntry | undefined)?.line2DurationFrames
      : undefined
    if (line1Only && keptLine2 === undefined)
      throw new Error(`--line1-only: no existing line 2 for ${lang.code}`)
    console.log(
      `  Line 2: ${lang.line2.slice(0, 50)}...${line1Only ? ' (kept)' : ''}`,
    )
    const line2Dur = keptLine2 ?? (await speak(lang.line2, line2Path))
    count++
    console.log(`  ✓ Line 2 (${line2Dur} frames, ${count}/${total})`)

    manifest[lang.code] = {
      voiceLine1: `assets/reaction-${lang.code}-line1.mp3`,
      voiceLine2: `assets/reaction-${lang.code}-line2.mp3`,
      line1DurationFrames: line1Dur,
      line2DurationFrames: line2Dur,
      showSubtitles: !isEnglish,
      ...(isEnglish
        ? { subtitleLine1: undefined, subtitleLine2: undefined }
        : { subtitleLine1: SUBTITLE_LINE1, subtitleLine2: SUBTITLE_LINE2 }),
    }
  }

  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2))
  console.log(`\n✅ Manifest: ${manifestPath}`)
  console.log(
    `✅ Generated ${count} TTS files for ${languages.length} language(s)`,
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
