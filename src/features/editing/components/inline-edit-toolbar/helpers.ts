export function parsePixelValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const parsed = Number.parseFloat(String(value ?? ''))
  return Number.isFinite(parsed) ? parsed : null
}

/** Resolve a translate() x/y token to pixels. Floating UI normally emits
 *  plain pixel offsets for both axes; a percentage (e.g. a "-50%" centering
 *  offset) is resolved against the element's own `axisSize` so it can be
 *  clamped the same way a pixel offset is. Unrecognized tokens resolve to 0
 *  rather than throwing — clamping is a best-effort viewport safeguard, not
 *  a layout guarantee. */
export function resolveTranslateAxis(token: string, axisSize: number): number {
  const pxMatch = token.match(/^(-?\d+(?:\.\d+)?)px$/i)
  if (pxMatch) return Number.parseFloat(pxMatch[1])
  const percentMatch = token.match(/^(-?\d+(?:\.\d+)?)%$/)
  if (percentMatch) return (Number.parseFloat(percentMatch[1]) / 100) * axisSize
  return 0
}

export function parseTranslate(
  value: unknown,
  width: number,
): { x: number; y: number } | null {
  const text = String(value ?? '').trim()
  const match = text.match(
    /^translate\(\s*([^,]+)\s*,\s*(-?\d+(?:\.\d+)?)px\s*\)$/i,
  )
  if (!match) return null
  const y = Number.parseFloat(match[2])
  if (!Number.isFinite(y)) return null
  return { x: resolveTranslateAxis(match[1].trim(), width), y }
}

export function formatPixelValue(value: number): string {
  const rounded = Number(value.toFixed(3))
  return `${rounded}px`
}

export const STYLE_SOURCE_ATTRIBUTE_ANCHORS = [
  'data-sf-export-page', // DOM-based, not module-specific
  'data-element-var', // Legacy module support, deprecated
  'data-element-component', // Legacy module support, deprecated
] as const

export function escapeAttributeSelectorValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function getStyleSourceAnchor(element: HTMLElement): {
  sourceAnchor: string
  occurrenceIndex: number
} {
  const id = element.getAttribute('id')
  if (id) {
    return {
      sourceAnchor: `#${id}`,
      occurrenceIndex: 0,
    }
  }

  const classAnchor = element.getAttribute('class') ?? ''
  if (classAnchor) {
    const doc = element.ownerDocument
    const peers = Array.from(
      doc.querySelectorAll(`[class="${CSS.escape(classAnchor)}"]`),
    )
    const at = peers.indexOf(element)
    return {
      sourceAnchor: classAnchor,
      occurrenceIndex: at < 0 ? 0 : at,
    }
  }

  const attributeAnchor = getAttributeStyleSourceAnchor(element)
  if (attributeAnchor) {
    return attributeAnchor
  }

  return {
    sourceAnchor: '',
    occurrenceIndex: 0,
  }
}

export function getAttributeStyleSourceAnchor(
  element: HTMLElement,
): { sourceAnchor: string; occurrenceIndex: number } | null {
  for (const attributeName of STYLE_SOURCE_ATTRIBUTE_ANCHORS) {
    const attributeValue = element.getAttribute(attributeName)
    if (!attributeValue) continue
    const peers = Array.from(
      element.ownerDocument.querySelectorAll<HTMLElement>(`[${attributeName}]`),
    ).filter((peer) => peer.getAttribute(attributeName) === attributeValue)
    const at = peers.indexOf(element)
    return {
      sourceAnchor: `[${attributeName}="${escapeAttributeSelectorValue(
        attributeValue,
      )}"]`,
      occurrenceIndex: at < 0 ? 0 : at,
    }
  }

  return null
}

export function isGeneratedPageRoot(element: HTMLElement): boolean {
  return (
    element.hasAttribute('data-sf-export-page') ||
    (element.getAttribute('data-element-component') === 'Stack' &&
      !!element.getAttribute('data-element-var'))
  )
}

export function findParentSectionElement(
  element: HTMLElement,
): HTMLElement | null {
  let current = element.parentElement
  let nearestSemantic: HTMLElement | null = null
  while (current) {
    const tag = current.tagName.toLowerCase()
    if (
      tag === 'section' ||
      tag === 'article' ||
      tag === 'aside' ||
      tag === 'footer' ||
      tag === 'header' ||
      tag === 'main' ||
      current.getAttribute('role') === 'region'
    ) {
      nearestSemantic ??= current
      if (
        current.id ||
        current.hasAttribute('data-element-var') ||
        current.hasAttribute('data-element-component') ||
        current.hasAttribute('data-sf-export-page')
      ) {
        return current
      }
    }
    current = current.parentElement
  }
  return nearestSemantic
}

/** The immediate parent element the selection can be promoted to, bounded so
 *  it never escapes the generated page into the preview chrome (`.genui-preview`
 *  / `[data-preview-container]`) or the document body. Returns null at the page
 *  root, which naturally hides the button once there's nothing above to edit. */
export function findSelectableParent(element: HTMLElement): HTMLElement | null {
  const parent = element.parentElement
  if (!parent) return null
  const tag = parent.tagName.toLowerCase()
  if (tag === 'body' || tag === 'html') return null
  if (
    parent.classList.contains('genui-preview') ||
    parent.hasAttribute('data-preview-container')
  ) {
    return null
  }
  return parent
}

export function findPageElement(element: HTMLElement): HTMLElement | null {
  const exportPageElement = element.closest('[data-sf-export-page]')
  if (exportPageElement instanceof HTMLElement) return exportPageElement

  let current = element.parentElement
  let generatedPageStack: HTMLElement | null = null
  while (current) {
    if (
      current.classList.contains('genui-preview') ||
      current.hasAttribute('data-preview-container')
    ) {
      break
    }
    if (isGeneratedPageRoot(current)) {
      generatedPageStack = current
    }
    current = current.parentElement
  }
  return generatedPageStack
}

export function stripTemporaryInlineEditingStyle(
  element: HTMLElement,
  style: string | null,
): string | null {
  if (!style || element.dataset.shipFastInlineEditing !== 'true') return style

  const scratch = element.ownerDocument.createElement('div')
  scratch.setAttribute('style', style)
  if (scratch.style.cursor === 'text') {
    scratch.style.cursor = ''
  }
  if (scratch.style.outline.includes('hsl(var(--primary))')) {
    scratch.style.outline = ''
  }
  if (scratch.style.outlineOffset === '2px') {
    scratch.style.outlineOffset = ''
  }
  const next = scratch.getAttribute('style')?.trim()
  return next ? next : null
}
