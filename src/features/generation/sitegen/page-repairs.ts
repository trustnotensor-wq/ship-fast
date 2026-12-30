// Deterministic repairs for faults that leave a finished page unusable, shared by the homepage (polish) and the
// subpage path, which never runs polish. Each one was found by rendering every production page (2026-11-03 audit:
// 27 sites, 77 pages, desktop + mobile) and costs no tokens.

const CODE = /<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi
const markupOnly = (h: string) => h.replace(CODE, '')

// a preloader built without its data-preloader marker: `<div id="preloader" class="fixed inset-0 z-[100] …">` while the
// page's own exit script and the runtime both look for [data-preloader], so the full-screen brand screen never left
// and the finished site read as stuck on a spinner (luxury e-commerce, prod session kh7bh4qv…). With no marker anywhere
// in the markup, the first element whose id or class names a page loader gets it; the runtime then unmarks it if it
// wraps page content, makes it an overlay if unstyled, and plays its exit
export const markPreloader = (h: string): string => {
  if (/<[a-z][^<>]*\sdata-preloader(?=[\s=>/])/i.test(markupOnly(h))) return h
  let marked = false
  return h.replace(
    /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|<(?!(?:html|head|body|link|meta)\b)([a-z][\w-]*)(\s[^<>]*?\b(?:id|class)="(?:[^"]*\s)?(?:pre-?loader|page-?loader|site-?loader|loading-?screen|loading-?overlay)(?:\s[^"]*)?"[^<>]*)>/gi,
    (m, code: string | undefined, tag: string, attrs: string) => {
      if (code || marked) return m
      marked = true
      return `<${tag} data-preloader${attrs}>`
    },
  )
}

const TAILWIND_V3 = 'https://cdn.tailwindcss.com'
const TAILWIND_V4 = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4'
const REAL_TAILWIND =
  /^https:\/\/(?:cdn\.tailwindcss\.com(?:\/[\d.]+)?(?:\?[^"]*)?|(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/@tailwindcss\/browser@[\d.]+(?:\/[^"]*)?)$/
const GENERIC_FAMILY =
  /(^|,)(\s*)(sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded)(\s*)(?=,|$)/g

// Tailwind is the whole stylesheet of a generated page, so any fault in loading it unstyles the page:
// - an invented script URL (`cdn.jsdelivr.net/npm/tailwindcss.com`, prod menu subpage kh7a20b8…) loaded nothing and the
//   page rendered as browser-default Times text with blue links; an unknown tailwind script URL becomes the real CDN
//   (the v4 browser build when the page writes v4 `@theme`/`text/tailwindcss` CSS);
// - a bare generic family in the config, `fontFamily:{display:['Playfair Display',serif]}` (prod bakery kh72tt0t…),
//   threw "serif is not defined", so the whole tailwind.config was dropped with every brand colour and font: bare
//   generic family keywords inside config font arrays are quoted
export const repairTailwindLoading = (h: string): string => {
  const v4 = /type="text\/tailwindcss"|@theme\b/.test(h)
  h = h.replace(
    /(<script\b[^>]*\bsrc=")([^"]*tailwind[^"]*)("[^>]*>)/gi,
    (m, open: string, src: string, close: string) =>
      REAL_TAILWIND.test(src) || /\.css(?:\?|$)/.test(src)
        ? m
        : open + (v4 ? TAILWIND_V4 : TAILWIND_V3) + close,
  )
  return h.replace(
    /(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (m, open: string, js: string, close: string) =>
      /tailwind\.config\s*=/.test(js)
        ? open +
          js.replace(
            /(fontFamily\s*:\s*\{)([^{}]*)(\})/g,
            (_f, a: string, body: string, z: string) =>
              a +
              body.replace(
                /\[([^[\]]*)\]/g,
                (_l, list: string) =>
                  '[' +
                  list.replace(
                    GENERIC_FAMILY,
                    (_g, sep: string, pre: string, fam: string, post: string) =>
                      `${sep}${pre}'${fam}'${post}`,
                  ) +
                  ']',
              ) +
              z,
          ) +
          close
        : m,
  )
}

// the page's own inline scripts — never our injected runtimes (data-ship-fast-*, id="sf-*"), which select generic
// hooks like a[href="#"] on every page
const inlineScripts = (h: string): string =>
  [...h.matchAll(/<script\b(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\bdata-ship-fast-|\bid=["']sf-/i.test(m[1] ?? ''))
    .map((m) => m[2] ?? '')
    .join('\n')

// true when the page's own code or markup gives this control behaviour: an inline handler, any data-* hook (the
// interaction runtime keys on those), an aria-controls toggle, or a script selecting its id or one of its classes
const hooked = (attrs: string, scripts: string): boolean => {
  if (/\son[a-z]+\s*=|\sdata-[\w-]+|\saria-controls\s*=/i.test(attrs))
    return true
  const id = attrs.match(/\sid\s*=\s*["']([^"']+)["']/i)?.[1]
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (
    id &&
    new RegExp(
      `getElementById\\(\\s*["'\`]${esc(id)}["'\`]|#${esc(id)}(?![\\w-])`,
    ).test(scripts)
  )
    return true
  const classes = attrs.match(/\sclass\s*=\s*["']([^"']*)["']/i)?.[1] ?? ''
  return classes
    .split(/\s+/)
    .filter((c) => /^[\w-]+$/.test(c))
    .some((c) =>
      new RegExp(
        `\\.${esc(c)}(?![\\w-])|classList\\.contains\\(\\s*["']${esc(c)}["']`,
      ).test(scripts),
    )
}

// controls a visitor clicks that can never do anything (2026-11-03 click audit of every prod page):
// - `<a href="#">` with no hook (social icons, Privacy/Terms placeholders; 14 controls on 7 pages) reads as a link and
//   goes nowhere; without the href it is plain text in the same style;
// - the last labelled button inside the cart drawer, hookless, is its checkout ("चेकआउट गर्नुहोस्", prod kh77qh…): it
//   gets the runtime's data-checkout hook, the same one a model-marked checkout uses
export const repairDeadControls = (h: string): string => {
  const scripts = inlineScripts(h)
  // a script that selects links by href (`a[href^="#"]` smooth scroll, back-to-top on `a[href="#"]`) owns them
  if (!/\[\s*href\s*[\^$*|~]?=/.test(scripts))
    h = h.replace(
      /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<template\b[\s\S]*?<\/template>)|<a\b([^<>]*?)\shref\s*=\s*(["'])#?\3([^<>]*)>/gi,
      (
        m,
        code: string | undefined,
        before: string,
        _q: string,
        after: string,
      ) =>
        code || hooked(before + after, scripts) ? m : `<a${before}${after}>`,
    )
  const drawer =
    /<(aside|div|section|dialog)\b[^<>]*(?:\sdata-cart-drawer\b|\sid="cart-?drawer"|\sclass="(?:[^"]*\s)?cart-drawer(?:\s[^"]*)?")[^<>]*>/i.exec(
      markupOnly(h),
    )
  if (!drawer || /\sdata-checkout\b/i.test(h)) return h
  const start = h.indexOf(drawer[0])
  // the drawer's own extent: the matching close of its tag, counted through nesting
  const tag = drawer[1].toLowerCase()
  const re = new RegExp(`<${tag}\\b|</${tag}>`, 'gi')
  re.lastIndex = start + drawer[0].length
  let depth = 1,
    end = -1
  for (let m; (m = re.exec(h));)
    if ((depth += m[0][1] === '/' ? -1 : 1) === 0) {
      end = m.index
      break
    }
  if (end < 0) return h
  const inner = h.slice(start, end)
  const buttons = [
    ...inner.matchAll(/<button\b([^<>]*)>([\s\S]*?)<\/button>/gi),
  ].filter(
    (b) =>
      !hooked(b[1], scripts) &&
      !/\stype\s*=\s*["']?(?:submit|reset)/i.test(b[1]) &&
      b[2].replace(/<[^>]*>/g, '').trim().length >= 3,
  )
  const last = buttons.at(-1)
  if (!last || last.index === undefined) return h
  const at = start + last.index + '<button'.length
  return h.slice(0, at) + ' data-checkout' + h.slice(at)
}

// a class attribute closed too early prints the rest of its class list as page text:
// `<div class="grid h-8 w-8 grid-cols-2 gap-[1px] p"> border border-border bg-surface"&gt;` wrapped `borde / border- /
// border / bg-surface>` over a logistics dashboard's logo and h1 (staging kh7c95pr…, LogRocket 2026-11-07). Text right
// after a tag's closing class attribute that is nothing but class-shaped tokens, closed by its own `">`, is the rest of
// that list: it goes back into the attribute. Prose never matches: every token must be class-shaped (punctuation only
// inside `[…]` values) and at least one must be a utility (`bg-…`, `md:text-…`, `gap-[1px]`)
const CLASS_TOKEN = String.raw`(?:[\w:/.%#!-]|\[[^\]\s"<>]*\])+`
const UTILITY =
  /(?:^|\s)!?(?:[\w-]+:)*-?(?:bg|text|border|divide|ring|outline|shadow|rounded|font|leading|tracking|p[xytrbl]?|m[xytrbl]?|space-[xy]|gap(?:-[xy])?|w|h|size|min-[wh]|max-[wh]|inset(?:-[xy])?|top|right|bottom|left|z|opacity|grid-cols|grid-rows|col-span|row-span|flex|items|justify|self|place|object|overflow|backdrop|blur|from|via|to|fill|stroke|translate-[xy]|scale|rotate|duration|ease|aspect|line-clamp)-\S/
const SPILLED_CLASS = new RegExp(
  String.raw`(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|(<(?!(?:code|pre|kbd|samp)\b)[a-z][\w-]*\b[^<>]*?\sclass=")([^"<>]*)">\s*((?:${CLASS_TOKEN}\s+)*${CLASS_TOKEN})"\s*(?:>|&gt;)`,
  'gi',
)
export const repairSpilledClass = (h: string): string =>
  h.replace(
    SPILLED_CLASS,
    (
      m,
      code: string | undefined,
      open: string,
      classes: string,
      spilled: string,
    ) =>
      code || !UTILITY.test(spilled)
        ? m
        : `${open}${classes.trimEnd()} ${spilled}">`,
  )

// a link's target spilled into its text. These must run before `repairDeadControls`, which turns a hookless
// `href="#"` into plain text and so erased the very link these repairs restore (the raw `tel:+1555…">` stayed printed):
// - `<a href="#">tel:+15551234789"&gt;+1 555 123 4789</a>` printed the raw code in a bakery's footer (breadth run 125). A
//   dead link whose text opens on a tel:/mailto:/https: target and `">` goes there;
// - `<a href="#">foodbank">Food bank hours</a>` showed `foodbank">` in a church footer (breadth run 109): the href closed
//   too early and the leaked word is the section the link meant
export const repairSpilledHref = (h: string): string =>
  h
    .replace(
      /(<a\b[^>]*?\bhref=)(["'])#?\2([^>]*>)\s*((?:tel:|mailto:|https?:\/\/)[^\s"<>]+)"\s*(?:>|&gt;)/gi,
      '$1"$4"$3',
    )
    .replace(/(<a\b[^>]*?\shref=")#">([\w-]+)"(?:>|&gt;)/gi, '$1#$2">')

/** Faults any generated page can carry, homepage or subpage. */
export const repairPageFaults = (h: string): string =>
  repairDeadControls(
    markPreloader(
      repairSpilledClass(repairSpilledHref(repairTailwindLoading(h))),
    ),
  )

type CssRule = { css: string; tokens: string[] }

const selectorTokens = (selector: string): string[] => [
  ...[...selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)(?![\w\\-])/g)].map(
    (m) => '.' + m[1],
  ),
  ...[...selector.matchAll(/#(-?[_a-zA-Z][\w-]*)(?![\w-])/g)].map(
    (m) => '#' + m[1],
  ),
]

// top-level rules, with @media/@supports blocks kept around the rules they hold; @keyframes, @font-face and other
// at-rules are skipped (they style nothing on their own)
const cssRules = (css: string): CssRule[] => {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: CssRule[] = []
  let i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i)
    if (open < 0) break
    const head = css.slice(i, open).trim()
    let depth = 1,
      j = open + 1
    for (; j < css.length && depth; j++)
      if (css[j] === '{') depth++
      else if (css[j] === '}') depth--
    const body = css.slice(open + 1, j - 1)
    if (/^@(media|supports)\b/i.test(head)) {
      for (const r of cssRules(body))
        out.push({ css: `${head}{${r.css}}`, tokens: r.tokens })
    } else if (head && !head.startsWith('@'))
      out.push({ css: `${head}{${body}}`, tokens: selectorTokens(head) })
    i = j
  }
  return out
}

const styleBlocks = (h: string): string =>
  [...h.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi)]
    .filter((m) => !/id="sg-base"|data-sf-inherited/.test(m[1]))
    .map((m) => m[2])
    .join('\n')

// a subpage that copies the homepage's chrome without the CSS that styles it: the shared cart drawer arrived as
// `<div id="cartDrawer" class="cart-drawer fixed top-0 right-0 h-full w-full max-w-md …">` but `.cart-drawer
// {transform:translateX(100%)}` stayed on the homepage, so About and Contact opened with an empty basket over a third
// of the desktop screen and all of the phone screen (momo shop, prod kh7898…). Only viewport-pinned chrome is carried
// (an element the subpage marks `fixed`, or one a homepage rule pins): a drawer, overlay, modal or toast left unstyled
// covers the page. Everything else a subpage leaves unstyled is cosmetic, and carrying it would also bring scroll-reveal
// start states (`.line-mask > .line {transform:translateY(105%)}`) that hide copy the subpage has no script to reveal
export const inheritChromeCss = (page: string, home: string): string => {
  const markup = markupOnly(page)
  const homeRules = cssRules(styleBlocks(home))
  const pinnedByHome = new Set(
    homeRules
      .filter((r) => /position\s*:\s*fixed/i.test(r.css))
      .flatMap((r) => r.tokens),
  )
  const pinned = new Set<string>()
  for (const m of markup.matchAll(/<[a-z][\w-]*\b[^<>]*>/gi)) {
    const tag = m[0]
    const classes = (tag.match(/\bclass="([^"]*)"/)?.[1] ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((c) => '.' + c)
    const id = tag.match(/\bid="([^"]+)"/)?.[1]
    const tokens = id ? [...classes, '#' + id] : classes
    if (tokens.includes('.fixed') || tokens.some((t) => pinnedByHome.has(t)))
      for (const t of tokens) if (t !== '.fixed') pinned.add(t)
  }
  const styled = new Set(cssRules(styleBlocks(page)).flatMap((r) => r.tokens))
  const missing = (t: string) => pinned.has(t) && !styled.has(t)
  const carried = homeRules.filter((r) => r.tokens.some(missing))
  if (!carried.length) return page
  const block = `<style data-sf-inherited>\n${carried.map((r) => r.css).join('\n')}\n</style>`
  return /<\/head>/i.test(page)
    ? page.replace(/<\/head>/i, `${block}\n</head>`)
    : page.replace(/<body\b/i, `${block}\n<body`)
}
