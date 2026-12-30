import { parseHTML } from 'linkedom'
import {
  parseStoryMediaScene,
  type StoryMediaAsset,
  type StoryMediaScene,
} from '@/features/generation/server/story-media'

export type StoryIllustrationScene = {
  kind?: 'illustration'
  markup: string
  tracks: {
    target: string
    property:
      | 'opacity'
      | 'translateX'
      | 'translateY'
      | 'rotate'
      | 'scale'
      | 'strokeDashoffset'
      | 'strokeWidth'
    values: number[]
  }[]
}

export type StoryScene = StoryIllustrationScene | StoryMediaScene

const PREFIX = 'sf-story-art-'
const TAGS = new Set([
  'svg',
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'mask',
  'pattern',
  'marker',
  'title',
  'desc',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'use',
])
const PROPERTIES = new Set<string>([
  'opacity',
  'translateX',
  'translateY',
  'rotate',
  'scale',
  'strokeDashoffset',
  'strokeWidth',
])
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Story scene: expected object')
  return value as Record<string, unknown>
}

export const parseStoryScene = (
  source: string,
  inventory: readonly StoryMediaAsset[] = [],
  chapterCount?: number,
): StoryScene => {
  const value = record(
    JSON.parse(
      source
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    ),
  )
  if (value.kind === 'media')
    return parseStoryMediaScene(source, inventory, chapterCount ?? 0)
  if (
    (value.kind !== undefined && value.kind !== 'illustration') ||
    Object.keys(value).some(
      (key) => key !== 'markup' && key !== 'tracks' && key !== 'kind',
    ) ||
    typeof value.markup !== 'string' ||
    value.markup.length > 80_000
  ) {
    throw new Error('Story scene: expected SVG markup and tracks only')
  }
  const { document } = parseHTML(`<html><body>${value.markup}</body></html>`)
  const svg = document.body.firstElementChild
  if (
    document.body.children.length !== 1 ||
    svg?.localName.toLowerCase() !== 'svg' ||
    [...document.body.childNodes].some(
      (node) => node.nodeType === 3 && node.textContent?.trim(),
    )
  ) {
    throw new Error('Story scene: expected one SVG')
  }
  const viewBox = (svg.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (
    viewBox.length !== 4 ||
    viewBox.some((number) => !Number.isFinite(number)) ||
    viewBox[2] <= 0 ||
    viewBox[3] <= 0 ||
    svg.getAttribute('role') !== 'img'
  ) {
    throw new Error('Story scene: SVG requires a valid viewBox and role="img"')
  }
  const elements = [svg, ...svg.querySelectorAll('*')]
  const ids = new Map<string, string>()
  const normalizedIds = new Set<string>()
  for (const element of elements) {
    if (!TAGS.has(element.localName.toLowerCase()))
      throw new Error(`Story scene: forbidden SVG element ${element.localName}`)
    const id = element.getAttribute('id')
    if (id !== null) {
      const safe = id
        .replace(/^sf-story-art-/, '')
        .replace(/[^A-Za-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
      const normalized = `${PREFIX}${safe}`
      if (!safe || ids.has(id) || normalizedIds.has(normalized))
        throw new Error('Story scene: empty or duplicate SVG identifier')
      ids.set(id, normalized)
      normalizedIds.add(normalized)
    }
  }
  const reference = (id: string): string => {
    const normalized = ids.get(id)
    if (!normalized) throw new Error(`Story scene: missing SVG reference ${id}`)
    return normalized
  }
  const labelledBy = svg.getAttribute('aria-labelledby')?.trim()
  if (
    !svg.getAttribute('aria-label')?.trim() &&
    !(
      labelledBy &&
      labelledBy
        .split(/\s+/)
        .every((id) =>
          elements.some(
            (element) => element.id === id && element.textContent?.trim(),
          ),
        )
    )
  ) {
    throw new Error('Story scene: SVG requires an accessible label')
  }
  for (const element of elements) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase()
      let content = attribute.value
      if (
        name.startsWith('on') ||
        name === 'src' ||
        name === 'srcset' ||
        /[\\]|@import|expression\s*\(|(?:image-set|image|src)\s*\(/i.test(
          content,
        )
      ) {
        throw new Error(`Story scene: forbidden SVG attribute ${name}`)
      }
      if (name === 'id') content = reference(content)
      else if (name === 'href' || name === 'xlink:href') {
        if (!content.startsWith('#'))
          throw new Error('Story scene: external SVG links are forbidden')
        content = `#${reference(content.slice(1))}`
      } else if (name === 'aria-labelledby' || name === 'aria-describedby') {
        content = content.trim().split(/\s+/).map(reference).join(' ')
      }
      content = content.replace(
        /url\(\s*(["']?)([^)]*?)\1\s*\)/gi,
        (_match, _quote: string, target: string) => {
          if (!target.trim().startsWith('#'))
            throw new Error('Story scene: external CSS URLs are forbidden')
          return `url(#${reference(target.trim().slice(1))})`
        },
      )
      if (/url\s*\(/i.test(content.replace(/url\(#[A-Za-z0-9_-]+\)/g, '')))
        throw new Error('Story scene: invalid CSS URL')
      element.setAttribute(attribute.name, content)
    }
  }
  const minimumFontSize = viewBox[2] * 0.04
  const fontSizes = new Map<(typeof elements)[number], number>()
  const fontSize = (element: (typeof elements)[number]): number => {
    const cached = fontSizes.get(element)
    if (cached !== undefined) return cached
    const inherited =
      element !== svg && element.parentElement
        ? fontSize(element.parentElement)
        : 16
    const inlineStyle = element.getAttribute('style') ?? ''
    if (/(?:^|;)\s*font\s*:/i.test(inlineStyle)) {
      throw new Error(
        'Story scene: unsupported font shorthand on a label ancestor; use explicit font-size',
      )
    }
    const declarations = [
      ...inlineStyle.matchAll(/(?:^|;)\s*font-size\s*:\s*([^;]+)/gi),
    ].map((match) => match[1])
    const declaration =
      [...declarations]
        .reverse()
        .find((entry) => /!important\s*$/i.test(entry)) ??
      declarations[declarations.length - 1]
    const authored = (declaration ?? element.getAttribute('font-size') ?? '')
      .trim()
      .replace(/\s*!important\s*$/i, '')
    let resolved = inherited
    if (authored && authored !== 'inherit' && authored !== 'unset') {
      const match = authored.match(
        /^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(px|em)?$/i,
      )
      if (!match)
        throw new Error(
          `Story scene: unsupported font-size "${authored}" on ${element.localName}; use unitless, px or inherited em sizing`,
        )
      resolved =
        Number(match[1]) * (match[2]?.toLowerCase() === 'em' ? inherited : 1)
      if (!Number.isFinite(resolved))
        throw new Error(
          `Story scene: non-finite font-size on ${element.localName}`,
        )
    }
    fontSizes.set(element, resolved)
    return resolved
  }
  for (const label of svg.querySelectorAll('text,tspan')) {
    // A parent text element containing only sized tspans has no glyphs of its own.
    if (
      ![...label.childNodes].some(
        (node) => node.nodeType === 3 && node.textContent?.trim(),
      )
    )
      continue
    const resolved = fontSize(label)
    if (resolved < minimumFontSize) {
      throw new Error(
        `Story scene: label ${JSON.stringify(label.textContent?.trim().slice(0, 60))} font-size ${resolved} is below minimum ${minimumFontSize} (4% of viewBox width ${viewBox[2]}); enlarge it and reserve label clearance`,
      )
    }
  }
  const meaningfulShapes = [
    ...svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon'),
  ].filter((element) => {
    if (element.closest('defs,clipPath,mask,pattern,marker')) return false
    const positive = (name: string): boolean =>
      Number.parseFloat(element.getAttribute(name) ?? '') > 0
    switch (element.localName.toLowerCase()) {
      case 'path':
        return /[LlHhVvCcSsQqTtAa]/.test(element.getAttribute('d') ?? '')
      case 'rect':
        return positive('width') && positive('height')
      case 'circle':
        return positive('r')
      case 'ellipse':
        return positive('rx') && positive('ry')
      case 'line':
        return (
          (element.getAttribute('x1') ?? '0') !==
            (element.getAttribute('x2') ?? '0') ||
          (element.getAttribute('y1') ?? '0') !==
            (element.getAttribute('y2') ?? '0')
        )
      default:
        return (
          (element
            .getAttribute('points')
            ?.trim()
            .split(/[\s,]+/).length ?? 0) >= 4
        )
    }
  })
  if (meaningfulShapes.length < 4)
    throw new Error('Story scene: expected at least four meaningful shapes')
  if (
    !Array.isArray(value.tracks) ||
    value.tracks.length < 1 ||
    value.tracks.length > 24
  )
    throw new Error('Story scene: expected one to twenty-four tracks')
  const seenTracks = new Set<string>()
  const tracks = value.tracks.map(
    (raw): StoryIllustrationScene['tracks'][number] => {
      const track = record(raw)
      if (
        typeof track.target !== 'string' ||
        typeof track.property !== 'string' ||
        !PROPERTIES.has(track.property) ||
        !Array.isArray(track.values) ||
        track.values.length < 2 ||
        track.values.length > 12 ||
        track.values.some(
          (number) => typeof number !== 'number' || !Number.isFinite(number),
        )
      ) {
        throw new Error('Story scene: invalid motion track')
      }
      const target = reference(track.target)
      const key = `${target}/${track.property}`
      if (seenTracks.has(key))
        throw new Error('Story scene: duplicate motion track')
      seenTracks.add(key)
      return {
        target,
        property:
          track.property as StoryIllustrationScene['tracks'][number]['property'],
        values: track.values as number[],
      }
    },
  )
  if (
    !tracks.some((track) =>
      track.values.some((number) => number !== track.values[0]),
    )
  ) {
    throw new Error(
      'Story scene: at least one motion track must contain changing numeric values; all tracks are constant',
    )
  }
  // Animate an owned parent so authored SVG placement remains intact. Numeric
  // appearance channels still address the original element and its references.
  const wrappers = new Map<string, string>()
  for (const track of tracks) {
    if (
      track.property === 'opacity' ||
      track.property === 'strokeDashoffset' ||
      track.property === 'strokeWidth'
    )
      continue
    let wrapperId = wrappers.get(track.target)
    if (!wrapperId) {
      if (track.target === svg.id)
        throw new Error(
          'Story scene: transform tracks must target a group or shape, not the SVG root',
        )
      const target = svg.querySelector(`#${track.target}`)
      if (!target?.parentNode)
        throw new Error('Story scene: missing transform target')
      wrapperId = `${track.target}-motion`
      let suffix = 2
      while (normalizedIds.has(wrapperId))
        wrapperId = `${track.target}-motion-${suffix++}`
      normalizedIds.add(wrapperId)
      const wrapper = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'g',
      )
      wrapper.setAttribute('id', wrapperId)
      target.parentNode.insertBefore(wrapper, target)
      wrapper.appendChild(target)
      wrappers.set(track.target, wrapperId)
    }
    track.target = wrapperId
  }
  return { kind: 'illustration', markup: svg.outerHTML, tracks }
}

/** Produces a function body; the story runtime supplies root and progress. */
export const buildSceneRenderer = (scene: StoryIllustrationScene): string => `
const tracks = ${JSON.stringify(scene.tracks)};
const transforms = new Map();
const amount = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
for (const track of tracks) {
  const element = root.querySelector('#' + track.target);
  if (!element) continue;
  const position = amount * (track.values.length - 1);
  const index = Math.min(track.values.length - 2, Math.floor(position));
  const fraction = position - index;
  const value = track.values[index] * (1 - fraction) + track.values[index + 1] * fraction;
  const attribute = { opacity: 'opacity', strokeDashoffset: 'stroke-dashoffset', strokeWidth: 'stroke-width' }[track.property];
  if (attribute) {
    element.setAttribute(attribute, String(value));
    element.style.setProperty(attribute, String(value));
  }
  else {
    const pose = transforms.get(element) || { translateX: 0, translateY: 0, rotate: 0, scale: 1 };
    pose[track.property] = value;
    transforms.set(element, pose);
  }
}
for (const [element, pose] of transforms) {
  element.style.transformBox = 'fill-box';
  element.style.transformOrigin = 'center';
  element.style.transform = 'translateX(' + pose.translateX + 'px) translateY(' + pose.translateY + 'px) rotate(' + pose.rotate + 'deg) scale(' + pose.scale + ')';
}
`
