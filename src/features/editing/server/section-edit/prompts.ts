import type { InspectorSelection } from '@/features/editing/element-path'
import type { EditMemoryEntry, SiteEditContext } from './types.ts'
import {
  MAX_INSTRUCTION_CHARS,
  MAX_SELECTION_HTML_CHARS,
  MAX_TSX_SOURCE_CHARS,
} from './types.ts'

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

export function buildHtmlToolOnlyEditPrompt(
  selection: InspectorSelection,
  instruction: string,
  previewHtml: string,
): { system: string; user: string } {
  const system = [
    'You are editing an HTML page with inline editor tools.',
    'Read the user instruction and first decide the smallest set of tool calls that satisfies it.',
    'Use only the available tools when the requested edit can be represented as text, style, image, link, deletion, or section rewrite operations.',
    'Match the existing visual language: reuse the page fonts, colors, spacing, and component styles already present. Never introduce a visual style that clashes with the rest of the page.',
    'For visual styling requests, call styleApply. For copy requests, call textRewrite.',
    'For meaningfully different copy in a region, use sectionRewrite with bounded replacement HTML only when the smaller tools are insufficient.',
    'Preserve surrounding structure, classes, inline handlers, and icons unless the instruction explicitly asks to change them.',
    'If no available tool can perform the edit, return no tool calls — never invent a tool or emit freeform HTML.',
  ].join('\n')

  const user = [
    `User instruction: ${truncate(instruction, MAX_INSTRUCTION_CHARS)}`,
    '',
    `Selected element tag: ${selection.tag}`,
    `Selected element path: ${selection.elementPath}`,
    `Selected element text: ${truncate(selection.textContent, 1000)}`,
    `Selected element source anchor: ${selectionStyleAnchor(selection) || selectionSectionAnchor(selection) || selection.elementPath}`,
    `Selected element bounds: ${JSON.stringify(selection.boundingBox)}`,
    `Selected element outerHTML: ${truncate(
      selection.outerHTML,
      MAX_SELECTION_HTML_CHARS,
    )}`,
    '',
    'Current full page HTML:',
    truncate(previewHtml, 50000),
    '',
    'Decide which inline editor tools to call, then call the smallest sufficient set now.',
  ].join('\n')

  return { system, user }
}

export function buildHtmlSectionEditPrompt(
  selection: InspectorSelection,
  instruction: string,
  previewHtml: string,
): { system: string; user: string } {
  const system = [
    'You are a frontend engineer editing a section of an HTML page.',
    'You will receive the current full HTML of the page and a user instruction.',
    'Return ONLY the complete replacement HTML page (full <!DOCTYPE html>...</html>).',
    'Preserve all content outside the targeted section unless the instruction explicitly asks to change it.',
    'Match the existing visual language (fonts, colors, spacing, component styles) so the edited section feels native to the rest of the page.',
    'Keep all existing styles, scripts, and structure intact except for the requested edit.',
    'Do not add comments or explanations — output only the HTML.',
  ].join('\n')

  const user = [
    `User instruction: ${truncate(instruction, MAX_INSTRUCTION_CHARS)}`,
    '',
    `Selected element tag: ${selection.tag}`,
    `Selected element path: ${selection.elementPath}`,
    `Selected element outerHTML: ${truncate(
      selection.outerHTML,
      MAX_SELECTION_HTML_CHARS,
    )}`,
    '',
    'Current full page HTML:',
    truncate(previewHtml, 50000),
    '',
    'Return the complete replacement HTML page now.',
  ].join('\n')

  return { system, user }
}

export const buildHtmlSiteEditPrompt = (
  instruction: string,
  siteContext: SiteEditContext,
  recentEdits?: readonly EditMemoryEntry[],
): { system: string; user: string } => ({
  system: [
    'You are editing a complete multipage HTML site.',
    'Use the execute_typescript sandbox ONCE. Every execution is independent — no state survives between calls, so one script must do EVERYTHING: read the source chunks, find the anchor, apply the patch, and return the outcome.',
    'In that one script: gather the full source by looping external_readSiteSource({ offset, length: 12000 }) until offset >= totalLength, locate the exact anchor substring you want to replace, then call external_sitePatch and return its result.',
    'When matching HTML that may span multiple lines, use [\\s\\S]*? instead of .* in your regex — the dot does not match newlines.',
    'sitePatch input shape: patches: [{ anchor, occurrenceIndex?, replacement, scope: { kind: "route"|"shared"|"routeLifecycle", route?|region? } }], routeOperation: { kind: "edit"|"addPage"|"renamePage"|"removePage", ... }. For copy or style edits on the current page, use kind: "edit" with targetRoutes set to that page.',
    'Match the existing design language: reuse the site fonts, colors, spacing, and shared component styles. Never introduce a new visual system that clashes with other pages.',
    'Preserve every unaffected page, shared component, style, behavior, and navigation target.',
    'For page lifecycle requests, update both page rendering and every affected navigation target.',
    'Understand prior edits as the user iterates: do not revert copy or style that earlier instructions already changed.',
    'Never invent source that you have not inspected — but you may inspect and patch within the same script.',
  ].join('\n'),
  user: [
    `User instruction: ${truncate(instruction, MAX_INSTRUCTION_CHARS)}`,
    `Active route: ${siteContext.activeRoute}`,
    `Viewport: ${siteContext.viewport.width}x${siteContext.viewport.height}`,
    '',
    'Current active-route viewport HTML:',
    truncate(siteContext.viewportHtml, MAX_TSX_SOURCE_CHARS),
    ...formatEditMemory(recentEdits),
    '',
    'Inspect the complete site, then apply one atomic rewrite.',
  ].join('\n'),
})

export function buildOpenUiToolOnlyEditPrompt(
  selection: InspectorSelection,
  instruction: string,
  source: string,
  siteContext?: SiteEditContext,
  recentEdits?: readonly EditMemoryEntry[],
): { system: string; user: string } {
  const system = [
    'You are editing an generated page with inline editor tools.',
    'Read the user instruction and first decide the smallest set of tool calls that satisfies it before acting.',
    'Use only the available tools when the requested edit can be represented as text, style, image, link, deletion, section move, or section rewrite operations.',
    'Match the existing visual language: reuse the page fonts, colors, spacing, and section styling already present. Never invent a design system that clashes with the rest of the page.',
    'For visual styling requests, call styleApply. For copy requests, call textRewrite.',
    'For a meaningfully different or fully redesigned section, call sectionRewrite with complete replacement HTML that matches the surrounding design language — but prefer the smaller tools when they are sufficient.',
    'For adding content next to the selection, consider the elementInsert tool with a registry component rather than hand-writing markup.',
    'Understand the user is asking about the live state of the page: if prior edits already changed the copy or style, treat the current source as authoritative and do not revert it.',
    'Do not write TSX source in the response.',
    'If no available tool can perform the edit, return no tool calls.',
  ].join('\n')

  const user = [
    `User instruction: ${truncate(instruction, MAX_INSTRUCTION_CHARS)}`,
    ...(siteContext
      ? [
          `Active route: ${siteContext.activeRoute}`,
          `Viewport: ${siteContext.viewport.width}x${siteContext.viewport.height}`,
          'Current viewport HTML:',
          truncate(siteContext.viewportHtml, MAX_SELECTION_HTML_CHARS),
          '',
        ]
      : []),
    '',
    `Selected element tag: ${selection.tag}`,
    `Selected element path: ${selection.elementPath}`,
    `Selected element text: ${truncate(selection.textContent, 1000)}`,
    `Selected page label: ${selection.pageLabel ?? siteContext?.activeRoute ?? ''}`,
    `Selected source anchor: ${selection.sectionAnchor || selectionStyleAnchor(selection) || selection.elementPath}`,
    `Selected bounds: ${JSON.stringify(selection.boundingBox)}`,
    `Selected element outerHTML: ${truncate(
      selection.outerHTML,
      MAX_SELECTION_HTML_CHARS,
    )}`,
    '',
    'Current generated page source:',
    truncate(source, MAX_TSX_SOURCE_CHARS),
    ...formatEditMemory(recentEdits),
    '',
    'Decide which inline editor tools to call, then call the smallest sufficient set now.',
  ].join('\n')

  return { system, user }
}

/**
 * Corrective retry prompt used when a generated (open-UI) edit tool loop
 * returns no tool calls. It re-invokes the tool loop with a narrowed, concrete
 * directive so the model makes at least one achievable, valid tool call
 * instead of bailing out. Freeform section rewrite into generated modules is
 * deliberately not offered here — the persistence layer only accepts bounded
 * replacement through the inline tools for generated sessions.
 */
export function buildOpenUiRetryPrompt(
  selection: InspectorSelection,
  instruction: string,
  source: string,
  siteContext?: SiteEditContext,
  lastToolError?: string,
): { system: string; user: string } {
  const system = [
    'A previous editing pass returned no tool calls for the user request.',
    'Re-read the selected element and the full instruction, then call exactly ONE concrete inline editor tool that makes a real, bounded change.',
    'Pick the smallest tool that satisfies the request: textRewrite for copy, styleApply for visual styling, imageReplace/imageRemove for visuals, linkEdit for links, elementDelete for explicitly-requested removal, or elementInsert with a registry component (image, logo, heading, paragraph, cta-button, badge, divider, spacer, icon-link) to add content.',
    'Match the existing visual language — reuse the page fonts, colors, spacing, and section styles.',
    'Do not return an empty tool call list again; call at least one tool now.',
    'Do not write TSX source in the response.',
  ].join('\n')

  const user = [
    `User instruction: ${truncate(instruction, MAX_INSTRUCTION_CHARS)}`,
    ...(siteContext
      ? [
          `Active route: ${siteContext.activeRoute}`,
          `Viewport: ${siteContext.viewport.width}x${siteContext.viewport.height}`,
        ]
      : []),
    lastToolError?.trim()
      ? [
          'Why the previous pass failed:',
          truncate(lastToolError, 1000),
          '',
        ].join('\n')
      : undefined,
    '',
    `Selected element tag: ${selection.tag}`,
    `Selected element path: ${selection.elementPath}`,
    `Selected element text: ${truncate(selection.textContent, 1000)}`,
    `Selected source anchor: ${selection.sectionAnchor || selectionStyleAnchor(selection) || selection.elementPath}`,
    `Selected element outerHTML: ${truncate(
      selection.outerHTML,
      MAX_SELECTION_HTML_CHARS,
    )}`,
    '',
    'Current generated page source:',
    truncate(source, MAX_TSX_SOURCE_CHARS),
    '',
    'Call exactly one concrete inline editor tool now.',
  ]
    .filter((line): line is string => line !== undefined)
    .join('\n')

  return { system, user }
}

function formatEditMemory(recentEdits?: readonly EditMemoryEntry[]): string[] {
  const entries = (recentEdits ?? []).filter(
    (entry) => entry.instruction && entry.instruction.trim().length > 0,
  )
  if (entries.length === 0) return []
  return [
    '',
    'Recent prior editing instructions on this page (for continuity, newest last):',
    entries
      .slice()
      .reverse()
      .map(
        (entry, index) => `  ${index + 1}. ${truncate(entry.instruction, 300)}`,
      )
      .join('\n'),
  ]
}

function selectionClassAnchor(selection: InspectorSelection): string {
  const match = selection.outerHTML?.match(/\sclass=(["'])(.*?)\1/i)
  return match?.[2]?.trim() ?? ''
}

function selectionIdAnchor(selection: InspectorSelection): string {
  const match = selection.outerHTML?.match(/\sid=(["'])(.*?)\1/i)
  const id = match?.[2]?.trim()
  return id ? `#${id}` : ''
}

const STYLE_SOURCE_ATTRIBUTE_ANCHORS = [
  'data-sf-export-page', // DOM-based, not module-specific
  'data-element-var', // Legacy module support, deprecated
  'data-element-component', // Legacy module support, deprecated
] as const

function escapeAttributeSelectorValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function selectionAttributeAnchor(selection: InspectorSelection): string {
  for (const attributeName of STYLE_SOURCE_ATTRIBUTE_ANCHORS) {
    const pattern = new RegExp(`\\s${attributeName}=(["'])(.*?)\\1`, 'i')
    const match = selection.outerHTML?.match(pattern)
    const value = match?.[2]?.trim()
    if (value) {
      return `[${attributeName}="${escapeAttributeSelectorValue(value)}"]`
    }
  }
  return ''
}

function selectionElementVar(selection: InspectorSelection): string {
  if (selection.elementVar) return selection.elementVar
  const match = selection.outerHTML?.match(/\sdata-element-var=(["'])(.*?)\1/i)
  return match?.[2]?.trim() ?? ''
}

function selectionStyleAnchor(selection: InspectorSelection): string {
  return (
    selectionClassAnchor(selection) ||
    selectionIdAnchor(selection) ||
    selectionAttributeAnchor(selection)
  )
}

function selectionHasAnchor(
  selection: InspectorSelection,
  anchor: string | undefined,
): boolean {
  const normalizedAnchor = anchor?.trim()
  if (!normalizedAnchor) return false
  const selectedTag = selection.tag.trim().toLowerCase()
  if (normalizedAnchor.toLowerCase() === selectedTag) return false

  const attributeAnchor = normalizedAnchor.match(
    /^\[(data-element-var|data-element-component|data-sf-export-page)=(["'])(.*?)\2\]$/,
  )
  if (attributeAnchor) {
    const [, attributeName, , rawExpected] = attributeAnchor
    const expected = rawExpected.replace(/\\(["'\\])/g, '$1')
    const pattern = new RegExp(`\\s${attributeName}=(["'])(.*?)\\1`, 'i')
    const actual = selection.outerHTML?.match(pattern)?.[2]?.trim()
    return actual === expected
  }

  if (normalizedAnchor.startsWith('#')) {
    return selectionIdAnchor(selection) === normalizedAnchor
  }

  const classTokens = new Set(
    selectionClassAnchor(selection).split(/\s+/).filter(Boolean),
  )
  const anchorTokens = normalizedAnchor.split(/\s+/).filter(Boolean)
  return (
    anchorTokens.length > 0 &&
    anchorTokens.every((token) => classTokens.has(token))
  )
}

function selectionElementVarAnchor(selection: InspectorSelection): string {
  const elementVar = selectionElementVar(selection)
  return elementVar
    ? `[data-element-var="${escapeAttributeSelectorValue(elementVar)}"]`
    : ''
}

function selectionSectionAnchor(selection: InspectorSelection): string {
  return selection.sectionAnchor ?? selectionElementVarAnchor(selection)
}

function selectionPageAnchor(selection: InspectorSelection): string {
  if (selection.pageLabel) {
    return `[data-sf-export-page="${escapeAttributeSelectorValue(
      selection.pageLabel,
    )}"]`
  }
  return selectionAttributeAnchor(selection)
}

function selectionScopedAnchor(
  selection: InspectorSelection,
  targetScope: 'section' | 'page',
): string {
  return targetScope === 'section'
    ? selectionSectionAnchor(selection)
    : selectionPageAnchor(selection) || selectionSectionAnchor(selection)
}

function selectionImageSrcAnchor(selection: InspectorSelection): string {
  const match = selection.outerHTML?.match(/\ssrc=(["'])(.*?)\1/i)
  return match?.[2]?.trim() ?? ''
}

function selectionImageAltAnchor(selection: InspectorSelection): string {
  const imageMatch = selection.outerHTML?.match(/<img\b[^>]*>/i)
  const altMatch = imageMatch?.[0].match(/\salt=(["'])(.*?)\1/i)
  return altMatch?.[2]?.trim() ?? ''
}

function selectionLinkHref(selection: InspectorSelection): string {
  const anchorMatch = selection.outerHTML?.match(/<a\b[^>]*>/i)
  const hrefMatch = anchorMatch?.[0].match(/\shref=(["'])(.*?)\1/i)
  return hrefMatch?.[2]?.trim() ?? ''
}

export {
  selectionStyleAnchor,
  selectionSectionAnchor,
  selectionImageAltAnchor,
  selectionImageSrcAnchor,
  selectionLinkHref,
  selectionElementVar,
  selectionHasAnchor,
  selectionScopedAnchor,
}
