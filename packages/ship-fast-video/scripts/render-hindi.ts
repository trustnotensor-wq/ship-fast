/**
 * Example: render a Hindi showcase video.
 * Just pass reactionLanguage='hi' — the pipeline auto-resolves
 * voice files and subtitles from the pre-generated manifest.
 */
import {
  renderGenerationVideo,
  type VideoInputProps,
} from '../src/render-pipeline.ts'
import { getReactionVoice } from '../src/reaction-voices.ts'

async function main() {
  const language = process.argv[2] ?? 'hi'

  // Auto-resolve voice config from manifest
  const voice = await getReactionVoice(language)

  const props: VideoInputProps = {
    promptText:
      'एक AI आधारित परियोजना प्रबंधन उपकरण के लिए SaaS लैंडिंग पेज, डार्क थीम के साथ',
    siteUrl: 'ship-fast.ai',
    brandName: 'Ship Fast',
    logo: 'assets/logo-horizontal.png',
    reactionLanguage: language,
    reactionVoiceLine1: voice.voiceLine1,
    reactionVoiceLine2: voice.voiceLine2,
    reactionVoiceLine1Duration: voice.line1DurationFrames,
    reactionVoiceLine2Duration: voice.line2DurationFrames,
    ...(voice.showSubtitles
      ? {
          reactionSubtitleLine1: voice.subtitleLine1,
          reactionSubtitleLine2: voice.subtitleLine2,
        }
      : {}),
  }

  console.log(`🎙️  Language: ${language}, subtitles: ${voice.showSubtitles}`)
  const result = await renderGenerationVideo(props)
  console.log(JSON.stringify(result))
}

main().catch((err) => {
  console.error('❌ Render failed:', err)
  process.exit(1)
})
