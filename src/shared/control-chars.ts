// Control-character checks as explicit codepoint comparisons — regex
// literals containing \u00xx ranges trip no-control-regex linters.
export const hasUnsupportedControlChar = (value: string): boolean =>
  [...value].some((ch) => {
    const cp = ch.codePointAt(0) ?? 0
    return (
      (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) || cp === 0x7f
    )
  })

export const hasControlOrWhitespace = (value: string): boolean =>
  [...value].some((ch) => (ch.codePointAt(0) ?? 0) <= 0x20 || /\s/.test(ch))

export const stripControlAndSpace = (value: string): string =>
  [...value].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x20).join('')
