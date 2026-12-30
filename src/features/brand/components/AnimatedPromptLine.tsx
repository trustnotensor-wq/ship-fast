import { useMemo } from 'react'

const CHAR_STAGGER_MS = 120
const MAX_STAGGER_MS = 9000

const splitGraphemes = (text: string): string[] => {
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        locale: string,
        options: { granularity: 'grapheme' },
      ) => { segment: (value: string) => Iterable<{ segment: string }> }
    }
  ).Segmenter
  if (!Segmenter) return Array.from(text)
  const segmenter = new Segmenter('en', { granularity: 'grapheme' })
  return Array.from(segmenter.segment(text), (part) => part.segment)
}

export const AnimatedPromptLine = ({ text }: { text: string }) => {
  // Split into words first so wrapping never breaks a word in half — letters
  // inside a word are inline-block, words are the wrappable units.
  const words = useMemo(
    () => text.split(/(\s+)/).filter((part) => part.length > 0),
    [text],
  )
  let charIndex = 0
  return (
    <p className="sf-shared-brand-logo__prompt-line" aria-label={text}>
      {words.map((word, wordIndex) =>
        /^\s+$/.test(word) ? (
          <span key={wordIndex} aria-hidden="true">
            {' '}
          </span>
        ) : (
          <span key={wordIndex} className="sf-prompt-word" aria-hidden="true">
            {splitGraphemes(word).map((char, charIdx) => {
              const delay = Math.min(
                charIndex++ * CHAR_STAGGER_MS,
                MAX_STAGGER_MS,
              )
              return (
                <span
                  key={charIdx}
                  className="sf-prompt-char"
                  style={{ animationDelay: `${delay}ms` }}
                >
                  {char}
                </span>
              )
            })}
          </span>
        ),
      )}
    </p>
  )
}
