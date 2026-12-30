export function getElementIndex(element: HTMLElement) {
  const parent = element.parentElement
  if (!parent) return 1

  return (
    Array.from(parent.children)
      .filter((child) => child.tagName === element.tagName)
      .indexOf(element) + 1
  )
}

export function getElementPath(
  root: HTMLElement,
  element: HTMLElement,
): string {
  const parts: string[] = []
  let current: HTMLElement | null = element

  while (current && current !== root) {
    const tagName = current.tagName.toLowerCase()
    const id = current.id ? `#${current.id}` : ''
    const index = id ? '' : `:nth-of-type(${getElementIndex(current)})`
    parts.unshift(`${tagName}${id}${index}`)
    current = current.parentElement
  }

  return parts.join(' > ') || element.tagName.toLowerCase()
}

export type InspectorSelection = {
  tag: string
  elementPath: string
  textContent: string
  outerHTML: string
  boundingBox: { x: number; y: number; width: number; height: number }
  /** Exported page label (from nearest data-sf-export-page ancestor). */
  pageLabel?: string
  /** Durable style anchor for the nearest editable section ancestor. */
  sectionAnchor?: string
  /** generated module name (from data-element-component) — legacy/optional, deprecated for DOM-based targeting. */
  elementComponent?: string
  /** generated source variable name (from data-element-var) — legacy/optional, deprecated for DOM-based targeting. */
  elementVar?: string
}

function normalizeText(value: string | null) {
  return value?.trim().replace(/\s+/g, ' ') ?? ''
}

export function sanitizeInlineEditorElement(element: HTMLElement) {
  const hadTranslationShimmer = element.classList.contains(
    'sf-translation-shimmer',
  )
  element.removeAttribute('contenteditable')
  element.removeAttribute('data-ship-fast-inline-editing')
  if (hadTranslationShimmer) {
    element.classList.remove('sf-translation-shimmer')
    element.classList.remove('text-muted-foreground')
  }
  if (element.hasAttribute('class') && !element.className.trim()) {
    element.removeAttribute('class')
  }

  if (!element.hasAttribute('style')) return

  const outline = element.style.outline
  if (outline.includes('hsl(var(--primary))') || outline.includes('primary')) {
    element.style.outline = ''
  }
  if (element.style.outlineOffset === '2px') {
    element.style.outlineOffset = ''
  }
  if (element.style.cursor === 'text') {
    element.style.cursor = ''
  }
  const looksLikeTranslationShimmer =
    hadTranslationShimmer ||
    (element.style.color === 'transparent' &&
      element.style.backgroundImage.toLowerCase().includes('currentcolor'))
  if (looksLikeTranslationShimmer && element.style.color === 'transparent') {
    element.style.color = ''
  }
  if (looksLikeTranslationShimmer && element.style.backgroundClip === 'text') {
    element.style.backgroundClip = ''
  }
  if (
    looksLikeTranslationShimmer &&
    element.style.webkitBackgroundClip === 'text'
  ) {
    element.style.webkitBackgroundClip = ''
  }
  const backgroundImage = element.style.backgroundImage
  if (
    looksLikeTranslationShimmer &&
    backgroundImage.toLowerCase().includes('currentcolor')
  ) {
    element.style.backgroundImage = ''
  }
  if (!element.getAttribute('style')?.trim()) {
    element.removeAttribute('style')
  }
}

function serializeElementForSelection(element: HTMLElement): string {
  const clone = element.cloneNode(true)
  if (!(clone instanceof HTMLElement)) return element.outerHTML

  sanitizeInlineEditorElement(clone)
  clone
    .querySelectorAll<HTMLElement>(
      '[contenteditable], [data-ship-fast-inline-editing]',
    )
    .forEach(sanitizeInlineEditorElement)
  clone
    .querySelectorAll<HTMLElement>('.sf-translation-shimmer')
    .forEach(sanitizeInlineEditorElement)

  return clone.outerHTML
}

const warnedLegacyModuleKeys = new Set<string>()

/** Warn once per module when a legacy `data-element-*` marker is still the
 *  only targeting information a selection carries. These markers are kept for
 *  backwards compatibility with Generated sessions but are deprecated — see
 *  docs/DOM_BASED_ANCHORS.md for the DOM-based anchor contract. */
function warnLegacyModuleMarker(component: string, elementVar?: string) {
  const key = `${component}${elementVar ?? ''}`
  if (warnedLegacyModuleKeys.has(key)) return
  warnedLegacyModuleKeys.add(key)
  console.warn(
    `[ship-fast] Deprecated: selection relies on legacy generated module markers ` +
      `(data-element-component="${component}"` +
      `${elementVar ? `, data-element-var="${elementVar}"` : ''}). ` +
      `Prefer DOM-based anchors (id, class, data-sf-export-page) — ` +
      `see docs/DOM_BASED_ANCHORS.md#migration-from-legacy-module-markers.`,
  )
}

/** Walk up from `element` to the nearest ancestor (inclusive) carrying
 *  `data-element-component`. Returns the module name + source variable, or
 *  `undefined` if no generated module marker is found (HTML sessions).
 *
 * @deprecated Legacy function for module-based targeting. Use DOM-based
 *             anchors (id, class, data-sf-export-page) instead. */
function findGeneratedModule(
  element: HTMLElement,
): { elementComponent: string; elementVar?: string } | undefined {
  let current: HTMLElement | null = element
  while (current) {
    const component = current.getAttribute('data-element-component')
    if (component) {
      const elementVar = current.getAttribute('data-element-var') ?? undefined
      warnLegacyModuleMarker(component, elementVar)
      return { elementComponent: component, elementVar }
    }
    current = current.parentElement
  }
  return undefined
}

function findExportedPageLabel(element: HTMLElement): string | undefined {
  const pageElement = element.closest('[data-sf-export-page]')
  if (!(pageElement instanceof HTMLElement)) return undefined
  return pageElement.getAttribute('data-sf-export-page') ?? undefined
}

function cssAttributeSelectorValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function cssIdSelectorValue(value: string): string {
  return globalThis.CSS?.escape
    ? globalThis.CSS.escape(value)
    : value.replace(/([^\w-])/g, '\\$1')
}

/** Compute the durable style anchor for a single element, using a strict
 *  priority order (see docs/DOM_BASED_ANCHORS.md for the full contract):
 *
 *  1. `#id`                       — most stable DOM-based anchor
 *  2. `class` (full class string) — common DOM-based anchor
 *  3. `[data-sf-export-page="…"]` — DOM-based, not module-specific
 *  4. `[data-element-var="…"]`     — legacy module support, deprecated
 *
 *  Returns `undefined` when the element carries none of these markers. */
export function getElementStyleAnchor(
  element: HTMLElement,
): string | undefined {
  // Priority 1: ID (most stable DOM-based anchor)
  if (element.id) {
    return `#${cssIdSelectorValue(element.id)}`
  }

  // Priority 2: Class name (common DOM-based anchor)
  const className = element.getAttribute('class')?.trim()
  if (className) {
    return className
  }

  // Priority 3: Export page marker (DOM-based, not module-specific)
  const exportPage = element.getAttribute('data-sf-export-page')
  if (exportPage) {
    return `[data-sf-export-page="${cssAttributeSelectorValue(exportPage)}"]`
  }

  // Priority 4: Generated var (legacy module support, deprecated)
  const elementVar = element.getAttribute('data-element-var')
  if (elementVar) {
    return `[data-element-var="${cssAttributeSelectorValue(elementVar)}"]`
  }

  return undefined
}

/** Find the durable style anchor for the nearest editable section ancestor
 *  (section/article/aside/footer/header/main/[role="region"]) of `element`.
 *  Sections without any anchor are skipped — the walk continues outward until
 *  an anchored section is found or the document is exhausted. */
export function findSectionAnchor(element: HTMLElement): string | undefined {
  let current: HTMLElement | null = element.closest(
    'section, article, aside, footer, header, main, [role="region"]',
  )
  while (current) {
    const anchor = getElementStyleAnchor(current)
    if (anchor) return anchor
    current =
      current.parentElement?.closest(
        'section, article, aside, footer, header, main, [role="region"]',
      ) ?? null
  }
  return undefined
}

/** Build a serializable description of `element` relative to `root`, suitable
 *  for feeding an AI section-patcher later. Pure function — no DOM mutation. */
export function buildInspectorSelection(
  root: HTMLElement,
  element: HTMLElement,
): InspectorSelection {
  const rect = element.getBoundingClientRect()
  const module = findGeneratedModule(element)
  return {
    tag: element.tagName.toLowerCase(),
    elementPath: getElementPath(root, element),
    textContent: normalizeText(element.textContent).slice(0, 500),
    outerHTML: serializeElementForSelection(element).slice(0, 4000),
    boundingBox: {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    },
    pageLabel: findExportedPageLabel(element),
    sectionAnchor: findSectionAnchor(element),
    elementComponent: module?.elementComponent,
    elementVar: module?.elementVar,
  }
}
