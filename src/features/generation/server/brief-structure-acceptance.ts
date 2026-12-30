import { parse } from 'acorn'
import { parseHTML } from 'linkedom'

export type ExplicitStructureRequirement = {
  kind: 'table' | 'distinct_photos'
  scope: 'homepage' | 'unspecified' | 'uncertain'
  minimum: number
  evidence: { text: string; start: number; end: number }
}
export type BriefStructureFinding = {
  requirement: ExplicitStructureRequirement
  status: 'satisfied' | 'missing' | 'unverifiable'
  observed: number
  message: string
}

const NEGATED =
  /\b(?:no|not|never|without|avoid|omit|optional|optionally|perhaps|maybe|example|examples|don['’]t|doesn['’]t|shouldn['’]t|instead of)\b/i
const DIRECTIVE =
  /\b(?:include|use|show|display|render|provide|build|create|add|need|want|require|with|must)\b/i
const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
]
const HOME_SCOPE = /\b(?:home\s*page|main\s+page)\b/gi
const hasOtherPageScope = (text: string): boolean =>
  /\b(?:pages?|routes?|screens?)\b/i.test(text.replace(HOME_SCOPE, ''))
const requirementScope = (
  clause: string,
  brief: string,
): ExplicitStructureRequirement['scope'] => {
  const explicitHome = /\b(?:home\s*page|main\s+page)\b/i.test(clause)
  if (explicitHome && !hasOtherPageScope(clause)) return 'homepage'
  return hasOtherPageScope(brief) ? 'uncertain' : 'unspecified'
}

/** Extract explicit, affirmative structure requests, never infer a site genre. */
export const extractExplicitStructureRequirements = (
  brief: string,
): ExplicitStructureRequirement[] => {
  const requirements: ExplicitStructureRequirement[] = []
  for (const clause of brief.matchAll(/[^.!?;\n]+/g)) {
    const text = clause[0]
    const table = /\btable\b/i.exec(text)
    if (table && !/^table\s+of\s+contents\b/i.test(text.slice(table.index))) {
      const prefix = text.slice(0, table.index + table[0].length)
      const directTable =
        /\b(?:include|use|show|display|render|provide|build|create|add|with)\s+(?:(?:a|an|the)\s+)?(?:html\s+)?table\b/i.test(
          prefix,
        )
      const uiTable =
        /\b(?:editable|sortable|filterable|tabular|comparison|data)\b[^,;.!?\n]{0,45}\btable\b/i.test(
          prefix,
        )
      if (!NEGATED.test(prefix) && (directTable || uiTable)) {
        requirements.push({
          kind: 'table',
          scope: requirementScope(text, brief),
          minimum: 1,
          evidence: {
            text: prefix,
            start: clause.index,
            end: clause.index + prefix.length,
          },
        })
      }
    }
    const photo =
      /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:distinct|different|unique|real|relevant|stock|large|small|high[- ]quality|pexels|unsplash)\s+){0,5}(?:photos|photographs)\b/gi
    for (const match of text.matchAll(photo)) {
      const prefix = text.slice(0, match.index + match[0].length)
      if (
        NEGATED.test(prefix) ||
        !DIRECTIVE.test(prefix) ||
        /\b(?:at most|up to|maximum|no more than)\b/i.test(prefix)
      )
        continue
      const minimum = /^\d+$/.test(match[1])
        ? Number(match[1])
        : NUMBER_WORDS.indexOf(match[1].toLowerCase())
      if (minimum < 1 || minimum > 100) continue
      requirements.push({
        kind: 'distinct_photos',
        scope: requirementScope(text, brief),
        minimum,
        evidence: {
          text: prefix,
          start: clause.index,
          end: clause.index + prefix.length,
        },
      })
    }
  }
  return requirements
}

type Node = { type: string; [key: string]: unknown }
const isNode = (value: unknown): value is Node =>
  !!value &&
  typeof value === 'object' &&
  'type' in value &&
  typeof value.type === 'string'
const children = (node: Node): Node[] =>
  Object.values(node).flatMap((value) =>
    Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [],
  )
const visit = (node: Node, callback: (node: Node) => void): void => {
  callback(node)
  for (const child of children(node)) visit(child, callback)
}
const propertyName = (node: unknown): string | undefined => {
  if (
    !isNode(node) ||
    node.type !== 'MemberExpression' ||
    !isNode(node.property)
  )
    return
  return node.computed
    ? typeof node.property.value === 'string'
      ? node.property.value
      : undefined
    : typeof node.property.name === 'string'
      ? node.property.name
      : undefined
}
const literalMarkup = (node: unknown): string => {
  if (!isNode(node)) return ''
  const parts: string[] = []
  visit(node, (child) => {
    if (child.type === 'Literal' && typeof child.value === 'string')
      parts.push(child.value)
    if (
      child.type === 'TemplateElement' &&
      child.value &&
      typeof child.value === 'object' &&
      'raw' in child.value &&
      typeof child.value.raw === 'string'
    )
      parts.push(child.value.raw)
  })
  return parts.join(' ')
}

/** Recognize relevant DOM construction; a script's mere presence proves nothing. */
const dynamicStructure = (
  scripts: readonly { text: string; module: boolean }[],
): Set<ExplicitStructureRequirement['kind']> => {
  const uncertain = new Set<ExplicitStructureRequirement['kind']>()
  for (const script of scripts) {
    let ast: Node
    try {
      const parsed: unknown = parse(script.text, {
        ecmaVersion: 'latest',
        sourceType: script.module ? 'module' : 'script',
      })
      if (!isNode(parsed)) continue
      ast = parsed
    } catch {
      continue
    }
    visit(ast, (node) => {
      const property = propertyName(
        node.type === 'AssignmentExpression' ? node.left : node.callee,
      )
      if (
        node.type === 'AssignmentExpression' &&
        ['src', 'srcset', 'background', 'backgroundImage'].includes(
          property ?? '',
        )
      )
        uncertain.add('distinct_photos')
      if (node.type === 'CallExpression' && property === 'createElement') {
        const first = Array.isArray(node.arguments)
          ? node.arguments[0]
          : undefined
        const tag =
          isNode(first) &&
          first.type === 'Literal' &&
          typeof first.value === 'string'
            ? first.value.toLowerCase()
            : undefined
        if (!tag || ['table', 'tr', 'td', 'th'].includes(tag))
          uncertain.add('table')
        if (!tag || ['img', 'picture'].includes(tag))
          uncertain.add('distinct_photos')
      }
      if (
        (node.type === 'AssignmentExpression' &&
          ['innerHTML', 'outerHTML'].includes(property ?? '')) ||
        (node.type === 'CallExpression' &&
          ['insertAdjacentHTML', 'write', 'writeln'].includes(property ?? ''))
      ) {
        const markup =
          node.type === 'AssignmentExpression'
            ? literalMarkup(node.right)
            : children(node).map(literalMarkup).join(' ')
        if (!/<[a-z][\s\S]*?>/i.test(markup)) {
          uncertain.add('table')
          uncertain.add('distinct_photos')
        }
        if (
          /<(?:table|tr|td|th)\b|\brole\s*=\s*["']?(?:table|grid)\b/i.test(
            markup,
          )
        )
          uncertain.add('table')
        if (/<(?:img|picture)\b|background(?:-image)?\s*:/i.test(markup))
          uncertain.add('distinct_photos')
      }
    })
  }
  return uncertain
}

const identity = (value: string): string | undefined => {
  try {
    const url = new URL(value)
    return /^https?:$/.test(url.protocol)
      ? `${url.origin}${url.pathname}`
      : undefined
  } catch {
    return
  }
}
const cssUrls = (value: string): string[] =>
  [...value.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]*))\s*\)/gi)].map(
    (match) => match[1] ?? match[2] ?? match[3],
  )
const excluded = (element: Element): boolean => {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (
      node.matches(
        'script,style,template,noscript,pre,code,[hidden],[inert],[aria-hidden="true"]',
      ) ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(
        node.getAttribute('style') ?? '',
      ) ||
      node.classList.contains('hidden') ||
      node.classList.contains('sr-only')
    )
      return true
  }
  return false
}

/** Source-DOM evidence only. No script execution, visibility computation, or semantic image judgment. */
export const auditExplicitBriefStructure = (
  html: string,
  requirements: readonly ExplicitStructureRequirement[],
  media: { photos: readonly { url: string }[] },
): BriefStructureFinding[] => {
  const { document } = parseHTML(html)
  const scripts = [...document.querySelectorAll('script:not([src])')]
    .filter((node) => !node.closest('template'))
    .map((node) => ({
      text: node.textContent ?? '',
      module: node.getAttribute('type') === 'module',
    }))
  const uncertain = dynamicStructure(scripts)
  // A matching hiding rule needs a browser cascade/layout check; never count
  // such a target as visible just because it appears in the parsed document.
  const cssVisibilityUnknown = new Set<Element>()
  for (const style of document.querySelectorAll('style')) {
    try {
      for (const rule of [
        ...((style as HTMLStyleElement).sheet?.cssRules ?? []),
      ]) {
        if (
          !('selectorText' in rule) ||
          typeof rule.selectorText !== 'string' ||
          !('style' in rule)
        )
          continue
        const declaration = rule.style as CSSStyleDeclaration
        if (
          declaration.getPropertyValue('display') === 'none' ||
          declaration.getPropertyValue('visibility') === 'hidden'
        ) {
          for (const target of document.querySelectorAll(rule.selectorText))
            cssVisibilityUnknown.add(target)
        }
      }
    } catch {
      /* Other validation owns malformed CSS. */
    }
  }
  const visible = (
    element: Element,
    kind: ExplicitStructureRequirement['kind'],
  ): boolean => {
    if (excluded(element)) return false
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (cssVisibilityUnknown.has(node)) {
        uncertain.add(kind)
        return false
      }
    }
    return true
  }
  const known = new Set(
    media.photos
      .map((photo) => identity(photo.url))
      .filter((value): value is string => !!value),
  )
  const placed = new Set<string>()
  const addPhoto = (value: string): void => {
    const key = identity(value)
    if (key && known.has(key)) placed.add(key)
    else if (key) uncertain.add('distinct_photos')
  }
  for (const image of document.querySelectorAll('img')) {
    if (
      !visible(image, 'distinct_photos') ||
      /\b(?:logo|icon|avatar)\b/i.test(image.getAttribute('alt') ?? '')
    )
      continue
    const src = image.getAttribute('src')
    if (src) addPhoto(src)
    // Responsive alternatives are one placement; they cannot inflate the count.
    if (!src && image.hasAttribute('srcset')) uncertain.add('distinct_photos')
  }
  for (const element of document.querySelectorAll('[style]')) {
    if (!visible(element, 'distinct_photos')) continue
    for (const url of cssUrls(
      (element as HTMLElement).style.backgroundImage ||
        (element as HTMLElement).style.background ||
        '',
    ))
      addPhoto(url)
  }
  for (const style of document.querySelectorAll('style')) {
    try {
      for (const rule of [
        ...((style as HTMLStyleElement).sheet?.cssRules ?? []),
      ]) {
        if (
          !('selectorText' in rule) ||
          typeof rule.selectorText !== 'string' ||
          !('style' in rule)
        ) {
          if (cssUrls(rule.cssText).length) uncertain.add('distinct_photos')
          continue
        }
        const declaration = rule.style as CSSStyleDeclaration
        const urls = cssUrls(
          declaration.backgroundImage ||
            declaration.background ||
            declaration.getPropertyValue('background-image') ||
            '',
        )
        if (!urls.length) continue
        if (/::|:(?:hover|focus|active|before|after)/.test(rule.selectorText)) {
          uncertain.add('distinct_photos')
          continue
        }
        const targets = [
          ...document.querySelectorAll(rule.selectorText),
        ].filter(
          (node) =>
            node.matches('main,section,article,header,figure,div') &&
            visible(node, 'distinct_photos'),
        )
        if (targets.length) for (const url of urls) addPhoto(url)
      }
    } catch {
      if (cssUrls(style.textContent ?? '').length)
        uncertain.add('distinct_photos')
    }
  }
  const tables = [
    ...document.querySelectorAll('table,[role="table"],[role="grid"]'),
  ].filter(
    (table) =>
      visible(table, 'table') &&
      [...table.querySelectorAll('tr,[role="row"]')].some((row) =>
        row.querySelector(
          'td,th,[role="cell"],[role="gridcell"],[role="columnheader"]',
        ),
      ),
  ).length
  return requirements.map<BriefStructureFinding>((requirement) => {
    const observed = requirement.kind === 'table' ? tables : placed.size
    if (requirement.scope === 'uncertain')
      return {
        requirement,
        status: 'unverifiable',
        observed,
        message: `${requirement.kind}: page scope is ambiguous or names another page; homepage DOM cannot establish this requirement`,
      }
    const status =
      observed >= requirement.minimum
        ? 'satisfied'
        : uncertain.has(requirement.kind)
          ? 'unverifiable'
          : 'missing'
    return {
      requirement,
      status,
      observed,
      message: `${requirement.kind}: observed ${observed}, requested at least ${requirement.minimum}; ${status === 'unverifiable' ? 'dynamic or unclassified content needs rendered-DOM verification' : 'source-DOM evidence only'}`,
    }
  })
}
