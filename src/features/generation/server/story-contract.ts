import { parseHTML } from 'linkedom'
import { buildStoryRuntime } from '@/features/generation/server/story-runtime'

export const STORY_ROOT = 'sf-story'
export const STORY_SLOT = '<!--SHIPFAST_STORY-->'

/** Provider output constraints; parseStoryPlan remains the runtime authority. */
export const STORY_PLAN_RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'ship_fast_story_plan',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: [
        'title',
        'premise',
        'protagonist',
        'composition',
        'palette',
        'chapters',
        'closingAction',
      ],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 160, pattern: '\\S' },
        premise: {
          type: 'string',
          minLength: 1,
          maxLength: 3000,
          pattern: '\\S',
        },
        protagonist: {
          type: 'string',
          minLength: 1,
          maxLength: 3000,
          pattern: '\\S',
        },
        composition: {
          type: 'string',
          enum: ['editorial', 'technical', 'immersive'],
        },
        palette: {
          type: 'object',
          additionalProperties: false,
          required: ['background', 'foreground', 'accent'],
          properties: {
            background: {
              type: 'string',
              minLength: 7,
              maxLength: 7,
              pattern: '^#[0-9a-fA-F]{6}$',
            },
            foreground: {
              type: 'string',
              minLength: 7,
              maxLength: 7,
              pattern: '^#[0-9a-fA-F]{6}$',
            },
            accent: {
              type: 'string',
              minLength: 7,
              maxLength: 7,
              pattern: '^#[0-9a-fA-F]{6}$',
            },
          },
        },
        chapters: {
          type: 'array',
          minItems: 2,
          maxItems: 12,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['heading', 'narrative', 'visualChange'],
            properties: {
              heading: {
                type: 'string',
                minLength: 1,
                maxLength: 160,
                pattern: '\\S',
              },
              narrative: {
                type: 'string',
                minLength: 1,
                maxLength: 3000,
                pattern: '\\S',
              },
              visualChange: {
                type: 'string',
                minLength: 1,
                maxLength: 3000,
                pattern: '\\S',
              },
            },
          },
        },
        closingAction: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'detail'],
          properties: {
            label: {
              type: 'string',
              minLength: 1,
              maxLength: 160,
              pattern: '\\S',
            },
            detail: {
              type: 'string',
              minLength: 1,
              maxLength: 3000,
              pattern: '\\S',
            },
          },
        },
      },
    },
  },
} as const

export type StoryChapter = {
  id: string
  heading: string
  narrative: string
  visualChange: string
}

export type StoryPlan = {
  title: string
  premise: string
  protagonist: string
  composition: 'editorial' | 'technical' | 'immersive'
  palette: { background: string; foreground: string; accent: string }
  chapters: StoryChapter[]
  closingAction: { label: string; detail: string }
}

export type StoryArtifact = {
  markup: string
  css: string
  script: string
}

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Story contract: expected an object')
  }
  return value as Record<string, unknown>
}

const text = (value: unknown, field: string, max = 3000): string => {
  if (typeof value !== 'string') {
    const received =
      value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
    throw new Error(
      `Story contract: ${field} expected a string; received ${received}`,
    )
  }
  if (!value.trim()) {
    throw new Error(
      `Story contract: ${field} expected a nonempty string (length ${value.length}, maximum ${max})`,
    )
  }
  if (value.length > max) {
    throw new Error(
      `Story contract: ${field} text length ${value.length} exceeds maximum ${max}`,
    )
  }
  return value.trim()
}

const json = (source: string): unknown =>
  JSON.parse(
    source
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )

const storyColorLuminance = (hex: string): number => {
  const linearChannel = (offset: number): number => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  }
  return (
    0.2126 * linearChannel(1) +
    0.7152 * linearChannel(3) +
    0.0722 * linearChannel(5)
  )
}

export const parseStoryPlan = (source: string): StoryPlan => {
  const value = object(json(source))
  const palette = object(value.palette)
  const action = object(value.closingAction)
  if (
    !Array.isArray(value.chapters) ||
    value.chapters.length < 2 ||
    value.chapters.length > 12
  ) {
    throw new Error('Story contract: expected two to twelve chapters')
  }
  const color = (value: unknown, field: string): string => {
    const result = text(value, field, 7)
    if (!/^#[\da-f]{6}$/i.test(result))
      throw new Error(`Story contract: ${field} expected a six-digit hex color`)
    return result
  }
  const parsedPalette = {
    background: color(palette.background, 'palette.background'),
    foreground: color(palette.foreground, 'palette.foreground'),
    accent: color(palette.accent, 'palette.accent'),
  }
  const backgroundLuminance = storyColorLuminance(parsedPalette.background)
  const foregroundLuminance = storyColorLuminance(parsedPalette.foreground)
  const contrast =
    (Math.max(backgroundLuminance, foregroundLuminance) + 0.05) /
    (Math.min(backgroundLuminance, foregroundLuminance) + 0.05)
  // Compare the unrounded ratio: 4.499:1 does not meet the body-text threshold.
  if (contrast < 4.5) {
    throw new Error(
      `Story contract: palette.foreground ${parsedPalette.foreground} against palette.background ${parsedPalette.background} has contrast ${contrast}:1; expected at least 4.5:1 for body text`,
    )
  }
  return {
    title: text(value.title, 'title', 160),
    premise: text(value.premise, 'premise'),
    protagonist: text(value.protagonist, 'protagonist'),
    composition:
      value.composition === 'technical' || value.composition === 'immersive'
        ? value.composition
        : 'editorial',
    palette: parsedPalette,
    chapters: value.chapters.map((raw, index) => {
      const chapter = object(raw)
      return {
        id: `${STORY_ROOT}-${index + 1}`,
        heading: text(chapter.heading, `chapters[${index}].heading`, 160),
        narrative: text(chapter.narrative, `chapters[${index}].narrative`),
        visualChange: text(
          chapter.visualChange,
          `chapters[${index}].visualChange`,
        ),
      }
    }),
    closingAction: {
      label: text(action.label, 'closingAction.label', 160),
      detail: text(action.detail, 'closingAction.detail'),
    },
  }
}

export const parseStoryArtifact = (
  source: string,
  plan: StoryPlan,
): StoryArtifact => {
  const value = object(json(source))
  const artifact = {
    markup: text(value.markup, 'artifact.markup', 80_000),
    css: text(value.css, 'artifact.css', 40_000),
    script: text(value.script, 'artifact.script', 30_000),
  }
  const { document } = parseHTML(`<html><body>${artifact.markup}</body></html>`)
  const roots = document.body.children
  const root = roots[0]
  if (
    roots.length !== 1 ||
    root?.id !== STORY_ROOT ||
    root.tagName !== 'SECTION'
  ) {
    throw new Error('Story contract: expected one owned section')
  }
  const forbiddenElement = root.querySelector(
    'script,style,link,iframe,html,body',
  )
  const documentTag = artifact.markup.match(/<\/?(?:html|head|body)\b[^>]*>/i)
  if (forbiddenElement || documentTag) {
    throw new Error(
      `Story contract: remove ${forbiddenElement?.outerHTML.slice(0, 180) ?? documentTag?.[0]} from markup. Return only section content; put all CSS in css and the pure renderer body in script. No stylesheet links.`,
    )
  }
  if (
    [root, ...root.querySelectorAll('*')].some((element) =>
      [...element.attributes].some((attribute) => /^on/i.test(attribute.name)),
    )
  )
    throw new Error(
      'Story contract: inline event handlers are not owned scripts',
    )
  const ids = [...root.querySelectorAll('[id]')].map((element) => element.id)
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => !id.startsWith(`${STORY_ROOT}-`))
  ) {
    throw new Error('Story contract: duplicate or unowned identifiers')
  }
  const chapters = [...root.querySelectorAll('[data-story-chapter]')]
  if (chapters.length !== plan.chapters.length) {
    throw new Error(
      `Story contract: expected ${plan.chapters.length} chapters (${plan.chapters.map((chapter) => chapter.id).join(', ')}), found ${chapters.length} (${chapters.map((chapter) => chapter.id).join(', ')})`,
    )
  }
  for (const [index, chapter] of chapters.entries()) {
    if (chapter.id !== plan.chapters[index].id) {
      throw new Error(
        `Story contract: chapter ${index + 1} must have id ${plan.chapters[index].id}, received ${chapter.id}`,
      )
    }
    if (
      ![...chapter.querySelectorAll('h1,h2,h3,h4,h5,h6')].some((heading) =>
        heading.textContent?.trim(),
      )
    ) {
      throw new Error(
        `Story contract: ${chapter.id} needs a nonempty heading (h1–h6)`,
      )
    }
    if (
      ![...chapter.querySelectorAll('p')].some((paragraph) =>
        paragraph.textContent?.trim(),
      )
    ) {
      throw new Error(
        `Story contract: ${chapter.id} needs a nonempty narrative paragraph`,
      )
    }
  }
  if (
    !root.querySelector('[data-story-protagonist]') ||
    !root.querySelector('[data-story-action]')
  ) {
    throw new Error('Story contract: missing protagonist or closing action')
  }
  const cssTokens = artifact.css.replace(
    /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    '',
  )
  let depth = 0
  for (const token of cssTokens.replace(/\\./g, '')) {
    if (token === '{') depth++
    if (token === '}' && --depth < 0)
      throw new Error('Story contract: CSS escapes its scope')
  }
  if (depth !== 0) throw new Error('Story contract: unbalanced CSS')
  if (
    /<\/style/i.test(artifact.css) ||
    /@(?!media\b|supports\b|container\b)[\w-]+/i.test(cssTokens)
  ) {
    throw new Error(
      'Story contract: styles must be local, without imports or global definitions',
    )
  }
  if (
    !/prefers-reduced-motion\s*:\s*reduce/.test(artifact.css) ||
    !/@media[^{}]*max-width/.test(artifact.css)
  ) {
    throw new Error(
      'Story contract: mobile and reduced-motion layouts required',
    )
  }
  if (/<\/script/i.test(artifact.script))
    throw new Error('Story contract: invalid script boundary')
  const forbiddenScript = artifact.script.match(
    /\b(?:window|document|addEventListener|requestAnimationFrame|setTimeout|setInterval|IntersectionObserver|MutationObserver|ResizeObserver|getBoundingClientRect)\b/,
  )
  if (forbiddenScript) {
    throw new Error(
      `Story contract: renderer uses forbidden ${forbiddenScript[0]}. Paint only the supplied progress using root.querySelector; runtime owns events, geometry and lifecycle. Remove the listener/setup code, keep only the drawing statements.`,
    )
  }
  if (!/\b(?:progress|chapterProgress)\b/.test(artifact.script)) {
    throw new Error('Story contract: renderer must use continuous progress')
  }
  // Some models return the complete renderer despite the function-body contract.
  // Adapt that representation without changing its drawing behavior.
  if (/^\s*(?:function\b|\([^)]*\)\s*=>)/.test(artifact.script)) {
    const renderer = artifact.script.trim().replace(/;\s*$/, '')
    new Function(`return (${renderer})`)
    artifact.script = `return (${renderer})(root, progress, chapterIndex, chapterProgress);`
  }
  // Syntax validation only: model code is never executed on the server.
  new Function(
    'root',
    'progress',
    'chapterIndex',
    'chapterProgress',
    artifact.script,
  )
  return { ...artifact, markup: root.outerHTML }
}

export const renderStoryArtifact = (artifact: StoryArtifact): string => {
  const { document } = parseHTML(`<html><body>${artifact.markup}</body></html>`)
  const root = document.getElementById(STORY_ROOT)
  if (!root) throw new Error('Story contract: missing section boundary')
  const style = document.createElement('style')
  style.textContent = `@scope (#${STORY_ROOT}) {${artifact.css}}`
  root.appendChild(style)
  return root.outerHTML
}

export const assembleStoryLanding = (
  landing: string,
  artifact: StoryArtifact,
): string => {
  const parts = landing.split(STORY_SLOT)
  if (parts.length !== 2)
    throw new Error('Story integration: expected exactly one placement slot')
  const { document } = parseHTML(landing)
  if (!document.body || !/<\/html\s*>/i.test(landing))
    throw new Error('Story integration: incomplete landing')
  if (
    [...document.querySelectorAll('[id]')].some((node) =>
      node.id.startsWith(STORY_ROOT),
    )
  ) {
    throw new Error(
      'Story integration: landing used reserved story identifiers',
    )
  }
  const slots = [...document.querySelectorAll('main')].flatMap((main) =>
    [...main.childNodes].filter(
      (node) => node.nodeType === 8 && node.textContent === 'SHIPFAST_STORY',
    ),
  )
  if (
    slots.length !== 1 ||
    slots[0].parentElement?.closest('[hidden],template,[aria-hidden="true"]')
  ) {
    throw new Error(
      'Story integration: slot must be directly in a visible main element',
    )
  }
  const assembled = parts[0] + renderStoryArtifact(artifact) + parts[1]
  const output = parseHTML(assembled).document
  if (!output.body.querySelector(`section#${STORY_ROOT}`)) {
    throw new Error(
      'Story integration: slot must be in the visible document body',
    )
  }
  const runtime = parseHTML(
    `<html><body>${buildStoryRuntime(artifact.script)}</body></html>`,
  ).document.body.firstElementChild
  if (!runtime) throw new Error('Story integration: missing runtime')
  output.body.appendChild(runtime)
  return output.toString()
}
