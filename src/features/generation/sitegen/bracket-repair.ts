// bracket repair — deterministic fixes for the bracket-balance faults Mercury
// leaves in generated <script> blocks. Real parse faults logged 2026-10-16
// were all "Unexpected token": a stray closer (`p.style.x=0; }}}`) or a
// statement never closed, so the next line starts unexpectedly. Each
// candidate below is a minimal local edit; the caller keeps the first one
// that parses and discards the rest.

const OPEN: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
const CLOSERS = new Set([')', ']', '}'])

/**
 * Unclosed openers before `end`, innermost last. Skips strings, template
 * text, comments; `${` inside a template counts as an opener whose `}`
 * resumes the template. Regex literals are not tracked — a candidate built
 * on a wrong scan simply fails the caller's parse check.
 */
const openStack = (
  source: string,
  end: number,
  strays: number[] = [],
): string[] => {
  const stack: string[] = []
  let i = 0
  while (i < end) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '/' && next === '/') {
      const nl = source.indexOf('\n', i)
      i = nl < 0 ? end : nl
      continue
    }
    if (c === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2)
      i = close < 0 ? end : close + 2
      continue
    }
    if (c === '"' || c === "'") {
      i++
      while (i < end && source[i] !== c && source[i] !== '\n') {
        if (source[i] === '\\') i++
        i++
      }
      i++
      continue
    }
    if (c === '`' || (c === '}' && stack.at(-1) === '${')) {
      if (c === '}') stack.pop()
      i++
      while (i < end && source[i] !== '`') {
        if (source[i] === '\\') i += 2
        else if (source[i] === '$' && source[i + 1] === '{') {
          stack.push('${')
          i += 2
          break
        } else i++
      }
      if (source[i] === '`') i++
      continue
    }
    if (c in OPEN) stack.push(c)
    else if (CLOSERS.has(c) && stack.length > 0 && stack.at(-1) !== '${')
      stack.pop()
    else if (CLOSERS.has(c) && stack.length === 0) strays.push(i)
    i++
  }
  return stack
}

const closersFor = (stack: string[]): string =>
  stack
    .filter((open) => open !== '${')
    .reverse()
    .map((open) => OPEN[open])
    .join('')

/** Candidate repairs for a parse fault at absolute offset `pos`. */
export const bracketRepairCandidates = (
  source: string,
  pos: number,
): string[] => {
  const candidates: string[] = []
  // 1. stray closers where the parser choked: `x=0; }}}` — drop 1…n of the run
  let run = pos
  while (run < source.length && CLOSERS.has(source[run])) run++
  for (let end = pos + 1; end <= run; end++)
    candidates.push(source.slice(0, pos) + source.slice(end))
  // 2. a body never closed before the next top-level declaration: a column-0
  //    `const drawChart = …` met with `renderProducts`'s `{` still open, and
  //    candidate 3 closed it at the end instead, so init() ran inside a
  //    function nothing called (dashboard, breadth run 100). Close what is
  //    open before each such line, then drop the closers that leaves unmatched
  let split = source
  for (let at = 0; ;) {
    const m = /\n(?=(?:const|let|var|function|class|async function)\b)/g
    m.lastIndex = at
    const hit = m.exec(split)
    if (!hit) break
    // only a one-line body: what the previous line opened and left open, when
    // that line does not itself end on an opener (unindented multi-line bodies
    // keep their declarations)
    const prev = split.lastIndexOf('\n', hit.index - 1) + 1
    const before = openStack(split, prev)
    const after = openStack(split, hit.index)
    const opened =
      !/[{([,]\s*$/.test(split.slice(prev, hit.index)) &&
      after.length > before.length &&
      before.every((o, k) => after[k] === o)
        ? closersFor(after.slice(before.length))
        : ''
    split = split.slice(0, hit.index) + opened + split.slice(hit.index)
    at = hit.index + opened.length + 1
  }
  if (split !== source) {
    const strays: number[] = []
    openStack(split, split.length, strays)
    candidates.push(
      strays.reduceRight((t, i) => t.slice(0, i) + t.slice(i + 1), split),
    )
  }
  // 3. statement never closed: insert the missing closers where the next
  //    statement starts (end of the previous line)
  const missing = closersFor(openStack(source, pos))
  if (missing) {
    const lineStart = source.lastIndexOf('\n', pos - 1)
    const at = lineStart > 0 ? lineStart : pos
    candidates.push(source.slice(0, at) + missing + source.slice(at))
  }
  // 4. block cut short: close everything still open at the end
  const atEnd = closersFor(openStack(source, source.length))
  if (atEnd) candidates.push(source + atEnd)
  return candidates
}
