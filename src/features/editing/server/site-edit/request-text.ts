/**
 * Reading the user's request: which part LOCATES the target and which part
 * is the NEW value. Only the locator may drive scoping — in "change the hero
 * headline to Chiya & Momo", "Chiya & Momo" is what to write, not where.
 */

const QUOTE = `["“”'‘’\`]`

/** "change 'A' to 'B'", "'A' → 'B'", "'A' ko 'B' kar do", "A से B कर दो"... */
export const parseExplicitReplacement = (
  instruction: string,
): { from: string; to: string } | undefined => {
  const text = instruction.trim()
  const quoted = new RegExp(
    `${QUOTE}([^"“”'‘’\`]{1,200})${QUOTE}\\s*(?:to|with|into|→|->|=>|ko|को|se|से|by)\\s*${QUOTE}([^"“”'‘’\`]{1,300})${QUOTE}`,
    'i',
  ).exec(text)
  if (quoted?.[1] && quoted[2])
    return { from: quoted[1].trim(), to: quoted[2].trim() }
  // Unquoted values are only trusted when they carry a digit (prices,
  // times, years, phone numbers): words are too ambiguous.
  // An optional currency, then a number / time / year ("₹80", "रु ३५",
  // "07:00 AM", "2025").
  const valued = String.raw`((?:[₹$€£]|(?:rs|inr|npr|रु|रू)\.?\s?)?\p{Nd}[\p{Nd}.,:]*(?:\s?(?:AM|PM|am|pm))?)`
  const patterns = [
    new RegExp(`\\bfrom\\s+${valued}\\s+to\\s+${valued}(?=\\s|$|[.,!])`, 'iu'),
    new RegExp(
      `(?:^|\\s)${valued}\\s+(?:se|से)\\s+${valued}\\s+(?:kar|कर|ho|हो)`,
      'iu',
    ),
    new RegExp(
      `(?:^|\\s)${valued}\\s+(?:ko|को)\\s+${valued}\\s+(?:kar|कर|bana|बना)`,
      'iu',
    ),
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match?.[1] && match[2]) {
      return { from: match[1].trim(), to: match[2].trim() }
    }
  }
  return undefined
}

/**
 * The request minus its new value: "change the price of X to $55" ->
 * "change the price of X"; "'A' ko 'B' kar do" -> "'A' ko". Requests with no
 * recognisable new value are returned unchanged.
 */
export const locatorText = (instruction: string): string => {
  const explicit = parseExplicitReplacement(instruction)
  if (explicit) {
    const at = instruction.lastIndexOf(explicit.to)
    if (at > 0)
      return `${instruction.slice(0, at)}${instruction.slice(at + explicit.to.length)}`.trim()
  }
  const patterns = [
    // English: "... to <value>", "... say <value>", "... into <value>"
    /^(.*\S)\s+(?:to|into|say|says|read|reads|as)\s+["“'‘]?[^"“”'‘’]*["”'’]?\s*$/iu,
    // Hinglish: "... ko <value> kar do / bana do"
    /^(.*?\s(?:ko|se))\s+.+?\s+(?:kar|bana|badal)\s*(?:do|dijiye|dena|de)?\s*$/iu,
    // Hindi: "... को <value> कर दो / बना दो"
    /^(.*?\s(?:को|से))\s+.+?\s+(?:कर|बना|बदल)\s*(?:दो|दें|दीजिए|देना)?\s*$/u,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(instruction.trim())
    if (match?.[1] && match[1].length >= 6) return match[1]
  }
  return instruction
}
