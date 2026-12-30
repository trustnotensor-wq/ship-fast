// polish — deterministic markup repairs.
// Media sources remain exactly as supplied by Pexels/Unsplash retrieval.
// Keep authored SVG/CSS logos and product artwork instead of generating images.
import { parse } from 'acorn'

import { repairPageFaults } from './page-repairs'

// a plain rule opened inside a plain rule (not `&` nesting, not in an @-block) means the outer
// one lost its `}`: close it at the start of that line; close whatever is still open at the end
const closeRules = (css: string): string => {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length))
  const count = (c: string) => bare.split(c).length - 1
  if (count('{') <= count('}')) return css
  const stack: ('at' | 'rule')[] = []
  const at: number[] = []
  for (let i = 0; i < bare.length; i++) {
    if (bare[i] === '}') stack.pop()
    if (bare[i] !== '{') continue
    const start =
      Math.max(
        bare.lastIndexOf('}', i - 1),
        bare.lastIndexOf('{', i - 1),
        bare.lastIndexOf(';', i - 1),
      ) + 1
    const sel = bare.slice(start, i).trim()
    if (stack.at(-1) === 'rule' && !/^[&@]/.test(sel)) {
      at.push(Math.max(start, bare.lastIndexOf('\n', i)))
      stack.pop()
    }
    stack.push(
      /^@(?!font-face|page|property|counter-style)/.test(sel) ? 'at' : 'rule',
    )
  }
  let out = css
  for (const p of at.reverse()) out = out.slice(0, p) + '}' + out.slice(p)
  return out + '}'.repeat(stack.length)
}

const LOST_TAGS =
  'li ul ol tr td th dd dt em br hr h1 h2 h3 h4 h5 h6 div span svg path g circle rect line polyline option select thead tbody tfoot table button label input textarea section article header footer nav main figure figcaption strong small img aside form blockquote code pre sup sub picture source video'
    .split(' ')
    .filter((t) => t.length > 1)
// a stray `}` or `;` between rules: `:root { --drip: 0.2 }; }` made "; } body" the next rule's selector, the body's dark
// ground was dropped and a dark-theme job board rendered on white (breadth run 82). At the top level of a stylesheet a `}`
// with nothing open, or a `;` that ends no at-rule, drops everything since the last rule ended: a rule that lost its `{`
// (`* , margin:0; padding:0; }`) is gone either way, and the next rule no longer inherits it as a selector
const strays = (css: string): string => {
  let out = '',
    depth = 0,
    at = false,
    mark = 0
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!
    if (c === '/' && css[i + 1] === '*') {
      const e = css.indexOf('*/', i + 2),
        end = e < 0 ? css.length : e + 2
      out += css.slice(i, end)
      i = end - 1
      continue
    }
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < css.length && css[j] !== c && css[j] !== '\n')
        j += css[j] === '\\' ? 2 : 1
      out += css.slice(i, j + 1)
      i = j
      continue
    }
    if (c === '{') depth++
    else if (c === '}' || (!depth && c === ';')) {
      if (!depth && !(c === ';' && at)) {
        out = out.slice(0, mark)
        continue
      }
      if (c === ';' || !--depth) {
        at = false
        out += c
        mark = out.length
        continue
      }
    } else if (!depth && c === '@') at = true
    out += c
  }
  return out
}
export const polish = (h: string, _vague: string): string => {
  // faults any page can carry (stuck preloader, unloaded Tailwind) — shared with the subpage path
  h = repairPageFaults(h)
  // a page with no declared charset is read as windows-1252 wherever the server sends none: every ’ · – of the church
  // page showed as â€™ Â· â€“ (breadth run 96). The charset goes first in the head
  if (!/<meta\b[^>]*charset/i.test(h))
    h = /<head\b[^>]*>/i.test(h)
      ? h.replace(/<head\b[^>]*>/i, (m) => m + '<meta charset="utf-8">')
      : '<meta charset="utf-8">' + h
  // a title closed with a second `<title>` makes the rest of the document title text: the tea café rendered a blank
  // page (breadth run 104). An unclosed title closes before its first tag
  if (!/<\/title>/i.test(h))
    h = h.replace(/(<title\b[^>]*>)([^<]*)(?:<title>)?/i, '$1$2</title>')
  // a page's own word splitter read `el.innerText.split(' ')` while the headline's lines were still hidden for their reveal:
  // innerText skips hidden text, so it read "" and emptied the hero h1 (charity, breadth run 108). textContent has every word
  h = h.replace(
    /(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_, open: string, js: string, close: string) =>
      open +
      js.replace(
        /\.innerText(\s*\.\s*(?:trim\(\)\s*\.\s*)?split\()/g,
        '.textContent$1',
      ) +
      close,
  )
  // a tag that lost its `<` prints as text: `html+=`\nfigure class="bg-surface …">`` showed the raw markup under a
  // dashboard's table (breadth run 105). A line opening on a tag name and a quoted attribute, closed by `>` with no `<`,
  // is that tag
  h = h.replace(
    /(^|[`>])([ \t]*)((?:div|figure|figcaption|section|article|span|p|ul|ol|li|table|thead|tbody|tr|td|th|header|footer|nav|main|aside|button|a|img|h[1-6]|label|form|input|select|option|strong|em|small)[ \t]+(?:class|id|style|href|src|data-[\w-]+|aria-[\w-]+)="[^"\n]*"[^<>\n]*>)/gm,
    '$1$2<$3',
  )
  // a brand's reserved example domain read as a placeholder in the footer ("hello@rakuan.example.com", breadth run 101):
  // the brand's own label becomes the domain
  h = h.replace(/\b([a-z0-9][a-z0-9-]*)\.example\.(com|org|net)\b/gi, '$1.$2')
  // document.createElement('svg') makes an unknown HTML element that draws nothing: a dashboard's "Daily Revenue vs Target"
  // card showed axis labels over an empty box (breadth run 110). An SVG tag name is created in the SVG namespace
  h = h.replace(
    /document\.createElement\((['"`])(svg|path|circle|rect|line|polyline|polygon|g|ellipse|text|tspan|defs|linearGradient|radialGradient|stop)\1\)/g,
    "document.createElementNS('http://www.w3.org/2000/svg',$1$2$1)",
  )
  // a placeholder split from its `$`: `<span class="tag">$ {p.id.slice(1)}</span>` printed the raw token on every product
  // card (sneakers, breadth run 113). Inside a script, `$ {expr}` is the placeholder it meant
  h = h.replace(
    /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_m, open: string, js: string, close: string) =>
      open +
      js.replace(
        /\$[ \t]+\{([A-Za-z_$][\w$.]*(?:\([^()]*\))?[\w$.]*)\}/g,
        '${$1}',
      ) +
      close,
  )
  // seed data the state never takes: `const SEED = [ten jobs]` beside `const State = { items: [], … }` rendered "0 roles
  // found" under a full filter bar (job board, breadth run 117). A script declaring SEED that never hands it on (only its
  // .length is read) starts State's empty items from it
  h = h.replace(
    /(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_m, open: string, js: string, close: string) =>
      open +
      (/\b(?:const|let|var)\s+SEED\s*=\s*\[/.test(js) &&
      !/(?:[:=(,[]|\.\.\.)\s*SEED\b(?!\s*\.length)|\bSEED\s*\.\s*(?!length\b)\w/.test(
        js,
      )
        ? js.replace(
            /(\bState\s*=\s*\{(?:[^{}]|\{\})*?\bitems\s*:\s*)\[\]/,
            '$1SEED',
          )
        : js) +
      close,
  )
  // a feed that only fills on a timer opens empty: setInterval(logActivity, 3500) with no first call left a dashboard's
  // "Recent Activity" card a void at first look (breadth run 118). A function that adds rows and is never called but by
  // setInterval runs four times first
  h = h.replace(
    /(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_m, open: string, js: string, close: string) =>
      open +
      js.replace(
        /(^|[{;\n]\s*)setInterval\(\s*([A-Za-z_]\w*)\s*,/g,
        (m, pre: string, name: string) => {
          const decl = new RegExp(
            `(function\\s+${name}\\s*\\(\\s*\\)|(?:const|let|var)\\s+${name}\\s*=\\s*(?:function\\s*)?\\(\\s*\\)\\s*(?:=>)?)\\s*\\{`,
          ).exec(js)
          if (!decl) return m
          const body = js.slice(decl.index, decl.index + decl[0].length + 1500)
          const calls =
            js.match(new RegExp(`(?<![\\w$.])${name}\\s*\\(`, 'g'))?.length ?? 0
          return /\.(?:prepend|append|appendChild|insertBefore)\(|insertAdjacentHTML/.test(
            body,
          ) && calls === (decl[1].startsWith('function') ? 1 : 0)
            ? `${pre}try{for(let i=0;i<4;i++)${name}()}catch(e){}setInterval(${name},`
            : m
        },
      ) +
      close,
  )
  // a cursor size written on its triggers: `[data-cursor-label="View"] { width: 68px; height: 68px }` meant the cursor's
  // hover state and squeezed both hero buttons to 68px, "EXPL THE" clipped (luxury fashion, breadth run 117). A rule
  // selecting only the trigger attribute loses its box size
  h = h.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open: string, css: string, close: string) =>
      open +
      css.replace(
        /((?:^|[}\s])(?:\[data-cursor-label[^\]{}]*\]\s*,?\s*)+\{)([^}]*)\}/g,
        (_r, sel: string, body: string) =>
          sel +
          body.replace(
            /(?<![\w-])(?:min-|max-)?(?:width|height)\s*:[^;}]*;?\s*/g,
            '',
          ) +
          '}',
      ) +
      close,
  )
  // words split into spans with nothing between them: `<span>Ten</span><span>songs</span><span>about</span>…` read
  // "Tensongsaboutgreyskies" (band, breadth run 131). Four or more touching one-word spans in a spaced script, words not
  // letters (2.5+ characters on average), take a space where a word or its closing mark meets the next word; code-like
  // pieces (`scene`, `.add(`) and punctuation spans stay attached
  h = h.replace(/(?:<span\b[^<>]*>[^<>\s]+<\/span>){4,}/g, (run) => {
    const words = [...run.matchAll(/<span\b[^<>]*>([^<>\s]+)<\/span>/g)].map(
      (m) => m[1],
    )
    const spaced =
      /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Devanagari}\p{N}\p{P}\p{M}]+$/u
    if (
      !words.every((w) => spaced.test(w)) ||
      words.join('').length / words.length < 2.5
    )
      return run
    return run.replace(
      /(?<=[\p{L}\p{N},.;:!?”’)]<\/span>)(?=<span\b[^<>]*>[\p{L}\p{N}])/gu,
      ' ',
    )
  })
  // path data dropped into an svg as text: `const icon = cat === 'Engineering' ? 'M12 2L2 7…' : …` then
  // `<svg …>${icon}</svg>` drew nothing, a blank square on every job card (job board, breadth run 130). An svg whose only
  // content is a name declared with path-data strings and no markup is that path
  h = h.replace(
    /(<svg\b[^<>]*>)\s*\$\{\s*([A-Za-z_$][\w$]*)\s*\}\s*(<\/svg>)/g,
    (m, open: string, n: string, close: string, at: number) => {
      // the declaration nearest above the svg: the runtime has an `icon` of its own
      const decl = [
        ...h
          .slice(0, at)
          .matchAll(
            new RegExp(
              `\\b(?:const|let|var)\\s+${n.replace(/\$/g, '\\$')}\\s*=([^;\\n]*)`,
              'g',
            ),
          ),
      ].pop()?.[1]
      const strs = decl?.match(/'[^']*'|"[^"]*"/g)?.map((x) => x.slice(1, -1))
      return strs &&
        strs.some((x) =>
          /^[Mm]\s*-?[\d.]+[\s,]+-?[\d.]+[\d\s.,+\-MmLlHhVvCcSsQqTtAaZz]{4,}$/.test(
            x,
          ),
        ) &&
        !strs.some((x) => x.trimStart().startsWith('<'))
        ? `${open}<path d="\${${n}}"/>${close}`
        : m
    },
  )
  // a keyframe that ends on a token nothing sets: `@keyframes grow { to { height: var(--h) } }` with `forwards` left all
  // twelve revenue bars at 0px, an empty chart (dashboard, breadth run 127). A var() the page never defines is dropped
  // from its keyframe, so the animation ends on the element's own value
  h = h.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open: string, css: string, close: string) =>
      open +
      css.replace(
        /@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,
        (kf) =>
          kf.replace(
            /[\w-]+\s*:\s*var\(\s*(--[\w-]+)\s*\)\s*;?/g,
            (d, v: string) =>
              new RegExp(`${v}\\s*:|['"\`]${v}['"\`]`).test(h) ? d : '',
          ),
      ) +
      close,
  )
  // a badge whose class never closed: `<span class="px-2 … ${i.status === 'Active' ? 'bg-emerald…' : ''} …</span>` ran its
  // attribute on into the next cells and the products table lost its columns (dashboard, breadth run 114). A class holding
  // `${…}` that reaches its own closing tag closes there; when every condition tests one value, that value is the label
  h = h.replace(
    /(<(span|div|a|button|p|td|li)\b[^<>"]*\bclass=")([^"<>]*\$\{[^"<>]*?)\s*(<\/\2>)/g,
    (_m, open: string, _t: string, cls: string, close: string) => {
      const subjects = [...cls.matchAll(/\$\{\s*([\w$.]+)\s*===/g)].map(
        (x) => x[1],
      )
      const label =
        subjects.length && subjects.every((x) => x === subjects[0])
          ? '${' + subjects[0] + '}'
          : ''
      return open + cls.replace(/\s+/g, ' ').trim() + '">' + label + close
    },
  )
  // a state object listed its data and then emptied it: `const S={jobs,jobs:[],filterRole:"all"}` — the later key wins, and
  // the job board showed "Showing 0 opportunities" over 6 jobs in its source (breadth run 112). An empty literal repeating
  // the shorthand key right before it goes
  h = h.replace(
    /([{,]\s*)([A-Za-z_$][\w$]*)(\s*,\s*)\2\s*:\s*(?:\[\]|\{\}|""|''|null)(?=\s*[,}])/g,
    '$1$2',
  )
  // a phone number broke between its digit groups: "Appointment: +33 1 42 77 66 / 22" on a call button (luxury, breadth
  // run 111). The number inside a tel: link stays on one line; the label before it may still wrap
  h = h.replace(
    /(<a\b[^>]*\shref=["']tel:[^>]*>)([^<]*?)(\+?\d[\d\s().-]{6,}\d)/gi,
    '$1$2<span style="white-space:nowrap">$3</span>',
  )
  // a section and the empty grid inside it shared an id: getElementById returned the section, so six product cards stacked
  // full-width under it instead of filling the grid (sneakers, breadth run 109). The empty mount keeps the id the script looks up
  for (const [, , id] of [
    ...h.matchAll(/<([a-z][\w-]*)\b[^>]*?\sid="([^"]+)"[^>]*><\/\1>/gi),
  ]) {
    const tag = new RegExp(
      `<([a-z][\\w-]*)\\b([^>]*?)\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"([^>]*)>(<\\/\\1>)?`,
      'gi',
    )
    if ([...h.matchAll(tag)].length > 1)
      h = h.replace(
        tag,
        (m, t: string, a: string, b: string, empty?: string) =>
          empty ? m : `<${t}${a}${b}>`,
      )
  }
  // stock is mood only: a stock clip with player controls is content to watch, so it posed as the owner's own work (a
  // motion designer's "Motion reels" were two Pexels clips with play bars, breadth run 98). It plays as an ambient loop
  h = h.replace(
    /<video\b([^>]*)>((?:(?!<\/video>)[\s\S])*)/gi,
    (m, attrs: string, body: string) =>
      !/videos\.pexels\.com/i.test(attrs + body)
        ? m
        : '<video' +
          attrs.replace(
            /\scontrols(?:=(?:"[^"]*"|'[^']*'|[^\s>]*))?(?=[\s/]|$)/gi,
            '',
          ) +
          ['autoplay', 'muted', 'loop', 'playsinline']
            .filter((a) => !new RegExp('\\s' + a + '\\b', 'i').test(attrs))
            .map((a) => ' ' + a)
            .join('') +
          '>' +
          body,
  )
  // an id passed unquoted to a getElementById wrapper: `$(listings)` handed over the element (named access) and
  // `$(company-grid)` threw on `company`, so the job board's init died with every listing unrendered (breadth run 98).
  // A markup id is quoted when it cannot be a variable (has a dash) or the script never mentions it otherwise
  const ids = new Set(
    [
      ...h
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .matchAll(/\sid=["']([A-Za-z_][\w-]*)["']/g),
    ].map((m) => m[1]),
  )
  h = h.replace(
    /(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (m, open: string, js: string, close: string) => {
      const fns = [
        'document.getElementById',
        ...[
          ...js.matchAll(
            /(?:const|let|var|function)\s+([\w$]+)\s*=?\s*\(?\s*\w+\s*\)?\s*(?:=>)?\s*\{?\s*(?:return\s+)?document\.getElementById\(/g,
          ),
        ].map((w) => w[1]),
      ]
      let out = js
      for (const fn of fns) {
        const call = new RegExp(
          `(^|[^\\w$.])(${fn.replace(/[.$]/g, '\\$&')})\\(\\s*([A-Za-z_][\\w-]*)\\s*\\)`,
          'g',
        )
        out = out.replace(call, (c, pre: string, f: string, id: string) => {
          if (!ids.has(id)) return c
          const bare = id.includes('-')
            ? 0
            : [
                ...out.matchAll(
                  new RegExp(`(^|[^\\w$.#'"\`-])${id}(?![\\w$'"\`:-])`, 'g'),
                ),
              ].length -
              [...out.matchAll(new RegExp(`\\(\\s*${id}\\s*\\)`, 'g'))].length
          return bare > 0 ? c : `${pre}${f}('${id}')`
        })
      }
      return out === js ? m : open + out + close
    },
  )
  // a currency sign before a percentage is decoration, never a price: a coaching page's result cards read ₹ 94.6%,
  // ₹ 1,800+, ₹ 32 (breadth run 98). Where one value of a class does, that class's values all lose the sign
  for (const cls of new Set(
    [...h.matchAll(/class="([^"]+)"[^>]*>\s*\p{Sc}\s?[\d.,]+\s?%/gu)].map(
      (m) => m[1],
    ),
  ))
    h = h.replace(
      new RegExp(
        `(class="${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>\\s*)\\p{Sc}\\s?(?=\\d)`,
        'gu',
      ),
      '$1',
    )
  // a comment that lost its `-->` runs to the next comment's: `<!-- Google font: Delius … |` hid the font links and the
  // whole stylesheet, the page rendered browser-default (waitlist, breadth run 61); others hid a product grid, a listing
  // section, a closing CTA (11 of 3,089 saved pages). Comments never nest, so a `<!--` inside one means the first lost
  // its end: it closes where its own line ends, or before the first tag if that comes sooner. `<!--=` is an attribute
  // name inside a tag, not a comment; a comment with no words before its first tag is commented-out markup, left alone
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|<!--(?![->=])((?:(?!-->)[\s\S])*?)(?=<!--)/g,
    (m, code: string | undefined, body: string) => {
      if (code) return code
      const cut = body.search(/\n|</)
      if (cut >= 0 && !body.slice(0, cut).trim()) return m
      return cut < 0
        ? '<!--' + body + ' -->'
        : '<!--' + body.slice(0, cut).trimEnd() + ' -->' + body.slice(cut)
    },
  )
  h = h.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_, open: string, css: string, close: string) => open + strays(css) + close,
  )
  // a comment that says `-->` mid-sentence: "…(silhouette) --> we create a CSS panel, to avoid fake product photo. -->"
  // closed early and the rest printed beside the product cards (luxury fashion, breadth run 83). Text after a comment's
  // end that runs, with no tag between, to a second `-->` (or its escaped `--&gt;`) right before the next tag is that
  // comment's tail
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(<!--(?:(?!-->)[\s\S])*?-->)[^<]*?--(?:>|&gt;)(?=\s*<)/g,
    (m, code: string | undefined, comment: string | undefined) =>
      code ?? comment ?? m,
  )
  // a CSS comment written in markup: "/* hand-drawn wooden block mark */" printed in the logo (kids shop, breadth run 87).
  // Text that is nothing but a `/* … */` before another element becomes an HTML comment; one that is an element's whole
  // text, or follows a code/pre tag, is a code sample and stays
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(<(?!\/?(?:code|pre|kbd|samp)\b)[^<>]*>\s*)\/\*((?:(?!\*\/)[^<])*?)\*\/(?=\s*<[a-zA-Z!])/g,
    (m, code: string | undefined, gap: string | undefined, note: string) =>
      code ??
      (gap === undefined ? m : `${gap}<!--${note.replace(/--/g, '- -')}-->`),
  )
  // a tag that lost its `<`: 'input type="range" min="0" … &gt;' printed under a salary label (job board, breadth run 89).
  // Text right after a tag that is an element name, attribute pairs (one with a value at least) and a `>` is that tag;
  // after a code/pre/kbd/samp tag it is a code sample and stays
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(<(?!\/?(?:code|pre|kbd|samp)\b)[^<>]*>\s*)((?:input|img|br|hr|source|select|textarea|button|div|span|a|label)(?:\s+[\w:-]+(?:="[^"<>]*")?)+\s*\/?)(?:&gt;|>)/g,
    (m, code: string | undefined, gap: string | undefined, tag: string) =>
      code ?? (gap !== undefined && /="/.test(tag) ? `${gap}<${tag}>` : m),
  )
  // a stray digit glued to a price: the revenue KPI read "5$42,193" (dashboard, breadth run 83). In text, a lone digit
  // right before a currency sign that a figure follows is a seam slip
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(>[^<]*?)(?<![\w.,])\d(?=[$€£₹]\d)/g,
    (m, code: string | undefined, before: string | undefined) =>
      code ?? before ?? m,
  )
  // Mercury often emits the nav logo <img> but drops data-logo — adopt it
  if (!/<img[^>]*data-logo/.test(h)) {
    const navM =
      /<(?:nav|header)\b[^>]*>[\s\S]{0,1500}?<\/(?:nav|header)>/i.exec(h)
    if (navM) {
      const fixed = navM[0].replace(
        /<img\b(?![^>]*data-logo)(?=[^>]*alt="[^"]*(?:logo|mark|icon|brand))/i,
        (t) => t.replace('<img', '<img data-logo'),
      )
      if (fixed !== navM[0])
        h =
          h.slice(0, navM.index) + fixed + h.slice(navM.index! + navM[0].length)
    }
  }
  h = h.replace(/>\s*\\n\s*</g, '><').replace(/>\s*\\n\s*/g, '>')
  // diffusion seam: model drops the '<' on a <br/> mid-text → literal "br/>"
  // text node. Only when flanked by word-char text + a following tag.
  h = h.replace(/(\w)\s+br\s*\/>(\s*<)/g, '$1<br/>$2')
  // an ampersand escaped twice: "लाइव क्लास & amp; परफॉर्मेंस" in a section heading (hindi coaching, breadth run 81),
  // "craft &amp;" (conference, run 35). In markup, outside scripts and styles, `&amp;amp;` and `&amp; amp;` are one `&amp;`
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|&amp;\s?amp;/g,
    (_, code: string | undefined) => code ?? '&amp;',
  )
  // same seam on SVG tags: a bare "svg viewBox=…" / "path d=…" line renders
  // as literal text. Restore '<' when a known svg tag is followed by an
  // attribute and NOT already preceded by one.
  h = h.replace(
    /(^|[>\n])\s*(svg|path|circle|rect|ellipse|line|polyline|polygon|g|defs|use|stop|linearGradient|radialGradient|filter|feTurbulence|feGaussianBlur)\s+((?:viewBox|xmlns|d|cx|cy|r|rx|ry|x|y|x1|x2|y1|y2|points|fill|stroke|offset|stdDeviation|gradientUnits|id|class|opacity|transform|href|width|height|in|result|type|values|baseFrequency|numOctaves)\s*=)/gm,
    '$1<$2 $3',
  )
  // same seam, a space after '<': `< p data-reveal="fade-up" style=…>` printed its own markup as
  // copy (band, breadth run 25). Only outside scripts/styles, where `a < p` is code.
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|<\s+(\/?)(p|div|span|a|h[1-6]|section|article|header|footer|nav|main|ul|ol|li|img|button|figure|figcaption|em|strong|small|label|blockquote|aside)(?=\s+[a-zA-Z-]+=|\s*>)/gi,
    (_m, code: string | undefined, slash: string, tag: string) =>
      code ?? '<' + slash + tag,
  )
  // hand-split line/word masks are inline-blocks: with no space between them the contract's
  // `</span></span> <span class="line-mask">` lost, two lines joined into "LET'S MAKESOMETHING" (brutalist, breadth run 64)
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|<\/span>(?=<span\b[^>]*\bclass="[^"]*\b(?:line|word)-mask\b)/g,
    (_m, code: string | undefined) => code ?? '</span> ',
  )
  // a script-string escape in markup: `Merch<\/h2>` printed as the heading (band, run 29); and an <img> closed
  // before its alt, leaving `alt="…">` as page text (crypto wallet, run 29) — the attributes rejoin the tag.
  // Any opening tag: `<p>The-text="words">築90年…` (café, run 54), `data-reveal-group=""> style="…">` (conference,
  // run 43); these three are the only matches across 2,725 saved pages
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|<\\\/([a-zA-Z][\w-]*>)|(<[a-zA-Z][\w-]*\b[^<>]*?)\s*\/?>(\s*(?:[a-zA-Z-]+="[^"<>]*"\s*)+)\/?>/g,
    (
      m,
      code: string | undefined,
      close: string | undefined,
      img: string | undefined,
      attrs: string | undefined,
    ) =>
      code ??
      (close ? '</' + close : img ? img + ' ' + attrs!.trim() + '>' : m),
  )
  // the same slip with " data" itself dropped: `<a class="brand-mark">-logo>` printed "-logo>" by the wordmark (hotel,
  // breadth run 66) — a `-name>` straight after an opening tag is a data attribute's tail, never copy
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(<[a-zA-Z][\w-]*\b[^<>]*?)>(-[a-z][\w-]*)>/g,
    (_m, code: string | undefined, tag: string, tail: string) =>
      code ?? tag + ' data' + tail + '>',
  )
  // …and with the attribute's whole name dropped: `alt="…">` then `="width:100%; height:75vh; …">` printed under a photo
  // (luxury fashion, breadth run 67). Declarations rejoin as its style; any other nameless value is dropped
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(<[a-zA-Z][\w-]*\b[^<>]*?)\s*\/?>\s*="([^"<>]*)"\s*\/?>/g,
    (_m, code: string | undefined, tag: string, value: string) =>
      code ??
      (/^\s*[a-z-]+\s*:[^;]+(;|$)/i.test(value)
        ? tag + ' style="' + value + '">'
        : tag + '>'),
  )
  // math delimiters around a word label in copy: a stat card printed `$before & after$` (charity, breadth run 69; 1 in
  // 3,505 saved pages). Digit-free, so prices like `$5–$10` stay
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(>[^<]*?)\$([A-Za-z][^$<>\d]{0,40}?)\$/g,
    (_m, code: string | undefined, before: string, label: string) =>
      code ?? before + label,
  )
  // the tail of a lost tag printed as copy, glued to its word: `water theftsquiggle>` (the span's own class; charity,
  // run 58), `onionli>`, `·svg>`, `option>Most Relevant`, `thead>` — the only five words ending in '>' in the visible
  // text of 2,933 saved pages. A word ending in an element name (two letters or more) or a class the page uses, then
  // '>', loses that tail; single-letter tags are left, so `a>b` in copy stays
  const tails = new Set([
    ...LOST_TAGS,
    ...[...h.matchAll(/\bclass="([^"<>]*)"/g)].flatMap((m) =>
      m[1]!.split(/\s+/).filter((c) => c.length > 2),
    ),
  ])
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(>[^<]*?)([A-Za-z][\w-]*)>/g,
    (m, code: string | undefined, run: string, word: string) => {
      if (code) return code
      for (let i = 0; i < word.length; i++)
        if (tails.has(word.slice(i))) return run + word.slice(0, i)
      return m
    },
  )
  // a dropped `">` after a class: `class="hero__cta vinylListen to the record</a> </div> </section>` swallowed the hero's
  // closing tags, so every later section sat in the hero's flex row (band, breadth run 32). A class never holds '<':
  // the tag closes at the camel seam where the copy starts, else just before the '<'
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(\bclass="[^"<>]*?)(?:([a-z0-9])([A-Z][^"<>]*))?(?=<\/?[a-zA-Z])/g,
    (_m, code: string | undefined, head: string, last = '', copy = '') =>
      code ?? head + last + '">' + copy,
  )
  // and mid-text: `Rural Malawi svg width="42" … fill="none">` (an inline squiggle) printed its own tag in the
  // headline (charity, breadth run 27). Only an svg whose attribute run ends in '>' and closes soon after
  h = h.replace(
    /(\w)\s+svg\s+((?:viewBox|xmlns|width|height|fill|class|aria-hidden)\s*=[^<>]*>)(?=[\s\S]{0,3000}?<\/svg>)/g,
    '$1 <svg $2',
  )
  // dropped '>': a void element's tag runs straight into the next tag — the
  // parser then swallows the following tag's attributes into this element
  // (observed: <img ...> eating <article data-beat>, which corrupted chapter
  // detection). '<' can never appear inside a tag outside quoted values. Scripts are not markup: `while(index<source.length)`
  // read as a <source> tag and gained a `>`, a syntax error (breadth run 109)
  h = h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|<(img|br|hr|input|source|meta|link|wbr|area|base|col|embed|track)\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(<)(?=[a-zA-Z!/])/g,
    (m, skip: string | undefined, tag: string, attrs: string, lt: string) =>
      skip ? m : `<${tag}${attrs}>${lt}`,
  )

  // diffusion seam in CSS: `::selection{…color:white; alias:: hsl  img {` lost its `}`, so with CSS
  // nesting every later rule nested under ::selection and the whole page rendered unstyled
  // (perfume, run 23). Only sheets with more `{` than `}` are touched.
  h = h.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open: string, css: string, close: string) =>
      open + closeRules(css) + close,
  )
  // and a bare '(': `box-shadow: (4px 4px 0 var(--line);` opened a block the tokenizer never closed, swallowing every
  // later rule — the ticket tiers lost their grid (conference, breadth run 44). A declaration that opens more '(' than it
  // closes drops its bare ones (a function's '(' follows its name)
  h = h.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open: string, css: string, close: string) =>
      open +
      css.replace(
        /^(\s*[a-z-]+\s*:)([^;{}\n]*);/gm,
        (d, prop: string, val: string) =>
          val.split('(').length > val.split(')').length
            ? prop + val.replace(/(^|[^\w-])\(/g, '$1') + ';'
            : d,
      ) +
      close,
  )

  // `@apply` in a plain <style> is dead CSS: a dashboard's chart bars were styled only that way and the
  // chart read empty (breadth run 25). The Play CDN compiles text/tailwindcss blocks — only when it loads.
  if (/<script\b[^>]*\bsrc=["']https:\/\/cdn\.tailwindcss\.com/i.test(h))
    h = h.replace(
      /<style\b(?![^>]*\btype=)([^>]*)>(?=(?:(?!<\/style>)[\s\S])*?@apply\s)/gi,
      '<style type="text/tailwindcss"$1>',
    )
  // `background: theme('colors.bg')` in a plain <style> is dead CSS too: a job board's body, cards and buttons lost every
  // colour and its dark page rendered white (breadth run 133). Compiled only when each path names a key of the page's
  // config or a v3 default — an unknown path is a compile error, and one error leaves the Play CDN emitting nothing
  if (/<script\b[^>]*\bsrc=["']https:\/\/cdn\.tailwindcss\.com/i.test(h)) {
    const conf = h.match(/tailwind\.config\s*=[\s\S]*?<\/script>/)?.[0] ?? ''
    const known = (seg: string) =>
      /^[\w-]+$/.test(seg) &&
      new RegExp(`[\\s{,]['"]?${seg}['"]?\\s*:`).test(conf)
    const palette =
      /^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black|transparent|current)$/
    const resolves = ([top, a, b, ...more]: string[]) =>
      a !== undefined &&
      more.length === 0 &&
      (known(a) ||
        (top === 'colors' && palette.test(a)) ||
        (top === 'fontFamily' && /^(?:sans|serif|mono)$/.test(a))) &&
      (b === undefined ||
        known(b) ||
        (top === 'colors' && /^(?:50|[1-9]00|950)$/.test(b)))
    h = h.replace(
      /<style\b(?![^>]*\btype=)([^>]*)>((?:(?!<\/style>)[\s\S])*?\btheme\((?:(?!<\/style>)[\s\S])*?)<\/style>/gi,
      (m, attrs: string, css: string) => {
        const paths = [
          ...css.matchAll(/\btheme\(\s*['"]([\w.-]+)['"]\s*\)/g),
        ].map((x) => x[1]!.split('.'))
        return paths.length === css.split(/\btheme\(/).length - 1 &&
          paths.every(resolves)
          ? `<style type="text/tailwindcss"${attrs}>${css}</style>`
          : m
      },
    )
  }
  // `@apply … cursor-pointer group;` is a compile error ("@apply should not be used with the 'group' utility"), and one
  // error leaves the Play CDN emitting no CSS at all: a job board rendered as browser-default Times and blue links
  // (breadth run 84). group and peer are markers for their variants, not utilities: they leave the @apply list. A class
  // cut off mid-token (`py-2.`) is the same unstyled job board (breadth run 104): its trailing separator goes. A shade
  // written onto its palette's name (`bg-atmo700` for the page's own `atmo: { 700: … }`) is too (run 108): it takes the hyphen
  const palettes = new Set(
    [
      ...(
        h.match(/tailwind\.config\s*=[\s\S]*?<\/script>/)?.[0] ?? ''
      ).matchAll(
        /['"]?([A-Za-z][\w-]*)['"]?\s*:\s*\{\s*['"]?(?:50|[1-9]00|950|DEFAULT)['"]?\s*:/g,
      ),
    ].map((m) => m[1]),
  )
  // and a shade the page's own palette never defines (`text-brand-400` for `brand: { 500, 600, … }` — v3's defaults keep
  // every shade, a custom palette only its own) is the same compile error: an unstyled job board, judge 2 (run 136). It
  // takes the nearest shade the palette has
  const defaults =
    /^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)$/
  const shades = new Map(
    [
      ...(
        h.match(/tailwind\.config\s*=[\s\S]*?<\/script>/)?.[0] ?? ''
      ).matchAll(/['"]?([A-Za-z][\w-]*)['"]?\s*:\s*\{([^{}]*)\}/g),
    ]
      .map((m): [string, number[]] => [
        m[1]!,
        [...m[2]!.matchAll(/['"]?(50|[1-9]00|950)['"]?\s*:/g)].map((k) =>
          Number(k[1]),
        ),
      ])
      .filter(([name, ks]) => ks.length > 0 && !defaults.test(name)),
  )
  h = h.replace(
    /@apply\s+([^;{}]*?)\s*(;|(?=\}))/g,
    (_, list: string, end: string) => {
      const kept = list
        .split(/\s+/)
        .map((c) => c.replace(/(?<=\w)[.:/-]+$/, ''))
        .map((c) =>
          c.replace(
            /-([A-Za-z][\w-]*?)(50|[1-9]00|950)((?:\/\d+)?)$/,
            (m, name: string, shade: string, alpha: string) =>
              palettes.has(name) ? `-${name}-${shade}${alpha}` : m,
          ),
        )
        .map((c) =>
          c.replace(
            /-([A-Za-z][\w]*)-(50|[1-9]00|950)((?:\/\d+)?)$/,
            (m, name: string, shade: string, alpha: string) => {
              const ks = shades.get(name)
              if (!ks || ks.includes(Number(shade))) return m
              const near = ks.reduce((a, b) =>
                Math.abs(b - Number(shade)) < Math.abs(a - Number(shade))
                  ? b
                  : a,
              )
              return `-${name}-${near}${alpha}`
            },
          ),
        )
        .filter((c) => c && !/^(?:group|peer)(?:\/[\w-]+)?$/.test(c))
      return kept.length ? `@apply ${kept.join(' ')}${end}` : ''
    },
  )

  // Tailwind v3 stops at `grid-cols-12`: a 31-day heatmap's `grid-cols-31` made no columns, so 31 square cells
  // stacked 19,000px tall (dashboard, breadth run 34) — past 12 the arbitrary-value form builds the same grid.
  // Whole page: that class was set from a script (`grid.className = '…'`)
  h = h.replace(
    /(?<=[\s"'`:])grid-(cols|rows)-(\d+)(?=[\s"'`])/g,
    (m, axis: string, n: string) =>
      Number(n) > 12 ? `grid-${axis}-[repeat(${n},minmax(0,1fr))]` : m,
  )

  // var(--accent) that nothing declares while tailwind.config names `accent: '#38bdf8'`: the revenue line's stroke resolved
  // to none and the chart card read empty (dashboard, breadth run 46) — the config's colour fills the missing property
  const cfg = [
    ...h.matchAll(/tailwind\.config\s*=\s*(\{[\s\S]*?\})\s*<\/script>/g),
  ]
    .map((m) => m[1])
    .join('')
  if (cfg) {
    const declared = new Set(
      [...h.matchAll(/(--[\w-]+)\s*:|setProperty\(\s*["'`](--[\w-]+)/g)].map(
        (m) => m[1] ?? m[2],
      ),
    )
    const decl = [
      ...new Set([...h.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1])),
    ]
      .filter((v) => !declared.has(v) && !v.startsWith('--tw-'))
      .flatMap((v) => {
        const m = new RegExp(
          `[\\s{,]["']?${v.slice(2)}["']?\\s*:\\s*["'](#[0-9a-fA-F]{3,8})["']`,
        ).exec(cfg)
        return m ? [`${v}:${m[1]}`] : []
      })
    if (decl.length)
      h = h.replace(
        /<\/head>/i,
        `<style>:root{${decl.join(';')}}</style></head>`,
      )
  }

  // a tag's own name printed as text just before it opens: `$2,800 ·svg&gt; <svg …>` beside a price (law firm, breadth run 46)
  h = h.replace(
    /[^\s<>]?\b(svg|div|span|section|p|a|img|ul|li|button)&gt;(?=\s*<\1\b)/g,
    '',
  )

  // `data-cursor` marks the custom cursor dot (fixed, hidden on coarse pointers); on <body> it took the whole
  // page with it — a blank capture (fitness, breadth run 26)
  h = h.replace(/<(html|body)\b[^>]*>/gi, (t) =>
    t.replace(
      /\s+data-cursor(?![\w-])(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i,
      '',
    ),
  )

  // a lazy image sized only by its own pixels sits 0×0 in a grid track, never intersects, so never loads: an empty
  // gallery (fitness, breadth run 26); lazy photos parked off-screen in a horizontal track never settle either.
  // A generated page carries ~8 photos, so eager loading costs little
  h = h.replace(
    /(<img\b[^>]*?)\s+loading\s*=\s*(["']?)lazy\2(?=[\s/>])/gi,
    '$1',
  )

  // an inline SVG data URI written raw inside style="…url('…<svg width="40"…')": its first " closed
  // the attribute and the rest of the CSS showed as text in the header (hotel logo, run 22).
  // Percent-encoding the characters that end an attribute or a data URI renders the same everywhere.
  h = h.replace(
    /(url\(\s*(['"]?)data:image\/svg\+xml[^,<]*,)(<svg\b[\s\S]*?<\/svg>)(\2\s*\))/gi,
    (_m, head: string, _q: string, svg: string, tail: string) =>
      head +
      svg.replace(
        /["<>#]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      ) +
      tail,
  )

  // a lookup the markup lacks (`el(`chk${t}`)` → "chkFull Time" vs id
  // chkFullTime) returned null and its .addEventListener threw, aborting the
  // init before render(): job board with zero listings (breadth runs 18–19).
  // Optional chaining only changes the call that would have thrown.
  h = h.replace(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi, (s) =>
    s.replace(/\)\.addEventListener\(/g, ')?.addEventListener('),
  )

  // cdnjs serves Chart.js 4's chart.min.js / chart.js as an ES module: loaded as a
  // classic script it throws on `import` and Chart never exists, leaving the
  // revenue card empty (dashboard, breadth run 139). The UMD build is the global.
  h = h.replace(
    /(cdnjs\.cloudflare\.com\/ajax\/libs\/Chart\.js\/4\.[\d.]+\/)chart(?:\.min)?\.js\b/g,
    '$1chart.umd.min.js',
  )

  // three.js URL imports → importmap + bare specifiers. Direct-URL imports of
  // examples/jsm break: they internally `import from 'three'`, which only an
  // importmap resolves.
  if (
    /from\s+['"]https?:\/\/[^'"]*three@|three\.module\.js|examples\/jsm\//.test(
      h,
    ) &&
    !/type="importmap"/.test(h)
  ) {
    const imap = `<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script>`
    h = h.replace(/<script type="module">/, imap + '\n<script type="module">')
    h = h
      .replace(
        /from\s+['"]https?:\/\/[^'"]*?three\.module\.js['"]/g,
        `from 'three'`,
      )
      .replace(
        /from\s+['"]https?:\/\/[^'"]*?examples\/jsm\//g,
        `from 'three/addons/`,
      )
  }

  return h
}

// a script that defined RENDER and called render() threw "render is not defined" before drawing a thing: a blank
// job board (breadth run 42); `init();` (never written) ran before `load(); bind(); render();`, and
// `addEventListener('resize', updateChart)` sat beside `const updateCharts` — an empty board and an empty dashboard
// (breadth run 45). A name no inline script defines takes its one defined twin (ALL-CAPS, or ± a trailing s); a call
// or handler still undefined is guarded, which changes nothing whenever the name is a function after all. Runs on the
// model's page before assemble(), so runtime scripts stay out of it
const KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'with',
  'return',
  'typeof',
  'function',
  'do',
  'else',
  'new',
  'await',
  'yield',
  'super',
  'import',
])
// `const matchesStack = matchesStack(item.stack, …)` inside the filter shadowed the helper of the same name: a TDZ error
// before a single listing rendered (job board, breadth run 47). The helper — the other declaration — and every call take
// a distinct name; the local keeps the plain one
const unshadow = (s: string): string => {
  for (const [, name] of s.matchAll(
    /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*\1\s*\(/g,
  )) {
    const n = name.replace(/\$/g, '\\$')
    const helper = new RegExp(
      `\\b(const|let|var|function)(\\s+)${n}\\b(?!\\s*=\\s*${n}\\s*\\()`,
      'g',
    )
    if (!helper.test(s) || new RegExp(`\\b${n}Fn\\b`).test(s)) continue
    s = s
      .replace(helper, `$1$2${name}Fn`)
      .replace(new RegExp(`(?<![\\w$.])${n}(?=\\s*\\()`, 'g'), `${name}Fn`)
  }
  return s
}
// a `}` lost before the page's start-up calls: `const render=()=>{app.innerHTML=`…`;init();render();
// function init(){…}…}` nested them in render itself, nothing ever called it and the page stayed an empty #app (job
// board, breadth run 56). A function calling itself unconditionally at its own top level is always that slip: the
// self-call, the bare calls just before it and everything after leave the body and run once the declaration ends
type Node = { type: string; start: number; end: number; [k: string]: unknown }
const unnest = (s: string): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  let js = s.slice(open, close)
  let program: { body: Node[] }
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as { body: Node[] }
  } catch {
    return s
  }
  const callTo = (n: Node | undefined, name?: string) => {
    const e =
      n?.type === 'ExpressionStatement' ? (n.expression as Node) : undefined
    const callee =
      e?.type === 'CallExpression'
        ? (e.callee as Node & { name?: string })
        : undefined
    return (
      callee?.type === 'Identifier' &&
      (name === undefined || callee.name === name)
    )
  }
  const declared = (st: Node | undefined) => {
    const decl =
      st?.type === 'VariableDeclaration' &&
      (st.declarations as Node[]).length === 1
        ? (
            st.declarations as (Node & {
              id: Node & { name?: string }
              init: Node | null
            })[]
          )[0]
        : undefined
    const fn = st?.type === 'FunctionDeclaration' ? st : decl?.init
    const body =
      fn && /Function/.test(fn.type)
        ? (fn.body as Node & { body?: Node[] })
        : undefined
    return {
      fn,
      name:
        st?.type === 'FunctionDeclaration'
          ? (st.id as { name?: string }).name
          : decl?.id.name,
      body: body?.type === 'BlockStatement' ? body.body : undefined,
    }
  }
  // the same slip one step removed: `const render=()=>{…;const init=()=>{load();render();…};init();}` — render ends by
  // declaring and calling a start-up that calls render back, so neither ever ran (dashboard, breadth run 64): the
  // start-up's declaration and everything after it leave the body
  const mutual = (stmts: Node[], name: string) => {
    const last = stmts.at(-1)
    if (!callTo(last)) return -1
    const start = (
      (last!.expression as Node).callee as Node & { name?: string }
    ).name
    const at = stmts.findIndex((st) => declared(st).name === start)
    return at >= 0 && declared(stmts[at]).body?.some((st) => callTo(st, name))
      ? at
      : -1
  }
  // or a page-load listener that starts it: `const init=()=>{…range.addEventListener(…);document?.addEventListener(
  // 'DOMContentLoaded',()=>{init();…});}` — init never ran and the job list stayed empty (job board, breadth run 103).
  // Only a load event: a click handler calling render() back inside render is how renders rebind
  // …or the listener names a start-up declared earlier in the body: `const render=()=>{…;const init=()=>{…try{render();}…};
  // document?.addEventListener('DOMContentLoaded',init);}` left a dashboard's KPIs at $0 and its table empty (breadth run
  // 112). The start-up's declaration and everything after it leave the body
  const calls = (st: Node | undefined, name: string) =>
    callTo(st, name) ||
    (st?.type === 'TryStatement' &&
      ((st.block as Node & { body: Node[] }).body ?? []).some((x) =>
        callTo(x, name),
      ))
  const onLoad = (stmts: Node[], name: string) => {
    let start = -1
    const at = stmts.findIndex((st) => {
      let e =
        st.type === 'ExpressionStatement' ? (st.expression as Node) : undefined
      if (e?.type === 'ChainExpression') e = e.expression as Node
      const callee = e?.type === 'CallExpression' ? (e.callee as Node) : null
      const [ev, cb] = (e?.arguments ?? []) as (Node & {
        value?: unknown
        name?: string
        body?: Node & { body?: Node[] }
      })[]
      return (
        callee?.type === 'MemberExpression' &&
        (callee.property as { name?: string }).name === 'addEventListener' &&
        (ev?.value === 'DOMContentLoaded' || ev?.value === 'load') &&
        (cb?.name === name ||
          (cb?.body?.type === 'BlockStatement' &&
            cb.body.body!.some((x) => callTo(x, name))) ||
          (!!cb?.name &&
            (start = stmts.findIndex(
              (x) =>
                declared(x).name === cb.name &&
                !!declared(x).body?.some((y) => calls(y, name)),
            )) >= 0))
      )
    })
    return start >= 0 && start < at ? start : at
  }
  for (const top of [...program.body].reverse()) {
    const { fn, name, body: stmts } = declared(top)
    // an async loop awaiting between rounds calls itself on purpose
    if (!name || fn?.async || fn?.generator || !stmts) continue
    let from = stmts.findIndex((st) => callTo(st, name))
    if (from >= 0) while (from > 0 && callTo(stmts[from - 1])) from--
    else from = mutual(stmts, name)
    if (from < 0) from = onLoad(stmts, name)
    if (from < 0) continue
    const moved = js.slice(stmts[from]!.start, stmts.at(-1)!.end)
    js =
      js.slice(0, stmts[from]!.start) +
      js.slice(stmts.at(-1)!.end, top.end) +
      '\n' +
      moved +
      js.slice(top.end)
  }
  return s.slice(0, open) + js + s.slice(close)
}
// one throwing render stopped the rest: renderKPI(data, …) read data.revenue where the numbers sat on data.kpi, and the
// throw skipped renderChart, renderProducts and renderCohorts, four empty cards (dashboard, breadth run 73). In a run of
// three or more call statements each call runs on its own: a throw is logged and the next call still runs
const isolate = (s: string): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  const js = s.slice(open, close)
  let program: Node
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return s
  }
  // `el?.addEventListener(…)` parses as a ChainExpression around the call: a run of five optional listener calls and a
  // throwing forEach went unwrapped, and `load(); render()` after them never ran (job board, breadth run 78)
  const bare = (e: Node | null): Node | null =>
    e?.type === 'ChainExpression' ? (e.expression as Node) : e
  const call = (st: Node) => {
    const e = bare(
      st.type === 'ExpressionStatement' ? (st.expression as Node) : null,
    )
    return (
      e?.type === 'CallExpression' ||
      (e?.type === 'LogicalExpression' &&
        bare(e.right as Node)?.type === 'CallExpression')
    )
  }
  const runs: Node[] = []
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const node = n as Node
    if (
      (node.type === 'BlockStatement' || node.type === 'Program') &&
      Array.isArray(node.body)
    ) {
      let run: Node[] = []
      for (const st of [...(node.body as Node[]), null]) {
        if (st && call(st)) run.push(st)
        else {
          if (run.length >= 3) runs.push(...run)
          run = []
        }
      }
    }
    for (const k in node) if (k !== 'start' && k !== 'end') walk(node[k])
  }
  walk(program)
  // point insertions from the back: a wrapped call can hold a wrapped run of its own (a callback full of calls), and
  // slicing whole statements would shift the outer one's end. Where `a();b();` touch, one call's catch and the next
  // call's try share an offset: the try goes in first so the catch lands before it — the other order wrote
  // `try{a();try{}catch(e){…}b();…}catch` and left every call inside the first try (dashboard, breadth run 79)
  let out = js
  for (const [at, text] of runs
    .flatMap((st): [number, string][] => [
      [st.start, 'try{'],
      [st.end, '}catch(e){console.error(e)}'],
    ])
    .sort((a, b) => b[0] - a[0] || (a[1] === 'try{' ? -1 : 1)))
    out = out.slice(0, at) + text + out.slice(at)
  return s.slice(0, open) + out + s.slice(close)
}
// a binding declared const and assigned again: `const save = …` then a top-level `save = …` threw, the script stopped
// before its DOMContentLoaded listener and the job table stayed empty (job board, breadth run 75). A const that the same
// script assigns to is declared let; for code that never reassigns it, let and const run the same. Only a top-level
// const whose name nothing else declares: a short name declared const in one function and assigned in another is two bindings
const relet = (s: string): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  const js = s.slice(open, close)
  let program: Node
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return s
  }
  const assigned = new Set<string>(),
    declared = new Map<string, number>()
  const names = (n: unknown): string[] =>
    !n || typeof n !== 'object'
      ? []
      : Array.isArray(n)
        ? n.flatMap(names)
        : (n as Node).type === 'Identifier'
          ? [String((n as Node).name)]
          : Object.entries(n)
              .filter(([k]) => k !== 'start' && k !== 'end' && k !== 'init')
              .flatMap(([k, v]) =>
                k === 'key' && !(n as Node).computed ? [] : names(v),
              )
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const node = n as Node
    ;[
      ...(node.type === 'VariableDeclarator' ? [node.id] : []),
      ...(/Function|Class/.test(node.type) ? [node.id] : []),
      ...(/Function/.test(node.type) ? (node.params as Node[]) : []),
      ...(node.type === 'CatchClause' ? [node.param] : []),
    ]
      .flatMap(names)
      .forEach((x) => declared.set(x, (declared.get(x) ?? 0) + 1))
    // `obj.x = …` writes a property, not the binding
    const target =
      node.type === 'AssignmentExpression'
        ? (node.left as Node)
        : node.type === 'UpdateExpression'
          ? (node.argument as Node)
          : null
    if (target && target.type !== 'MemberExpression')
      names(target).forEach((x) => assigned.add(x))
    for (const k in node) if (k !== 'start' && k !== 'end') walk(node[k])
  }
  walk(program)
  let out = js
  for (const d of (program.body as Node[])
    .filter(
      (st) =>
        st.type === 'VariableDeclaration' &&
        st.kind === 'const' &&
        (st.declarations as Node[])
          .flatMap((v) => names(v.id))
          .some((x) => assigned.has(x) && declared.get(x) === 1),
    )
    .reverse())
    out = out.slice(0, d.start) + 'let' + out.slice(d.start + 5)
  return s.slice(0, open) + out + s.slice(close)
}
// an entry point nothing calls: `const init=()=>{load();render()}` was declared and never invoked, so the KPIs read 0 and
// every panel stayed empty (dashboard, breadth run 79). A top-level no-argument function named like an entry point whose
// name appears nowhere else on the page runs once the document has loaded.
// A classic script in <head> that calls its own entry point at the top level ran before <body> existed: every lookup
// read null and the KPIs and product table stayed empty (dashboard, breadth run 92). That call waits for the document too
const boot = (s: string, h: string, head: boolean): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  let program: Node
  try {
    program = parse(s.slice(open, close), {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return s
  }
  const fns = (program.body as Node[])
    .flatMap((st): [Node, Node][] =>
      st.type === 'FunctionDeclaration'
        ? [[st.id as Node, st]]
        : st.type === 'VariableDeclaration'
          ? (st.declarations as Node[]).map((d): [Node, Node] => [
              d.id as Node,
              d.init as Node,
            ])
          : [],
    )
    .filter(
      ([id, fn]) =>
        id?.type === 'Identifier' &&
        /Function/.test(String(fn?.type)) &&
        !(fn.params as Node[]).length,
    )
    .map(([id]) => String(id.name))
  const ready = (n: string) =>
    `document.readyState==='loading'?addEventListener('DOMContentLoaded',()=>${n}()):${n}();`
  const entries = fns.filter(
    (n) =>
      /^(?:init|main|boot(?:strap)?|setup|mount)(?:[A-Z0-9_][\w$]*)?$/.test(
        n,
      ) &&
      (
        h.match(
          new RegExp(`(?<![\\w$])${n.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'),
        ) ?? []
      ).length === 1,
  )
  const early =
    head && !/\b(?:defer|async|type=["']?module)\b/i.test(s.slice(0, open))
      ? (program.body as Node[]).filter((st) => {
          const c = st.expression as Node | undefined
          return (
            st.type === 'ExpressionStatement' &&
            c?.type === 'CallExpression' &&
            !(c.arguments as Node[]).length &&
            (c.callee as Node).type === 'Identifier' &&
            fns.includes(String((c.callee as Node).name))
          )
        })
      : []
  if (!entries.length && !early.length) return s
  let js = s.slice(open, close)
  for (const st of [...early].reverse())
    js =
      js.slice(0, st.start) +
      ready(String(((st.expression as Node).callee as Node).name)) +
      js.slice(st.end)
  return (
    s.slice(0, open) +
    js +
    entries.map((n) => ';' + ready(n)).join('') +
    s.slice(close)
  )
}
// every name a script binds: declarations (destructured too), function and catch params, classes
const bound = (js: string): string[] => {
  let program: Node
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return []
  }
  const out: string[] = []
  const ids = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(ids)
    const node = n as Node
    if (node.type === 'Identifier') return void out.push(String(node.name))
    if (node.type === 'AssignmentPattern') return ids(node.left)
    if (node.type === 'Property') return ids(node.value)
    if (node.type === 'RestElement') return ids(node.argument)
    if (/Pattern$/.test(node.type))
      return ids(
        node.type === 'ObjectPattern' ? node.properties : node.elements,
      )
  }
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const node = n as Node
    if (node.type === 'VariableDeclarator') ids(node.id)
    if (/Function|Class/.test(node.type)) ids(node.id)
    if (/Function/.test(node.type)) ids(node.params)
    if (node.type === 'CatchClause') ids(node.param)
    for (const k in node) if (k !== 'start' && k !== 'end') walk(node[k])
  }
  walk(program)
  return out
}
// a template written in plain quotes: `.reduce(…, 'M ${cx},${cy}')` set the path to the literal text and the cohort chart
// stayed blank (dashboard, breadth run 87). A quoted string whose every `${name}` names something the page binds is a
// template; one in a replace/split/includes-style call, as receiver or argument, may be a placeholder pattern and stays
const retemplate = (s: string, has: (n: string) => boolean): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  const js = s.slice(open, close)
  if (!/(['"])[^'"\n]*\$\{/.test(js)) return s
  let program: Node
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return s
  }
  const hits: Node[] = []
  const walk = (n: unknown, pattern: boolean): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach((c) => walk(c, pattern))
    const node = n as Node,
      raw = String(node.raw ?? ''),
      names = [...raw.matchAll(/\$\{([A-Za-z_$][\w$]*)[\w$.]*\}/g)]
    if (
      node.type === 'Literal' &&
      !pattern &&
      /^['"]/.test(raw) &&
      !/[`\\]|\$\{(?![A-Za-z_$][\w$.]*\})/.test(raw) &&
      names.length &&
      names.every((m) => has(m[1]!))
    )
      hits.push(node)
    const callee = node.type === 'CallExpression' ? (node.callee as Node) : null
    const patterned =
      callee?.type === 'MemberExpression' &&
      /^(?:replace|replaceAll|split|includes|indexOf|startsWith|endsWith|match)$/.test(
        String((callee.property as Node).name),
      )
    for (const k in node)
      if (k !== 'start' && k !== 'end') walk(node[k], pattern || patterned)
  }
  walk(program, false)
  let out = js
  for (const m of hits.sort((a, b) => b.start - a.start))
    out =
      out.slice(0, m.start) +
      '`' +
      String(m.raw).slice(1, -1) +
      '`' +
      out.slice(m.end)
  return s.slice(0, open) + out + s.slice(close)
}
// a name no script declares, read as an object: `${svgg[p.icon] || svgStyles.shoe1}` threw "svgg is not defined" and
// the product grid stayed empty under its heading (sneaker store, breadth run 82). A member read on a name nothing on the
// page binds and the browser does not provide reads undefined instead of throwing, so the page's own fallback applies.
// Assignment targets, `new`, `delete` and tagged templates keep their form: an optional chain is invalid or unsafe there
const guard = (s: string, has: (n: string) => boolean): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  const js = s.slice(open, close)
  let program: Node
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return s
  }
  const hits: Node[] = []
  // fixed: the member chain under an assignment target, `new`, `delete` or a tag (`tailwind.config.theme = …` is one)
  const walk = (n: unknown, fixed: boolean): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach((c) => walk(c, false))
    const node = n as Node
    const o = node.object as Node | undefined
    if (
      node.type === 'MemberExpression' &&
      !fixed &&
      !node.optional &&
      ((o?.type === 'Identifier' && !has(String(o.name))) ||
        // a list the data never had: `s.items.length` on a stats object threw and the table and chart below it stayed
        // empty (dashboard, breadth run 87). Its length reads undefined instead; blank() hides an "undefined" cell
        (o?.type === 'MemberExpression' &&
          !node.computed &&
          (node.property as Node).name === 'length'))
    )
      hits.push(node)
    for (const k in node)
      if (k !== 'start' && k !== 'end')
        walk(
          node[k],
          (node.type === 'MemberExpression' && k === 'object' && fixed) ||
            (/^(?:AssignmentExpression|ForInStatement|ForOfStatement)$/.test(
              node.type,
            ) &&
              k === 'left') ||
            node.type === 'UpdateExpression' ||
            (node.type === 'UnaryExpression' && node.operator === 'delete') ||
            (node.type === 'NewExpression' && k === 'callee') ||
            (node.type === 'TaggedTemplateExpression' && k === 'tag'),
        )
  }
  walk(program, false)
  let out = js
  // each edit spans the object's start (a bare name) or its end (a chain) up to the property; the last edit goes first
  const from = (m: Node) =>
    (m.object as Node).type === 'Identifier'
      ? (m.object as Node).start
      : (m.object as Node).end
  for (const m of hits.sort((a, b) => from(b) - from(a))) {
    const o = m.object as Node,
      gap = js.slice(o.end, (m.property as Node).start)
    out =
      out.slice(0, from(m)) +
      (o.type === 'Identifier'
        ? `(typeof ${String(o.name)}!=='undefined'?${String(o.name)}:void 0)`
        : '') +
      (m.computed ? gap.replace('[', '?.[') : gap.replace('.', '?.')) +
      out.slice((m.property as Node).start)
  }
  return s.slice(0, open) + out + s.slice(close)
}
// a state built from part of its seed, read for a key only the seed has: `const state = { revenue: SEED.revenue }` then
// `state.kpi.forEach(…)` threw at the top of init, and the KPI row, products table and cohort grid stayed $0 and empty
// (dashboard, breadth run 126). An object literal that copies keys from exactly one other literal, read for a key that
// literal has and it lacks and never writes, takes that key from it
const seedState = (s: string): string => {
  const open = s.indexOf('>') + 1,
    close = s.lastIndexOf('</script>')
  const js = s.slice(open, close)
  let program: Node
  try {
    program = parse(js, {
      ecmaVersion: 'latest',
      sourceType: 'script',
    }) as unknown as Node
  } catch {
    return s
  }
  const objs = new Map<string, Node>(),
    reads: [string, string][] = [],
    writes = new Set<string>()
  const id = (n: unknown) =>
    (n as Node | undefined)?.type === 'Identifier'
      ? String((n as Node).name)
      : undefined
  const key = (p: Node) =>
    p.type === 'Property' && !p.computed
      ? String((p.key as Node).name ?? (p.key as Node).value)
      : undefined
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const node = n as Node
    if (
      node.type === 'VariableDeclarator' &&
      id(node.id) &&
      (node.init as Node | null)?.type === 'ObjectExpression'
    )
      objs.set(id(node.id)!, node.init as Node)
    if (node.type === 'MemberExpression' && !node.computed && id(node.object))
      reads.push([id(node.object)!, String((node.property as Node).name)])
    if (node.type === 'AssignmentExpression') {
      const l = node.left as Node
      if (l.type === 'MemberExpression' && !l.computed && id(l.object))
        writes.add(`${id(l.object)}.${String((l.property as Node).name)}`)
    }
    for (const k in node) if (k !== 'start' && k !== 'end') walk(node[k])
  }
  walk(program)
  const adds: [number, string][] = []
  objs.forEach((lit, name) => {
    const props = lit.properties as Node[],
      keys = new Set(props.map(key))
    const srcs = new Set(
      props.flatMap((p) => {
        const v = p.value as Node | undefined,
          o = v?.type === 'MemberExpression' ? id(v.object) : undefined
        return o && o !== name && objs.has(o) ? [o] : []
      }),
    )
    if (srcs.size !== 1) return
    const src = [...srcs][0],
      sk = new Set((objs.get(src)!.properties as Node[]).map(key))
    const miss = [
      ...new Set(
        reads
          .filter(
            ([o, p]) =>
              o === name &&
              !keys.has(p) &&
              sk.has(p) &&
              !writes.has(`${o}.${p}`),
          )
          .map(([, p]) => p),
      ),
    ]
    if (miss.length)
      adds.push([
        lit.start + 1,
        miss.map((p) => ` ${p}: ${src}.${p},`).join(''),
      ])
  })
  if (!adds.length) return s
  let out = js
  for (const [at, t] of adds.sort((a, b) => b[0] - a[0]))
    out = out.slice(0, at) + t + out.slice(at)
  return s.slice(0, open) + out + s.slice(close)
}
export const repairCalls = (h: string): string => {
  const inline =
    h.match(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi) ?? []
  const defined = new Set(
    inline.flatMap((s) =>
      [
        /\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g,
        /(?:^|[,{])\s*([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*\{/gm,
        /\b(?:window|globalThis|self)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g,
        /^\s*([A-Za-z_$][\w$]*)\s*=(?![=>])/gm,
      ].flatMap((re) => [...s.matchAll(re)].map((m) => m[1])),
    ),
  )
  const known = (n: string) =>
    defined.has(n) || n in globalThis || KEYWORDS.has(n)
  const binds = new Set(
    inline.flatMap((s) =>
      bound(s.slice(s.indexOf('>') + 1, s.lastIndexOf('</script>'))),
    ),
  )
  // a name the browser itself provides is never undeclared
  const has = (n: string) =>
    known(n) ||
    binds.has(n) ||
    /^(?:document|window|navigator|location|history|localStorage|sessionStorage|screen|performance|customElements|globalThis|self|top|parent|frames)$/.test(
      n,
    )
  // never a global: `String(` beside a page's own `string` stays String. ± s only where the text is surely code (a
  // handler or a line that is only a call): inside copy, "button(s)" is text
  const twin = (n: string, plural: boolean) => {
    if (known(n)) return undefined
    const hits = [
      n.toUpperCase(),
      ...(plural ? [n + 's', n.replace(/s$/, '')] : []),
    ].filter((c) => c !== n && defined.has(c) && !(c in globalThis))
    return hits.length === 1 ? hits[0] : undefined
  }
  // a store written by key that nothing declares: `let compactSize = {}` sat beside every `selectedSize[id] = size`, so
  // the first read threw and the product grid stayed empty (sneakers, breadth run 69). It is declared an empty object
  // in the first script that writes it
  const keyed = (n: string) =>
    new RegExp(
      `(?<![\\w$.])${n.replace(/\$/g, '\\$')}\\[[^\\]\\n]*\\]\\s*=(?!=)`,
    )
  // a parameter written by key (`(cells) => { cells[i] = … }`) is declared by its function, a destructured or later
  // declarator by its declaration (`const {points, vel} = …`, `const pos = …, vel = …`)
  const params = new Set(
    inline.flatMap((s) =>
      [
        ...s.matchAll(
          /\bfunction\b[^(]*\(([^)]*)\)|\(([^()]*)\)\s*=>|([A-Za-z_$][\w$]*)\s*=>|\bcatch\s*\(([^)]*)\)|\b(?:const|let|var)\s*([{[][^=;]*?[}\]])\s*=|,\s*([A-Za-z_$][\w$]*)\s*=(?![=>])/g,
        ),
      ].flatMap(
        (m) =>
          (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? '').match(
            /[A-Za-z_$][\w$]*/g,
          ) ?? [],
      ),
    ),
  )
  const stores = new Set(
    inline.flatMap((s) =>
      [...s.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\[[^\]\n]*\]\s*=(?!=)/g)]
        .map((m) => m[1])
        .filter(
          (n) => !known(n) && !params.has(n) && !/^(?:const|let|var)$/.test(n),
        ),
    ),
  )
  // an id helper nothing defines: el('revenue-bars'), el('cohort-grid'), el('products-table-body') with no `const el`
  // threw "el is not defined" and every KPI, the chart and the products table stayed $0 or empty (dashboard, breadth
  // run 124). A name nothing binds, called only with a quoted string, mostly ids in the markup, is getElementById
  const lookups = new Set(
    [
      ...new Set(
        inline.flatMap((s) =>
          [...s.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]),
        ),
      ),
    ].filter((n) => {
      if (has(n) || params.has(n) || KEYWORDS.has(n)) return false
      const e = n.replace(/\$/g, '\\$'),
        all = inline.flatMap((s) =>
          [
            ...s.matchAll(new RegExp(`(?<![\\w$.])${e}\\(([^()]*)\\)`, 'g')),
          ].map((m) => m[1].trim()),
        )
      const ids = all.map((x) => /^(['"])#?([\w-]+)\1$/.exec(x)?.[2])
      if (ids.length < 2 || ids.some((x) => !x)) return false
      const hit = ids.filter((x) =>
        new RegExp(`\\b(?:data-)?id=(['"])${x}\\1`).test(h),
      ).length
      return hit >= ids.length * 0.75
    }),
  )
  const lookup = (s: string) => {
    const here = [...lookups].filter((n) =>
      new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}\\(`).test(s),
    )
    here.forEach((n) => lookups.delete(n))
    return here.length
      ? s.replace(
          '>',
          '>var ' +
            here.map((n) => n + '=i=>document.getElementById(i)').join(',') +
            ';',
        )
      : s
  }
  // a counter that selects the runtime's markers and reads the model's own key: $$('[data-sg-count]') then
  // parseFloat(el.dataset.count) put NaN in all four KPI cards (dashboard, breadth run 124). A dataset key the page never
  // writes, whose data-sg- twin it does, is that twin
  const sgKey = (s: string) =>
    s.replace(/\.dataset\.([a-z][A-Za-z]*)\b/g, (m, k: string) => {
      const a = k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
      return !new RegExp(`data-${a}\\b`).test(h) &&
        !new RegExp(`\\.dataset\\.${k}\\s*=(?!=)`).test(h) &&
        new RegExp(`\\bdata-sg-${a}=`).test(h)
        ? `.dataset.sg${k[0].toUpperCase()}${k.slice(1)}`
        : m
    })
  const declare = (s: string) => {
    const here = [...stores].filter((n) => keyed(n).test(s))
    here.forEach((n) => stores.delete(n))
    return here.length
      ? s.replace('>', '>var ' + here.map((n) => n + '={}').join(',') + ';')
      : s
  }
  // a compared name that is a string everywhere else: `d===D0` beside `const days = ['D0', …]` threw on the first cell
  // and the cohort grid stayed empty (dashboard, breadth run 74). An undeclared operand of ===/!== that the same script
  // spells as a quoted string is that string
  const quote = (s: string) =>
    s.replace(
      /(?<=[=!]==?\s*)([A-Za-z_$][\w$]*)(?![\w$.([])|(?<![\w$.]|typeof\s+)([A-Za-z_$][\w$]*)(?=\s*[=!]==?(?!=))/g,
      (m, r?: string, l?: string) => {
        const n = (r ?? l)!
        return !known(n) &&
          !params.has(n) &&
          !/^(?:null|true|false|this|NaN|Infinity)$/.test(n) &&
          new RegExp(`(['"])${n.replace(/\$/g, '\\$')}\\1`).test(s)
          ? `'${n}'`
          : m
      },
    )
  // an escaped placeholder: `$\{p.location}` printed "${p.location}" on all six property cards beside the live
  // `${p.location}` badge (real estate, breadth run 77). An escaped one whose expression the same script also writes
  // live is unescaped; a page that shows a lone template as text keeps it
  const unescape = (s: string) =>
    s.replace(/\$\\\{([A-Za-z_$][\w$.]*)\}/g, (m, e: string) =>
      s.includes('${' + e + '}') ? '${' + e + '}' : m,
    )
  // and a node a lookup missed: `remoteFilter` was never in the markup, so container.appendChild threw and the filters'
  // bind() never reached render() (job board, breadth run 45) — optional chaining changes only the call that would throw
  // a `<body` written inside a script or style is not the body
  const body = h
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, (m) => ' '.repeat(m.length))
    .search(/<body\b/i)
  return h.replace(
    /<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi,
    (s, at: number) =>
      boot(
        isolate(
          quote(
            lookup(
              declare(
                unshadow(
                  unnest(
                    relet(
                      guard(
                        retemplate(unescape(sgKey(seedState(s))), has),
                        has,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )
            .replace(
              /([\w$\])])\.(appendChild|append|prepend|insertAdjacentHTML|insertBefore|replaceChildren|addEventListener)\(/g,
              '$1?.$2(',
            )
            .replace(
              /(?<![\w$.])([A-Za-z_$][\w$]*)(?=\()/g,
              (m, n: string) => twin(n, false) ?? m,
            )
            .replace(
              /(addEventListener\(\s*(['"])[\w:-]+\2\s*,\s*)([A-Za-z_$][\w$]*)(?=\s*[,)])/g,
              (m, head: string, _q: string, n: string) =>
                known(n)
                  ? m
                  : head +
                    (twin(n, true) ?? `typeof ${n}==='function'?${n}:()=>{}`),
            )
            .replace(
              /^(\s*)([A-Za-z_$][\w$]*)(\([^()\n]*\)\s*;?)[ \t]*$/gm,
              (m, ind: string, n: string, rest: string) =>
                known(n)
                  ? m
                  : ((t) =>
                      t
                        ? ind + t + rest
                        : `${ind}typeof ${n}==='function'&&${n}${rest}`)(
                      twin(n, true),
                    ),
            ),
        ),
        h,
        at < body,
      ),
  )
}
