/**
 * Spoken reaction lines for the reel (pre-generated TTS, see
 * scripts/generate-reaction-voices.ts) + their English subtitles.
 *
 * Claim safety: line 1 used to say "I made this … in five seconds" — a
 * number the voice-over cannot know. A posted reel spoke "in 5 seconds"
 * while its on-screen hook showed a measured 7.5s. Lines now say "from one
 * prompt" (always true) and carry no number or seconds word in any
 * language; real, measured numbers belong only in on-screen text.
 * Enforced by reaction-lines.test.ts.
 *
 * Translations are hand-written, as before; "prompt" is transliterated.
 * Voiced with Gemini TTS (one voice, all languages) since 2026-10-19 — the
 * OpenAI key used before had no credit and no ElevenLabs key exists.
 */

export type ReactionLineEntry = {
  code: string
  name: string
  line1: string
  line2: string
  /** TTS provider for this language (default: gemini). */
  provider?: 'gemini' | 'openai' | 'elevenlabs'
  /** Gemini / OpenAI voice name. */
  voice?: string
  /** ElevenLabs voice ID (when provider is elevenlabs). */
  voiceId?: string
  /** Playback speed. Only used by OpenAI. */
  speed?: number
}

/** English subtitle shown under every non-English voice line 1. */
export const SUBTITLE_LINE1 =
  'Oh my god, look what I made from one prompt on Ship Fast'
export const SUBTITLE_LINE2 = 'And it kept the language!'

export const REACTION_LINES: ReactionLineEntry[] = [
  {
    code: 'en',
    name: 'English',
    line1:
      'Wait, look at this. I made this whole site from one prompt with Ship Fast.',
    line2: 'You have to try this.',
    // Was ElevenLabs "Jessica" (cgSgspJ2msm6clMCkdW9); no ElevenLabs key
    // exists in Infisical (dev/staging/prod), so English uses the same
    // Gemini voice as every other language.
  },
  {
    code: 'hi',
    name: 'Hindi',
    line1: 'हे भगवान, देखो मैंने Ship Fast पर एक प्रॉम्प्ट से क्या बनाया',
    line2: 'और इसने भाषा बनाए रखी!',
  },
  {
    code: 'bn',
    name: 'Bengali',
    line1: 'হে ভগবান, দেখো আমি Ship Fast-এ একটা প্রম্পট দিয়ে কী তৈরি করেছি',
    line2: 'এবং এটি ভাষা ধরে রেখেছে!',
  },
  {
    code: 'te',
    name: 'Telugu',
    line1: 'ఓ భగవంతా, చూడు, Ship Fast లో ఒక్క ప్రాంప్ట్‌తో నేను ఏమి సృష్టించాను',
    line2: 'మరియు అది భాషను నిలుపుకుంది!',
  },
  {
    code: 'mr',
    name: 'Marathi',
    line1: 'हे भगवंता, पहा मी Ship Fast वर एका प्रॉम्प्टने काय बनवले',
    line2: 'आणि त्याने भाषा टिकवली!',
  },
  {
    code: 'ta',
    name: 'Tamil',
    line1: 'ஓ கடவுளே, பாருங்கள், Ship Fast-இல் ஒரே ஒரு ப்ராம்ப்ட்டில் நான் என்ன உருவாக்கினேன்',
    line2: 'மேலும் அது மொழியை தக்க வைத்தது!',
  },
  {
    code: 'ur',
    name: 'Urdu',
    line1: 'اے خدا، دیکھو میں نے Ship Fast پر ایک پرامپٹ سے کیا بنایا',
    line2: 'اور اس نے زبان برقرار رکھی!',
  },
  {
    code: 'gu',
    name: 'Gujarati',
    line1: 'હે ભગવાન, જુઓ મેં Ship Fast પર એક પ્રોમ્પ્ટથી શું બનાવ્યું',
    line2: 'અને તેણે ભાષા જાળવી રાખી!',
  },
  {
    code: 'kn',
    name: 'Kannada',
    line1: 'ಓ ದೇವರೇ, ನೋಡಿ, Ship Fast ನಲ್ಲಿ ಒಂದೇ ಪ್ರಾಂಪ್ಟ್‌ನಿಂದ ನಾನು ಏನು ಸೃಷ್ಟಿಸಿದೆ',
    line2: 'ಮತ್ತು ಅದು ಭಾಷೆಯನ್ನು ಉಳಿಸಿಕೊಂಡಿದೆ!',
  },
  {
    code: 'or',
    name: 'Odia',
    line1: 'ହେ ଭଗବାନ, ଦେଖନ୍ତୁ ମୁଁ Ship Fast ରେ ଗୋଟିଏ ପ୍ରମ୍ପ୍ଟରୁ କଣ ତିଆରି କଲି',
    line2: 'ଏବଂ ଏହା ଭାଷା ବଜାୟ ରଖିଲା!',
  },
  {
    code: 'pa',
    name: 'Punjabi',
    line1: "ਹੇ ਵਾਹਿਗੁਰੂ, ਵੇਖੋ ਮੈਂ Ship Fast 'ਤੇ ਇੱਕ ਪ੍ਰੌਂਪਟ ਨਾਲ ਕੀ ਬਣਾਇਆ",
    line2: 'ਅਤੇ ਇਸਨੇ ਭਾਸ਼ਾ ਬਰਕਰਾਰ ਰੱਖੀ!',
  },
  {
    code: 'ml',
    name: 'Malayalam',
    line1: 'ഓ ദൈവമേ, നോക്കൂ, Ship Fast-ൽ ഒരൊറ്റ പ്രോംപ്റ്റിൽ നിന്ന് ഞാൻ എന്താണ് നിർമ്മിച്ചത്',
    line2: 'കൂടാതെ അത് ഭാഷ നിലനിർത്തി!',
  },
  {
    code: 'as',
    name: 'Assamese',
    line1: 'হে ঈশ্বৰ, চাওক মই Ship Fast ত এটা প্ৰম্পটেৰে কি সৃষ্টি কৰিলোঁ',
    line2: 'আৰু ই ভাষা বজাই ৰাখিলে!',
  },
  {
    code: 'sa',
    name: 'Sanskrit',
    line1: 'हे प्रभो, पश्य, Ship Fast इत्यत्र एकेन निर्देशेन किम् अहम् अकरवम्',
    line2: 'च इदं भाषाम् अरक्षयत्!',
  },
  {
    code: 'ne',
    name: 'Nepali',
    line1: 'हे भगवान, हेर्नुस् मैले Ship Fast मा एउटा प्रम्प्टबाट के बनाएँ',
    line2: 'र यसले भाषा टिकायो!',
  },
  {
    code: 'sd',
    name: 'Sindhi',
    line1: 'او خدا، ڏسو مون Ship Fast تي هڪ پرامپٽ سان ڇا ٺاهيو',
    line2: '۽ ان ٻولي برقرار رکي!',
  },
  {
    code: 'kok',
    name: 'Konkani',
    line1: 'हे देवा, पळे, मी Ship Fast वर एका प्रॉम्प्टान कितें तयार केलें',
    line2: 'आनी ताणें भाशा दवरली!',
  },
  {
    code: 'mni',
    name: 'Manipuri',
    line1: 'ꯈꯝꯍꯧꯃ ꯏꯁ꯭ꯋꯔ, ꯌꯨꯝꯕ, Ship Fast ꯗ ꯄ꯭ꯔꯣꯝꯞꯠ ꯑꯃꯗꯒꯤ ꯑꯩꯅꯥ ꯀꯔꯤ ꯁꯦꯝꯂꯤ',
    line2: 'ꯑꯃꯗꯤ ꯃꯁꯤꯅꯥ ꯂꯣꯟ ꯀꯟꯅꯕ ꯊꯝꯂꯝ!',
  },
  {
    code: 'doi',
    name: 'Dogri',
    line1: 'हे भगवान, देखो मैंने Ship Fast पर इक प्रॉम्प्ट कन्नै के बनाया',
    line2: 'ते इसने भाषा रख्खी!',
  },
  {
    code: 'brx',
    name: 'Bodo',
    line1: 'हे बिहुंगोर, नायख, मी Ship Fast आव मोनसे प्रम्प्टजों बेसेना बाहाय',
    line2: 'आरो जों भाषा दखल दोन!',
  },
  {
    code: 'sat',
    name: 'Santhali',
    line1:
      'ᱚᱭ ᱢᱟᱨᱟᱝ ᱵᱚᱸᱜᱟ, ᱧᱮᱞ ᱢᱮ, ᱤᱧ ᱫᱚ Ship Fast ᱨᱮ ᱢᱤᱫ ᱯᱨᱚᱢᱯᱴ ᱛᱮ ᱚᱠᱚᱭ ᱛᱮᱭᱟᱨ ᱞᱮᱫᱟ',
    line2: 'ᱟᱨ ᱱᱚᱶᱟ ᱯᱟᱹᱨᱥᱤ ᱫᱚᱭ ᱫᱚᱦᱚ ᱠᱮᱫᱟ!',
  },
  {
    code: 'mai',
    name: 'Maithili',
    line1: 'हे भगवान, देखू हम Ship Fast पर एकटा प्रॉम्प्टसँ की बनौलहुँ',
    line2: 'आ ई भाषा राखलक!',
  },
]
