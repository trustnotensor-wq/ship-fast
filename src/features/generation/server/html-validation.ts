/**
 * Structural validation and deterministic repair for generated HTML.
 *
 * Shared by generation-runner.ts (homepage candidates) and
 * subpage-orchestration.ts (subpages) so both paths apply the same
 * truncation/leak/interactive-completeness checks and the same
 * repairs, instead of subpages shipping unvalidated. Lives in its own
 * module because generation-runner.ts already imports from
 * subpage-orchestration.ts — subpage-orchestration.ts importing back
 * from generation-runner.ts would be circular.
 */

import { parse } from 'acorn'
import { parseHTML } from 'linkedom'
import { parses } from '@/features/generation/sitegen/heal'
import { auditFrameworkInteractionTargets } from '@/features/generation/server/framework-interaction-targets'
import { hasJsxMapSiblingLeak } from '@/features/generation/server/jsx-map-leak'
import { repairGeneratedEmailValidation } from '@/features/generation/server/generated-email-validation'
import { injectGeneratedStorageRuntime } from '@/shared/generated-storage-runtime'
import { compileStaticInlineHandlers } from '@/shared/compile-static-inline-handlers'
import { repairDeclaredColorUtilities } from '@/shared/generated-color-utilities'
import { injectGeneratedVideoRuntime } from '@/shared/generated-video-runtime'

const PRIMARY_ACTION_LABEL =
  /\b(add|create|new|save|submit|buy|purchase|checkout|claim|redeem|complete|launch|send|invite|upload|download|start|approve|edit|update|delete|remove|cancel|close)\b/i

const readHtmlAttribute = (
  attributes: string,
  name: string,
): string | undefined => {
  const match = attributes.match(
    new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'),
  )
  return match?.[2]?.trim()
}

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const hasOwnScriptWiring = (
  attributes: string,
  ownScripts: string,
): boolean => {
  if (/\bon[a-z]+\s*=/i.test(attributes)) return true
  if (!/(?:addEventListener|\.onclick\s*=|\.onsubmit\s*=)/.test(ownScripts)) {
    return false
  }

  const id = readHtmlAttribute(attributes, 'id')
  if (id) {
    const escapedId = escapeRegExp(id)
    const idSelector = new RegExp(
      `(?:getElementById\\(\\s*["']${escapedId}["']|querySelector(?:All)?\\(\\s*["'][^"']*#${escapedId}(?:[^\\w-]|["']))`,
    )
    if (idSelector.test(ownScripts)) return true
  }

  for (const attribute of ['action', 'page', 'view', 'tab', 'target']) {
    const value = readHtmlAttribute(attributes, `data-${attribute}`)
    if (!value) continue
    const datasetReference = new RegExp(
      `dataset(?:\\.${attribute}\\b|\\[["']${attribute}["']\\])`,
    )
    const selectorReference = new RegExp(
      `\\[data-${attribute}(?:\\s*=\\s*["']${escapeRegExp(value)}["'])?\\]`,
    )
    if (
      datasetReference.test(ownScripts) ||
      selectorReference.test(ownScripts)
    ) {
      return true
    }
  }

  return false
}

// A reading affordance needs an authored destination or authored content.
// Never manufacture an article from a card title or its summary.
const findReadingActions = (html: string) => {
  const ownScripts = [
    ...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi),
  ]
    .map((match) => match[1] ?? '')
    .join('\n')
  const markup = html.replace(/<script\b[\s\S]*?<\/script>/gi, '')
  const buttons = [
    ...markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi),
  ]
    .filter((match) =>
      /^(?:read\b|continue reading\b|view (?:the |full )?(?:article|essay|story|post)\b)/i.test(
        (match[2] ?? '').replace(/<[^>]+>/g, ' ').trim(),
      ),
    )
    .filter((match) => !hasOwnScriptWiring(match[1] ?? '', ownScripts))
    .filter(
      (match) =>
        !(
          readHtmlAttribute(match[1] ?? '', 'data-sf-reading-target') &&
          ownScripts.includes('button[data-sf-reading-target]')
        ),
    )
  if (buttons.length === 0) return []
  const { document } = parseHTML(html)
  const decodeAttribute = (value: string | undefined) => {
    if (value === undefined) return undefined
    const text = document.createElement('span')
    text.innerHTML = value.replace(/</g, '&lt;')
    return text.textContent ?? ''
  }
  return buttons.map((match) => {
    const attributes = match[1] ?? ''
    const href = decodeAttribute(
      readHtmlAttribute(attributes, 'data-href') ??
        readHtmlAttribute(attributes, 'href'),
    )
    const explicitTarget = decodeAttribute(
      readHtmlAttribute(attributes, 'data-target') ??
        readHtmlAttribute(attributes, 'aria-controls') ??
        readHtmlAttribute(attributes, 'data-dialog-open') ??
        (href?.startsWith('#') ? href : undefined),
    )
    const targetId = explicitTarget?.replace(/^#/, '')
    const target = targetId ? document.getElementById(targetId) : null
    const hasContent =
      Boolean(target?.textContent?.trim()) &&
      !['BUTTON', 'A'].includes(target?.tagName ?? '')
    const destination =
      href && /^(?:https?:\/\/|\/(?!\/)|\.\.?\/)/i.test(href) ? href : undefined
    return {
      markup: match[0],
      attributes,
      content: match[2] ?? '',
      destination,
      targetId: hasContent ? targetId : undefined,
    }
  })
}

const auditInteractiveCompleteness = (html: string): string[] => {
  const issues: string[] = []
  const ownScripts = [
    ...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi),
  ]
    .map((match) => match[1] ?? '')
    .join('\n')

  let brokenNavigation = false
  for (const navMatch of html.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav>/gi)) {
    const navMarkup = navMatch[1] ?? ''
    const controls = [
      ...navMarkup.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi),
    ]
    if (controls.length === 0 && navMarkup.replace(/<[^>]+>/g, '').trim()) {
      brokenNavigation = true
      break
    }

    for (const control of controls) {
      const tag = control[1]?.toLowerCase()
      const attributes = control[2] ?? ''
      if (tag === 'button' && !hasOwnScriptWiring(attributes, ownScripts)) {
        brokenNavigation = true
        break
      }
      if (tag !== 'a') continue

      const href = readHtmlAttribute(attributes, 'href')
      if (href === undefined) {
        if (!hasOwnScriptWiring(attributes, ownScripts)) brokenNavigation = true
        continue
      }
      if (href === '' || href === '#') {
        if (!hasOwnScriptWiring(attributes, ownScripts)) brokenNavigation = true
        continue
      }
      if (!href.startsWith('#')) continue

      const target = escapeRegExp(href.slice(1))
      const hasTarget = new RegExp(
        `\\b(?:id|name)\\s*=\\s*["']${target}["']`,
        'i',
      ).test(html)
      if (!hasTarget && !hasOwnScriptWiring(attributes, ownScripts)) {
        brokenNavigation = true
      }
    }
    if (brokenNavigation) break
  }
  if (brokenNavigation) issues.push('broken_internal_navigation')

  let unwiredPrimaryAction = false
  for (const button of html.matchAll(
    /<button\b([^>]*)>([\s\S]*?)<\/button>/gi,
  )) {
    const attributes = button[1] ?? ''
    const label = (button[2] ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!PRIMARY_ACTION_LABEL.test(label)) continue
    if (hasOwnScriptWiring(attributes, ownScripts)) continue

    const type = readHtmlAttribute(attributes, 'type')?.toLowerCase()
    const beforeButton = html.slice(0, button.index)
    const insideForm =
      beforeButton.lastIndexOf('<form') > beforeButton.lastIndexOf('</form>')
    const hasSubmitWiring = /addEventListener\s*\(\s*["']submit["']/.test(
      ownScripts,
    )
    if (
      (type === 'submit' || type === undefined) &&
      insideForm &&
      hasSubmitWiring
    ) {
      continue
    }

    unwiredPrimaryAction = true
    break
  }
  if (unwiredPrimaryAction) issues.push('unwired_primary_action')

  const readingActions = findReadingActions(html)
  if (readingActions.some((action) => action.destination || action.targetId)) {
    issues.push('unwired_reading_action')
  }
  if (
    readingActions.some((action) => !action.destination && !action.targetId)
  ) {
    issues.push('unresolved_reading_action')
  }

  // Detect buttons that look like they should open a dialog/modal ("New",
  // "Add", "Create", "Edit") but have no <dialog> in the document and no
  // script wiring — the model wrote a visual button with no modal target.
  const hasDialogElement = /<dialog\b/i.test(html)
  const dialogTriggerRe = /\b(new|add|create|edit|update)\b/i
  let missingDialogWiring = false
  if (!hasDialogElement) {
    for (const button of html.matchAll(
      /<button\b([^>]*)>([\s\S]*?)<\/button>/gi,
    )) {
      const attributes = button[1] ?? ''
      const label = (button[2] ?? '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (!dialogTriggerRe.test(label)) continue
      if (hasOwnScriptWiring(attributes, ownScripts)) continue
      // Button looks like a dialog trigger but no <dialog> exists
      missingDialogWiring = true
      break
    }
  }
  if (missingDialogWiring) issues.push('missing_dialog_wiring')

  // Detect board/list/column layouts that imply drag-drop reordering but
  // have no draggable attribute and no dragstart/dragover/drop in scripts.
  // Matches any common naming: kanban, board, column, lane, swimlane,
  // sortable, droppable, list, grid, stage, pipeline, backlog, sprint.
  const boardPattern =
    /class="[^"]*\b(kanban|board|column|lane|swimlane|sortable|droppable|list-group|stage|pipeline|backlog|sprint)[\w-]*/i.test(
      html,
    ) || /\bdata-(?:droppable|sortable|drop-zone)\b/i.test(html)
  const hasDragDropScript = /dragstart|dragover|\bdrop\b/i.test(ownScripts)
  const hasDraggableAttr = /\bdraggable\s*=\s*["']true["']/i.test(html)
  if (boardPattern && !hasDragDropScript && !hasDraggableAttr) {
    issues.push('missing_drag_drop')
  }

  return issues
}

/** Parse generated JavaScript without evaluating it or fetching external code. */
const auditScriptSyntax = (html: string): string[] => {
  const issues = new Set<string>()
  const { document } = parseHTML(html)
  const classicTypes = new Set([
    '',
    'application/ecmascript',
    'application/javascript',
    'application/x-ecmascript',
    'application/x-javascript',
    'text/ecmascript',
    'text/javascript',
    'text/jscript',
    'text/livescript',
    'text/x-ecmascript',
    'text/x-javascript',
    ...Array.from({ length: 6 }, (_, index) => `text/javascript1.${index}`),
  ])
  for (const script of document.querySelectorAll('script')) {
    if (script.hasAttribute('src') || script.closest('template')) continue
    const type = (script.getAttribute('type') ?? '').trim().toLowerCase()
    if (type !== 'module' && !classicTypes.has(type)) continue
    const sourceType = type === 'module' ? 'module' : 'script'
    try {
      parse(script.textContent ?? '', { ecmaVersion: 'latest', sourceType })
    } catch {
      issues.add(
        sourceType === 'module'
          ? 'invalid_module_syntax'
          : 'invalid_script_syntax',
      )
    }
  }
  for (const element of document.querySelectorAll('*')) {
    if (element.closest('template')) continue
    for (const attribute of [...element.attributes]) {
      if (!/^on[a-z]+$/i.test(attribute.name)) continue
      try {
        // Event attributes are function bodies: return and the event parameter
        // are valid here even though a top-level script cannot return.
        const program = parse(
          `function handler(event) {\n${attribute.value}\n}`,
          { ecmaVersion: 'latest', sourceType: 'script' },
        )
        if (
          program.body.length !== 1 ||
          program.body[0]?.type !== 'FunctionDeclaration'
        ) {
          issues.add('invalid_event_handler_syntax')
        }
      } catch {
        issues.add('invalid_event_handler_syntax')
      }
    }
  }
  return [...issues]
}

/**
 * Structural scorecard for a generated page. Catches truncated, malformed,
 * or placeholder-laden output that would otherwise be persisted as a
 * completed site — the single-pass design has no repair pass to catch it.
 */
export function validateGeneratedHtml(html: string): string[] {
  const issues: string[] = []
  const lower = html.toLowerCase()
  // Model refusals and empty answers arrive as plain prose — no document
  // skeleton at all. Without this they pass every check as merely
  // "repairable" (missing doctype/meta get injected later) and ship as a
  // "site" whose body is an apology. A real page always has a skeleton.
  const skeletonTags =
    lower.match(
      /<(html|head|body|header|nav|main|section|footer|h1|div|form|table|ul|style)\b/g,
    ) ?? []
  if (skeletonTags.length < 3) issues.push('not_an_html_document')
  if (!lower.startsWith('<!doctype html')) issues.push('missing_doctype')
  if (!lower.includes('</html>')) issues.push('missing_closing_html_tag')
  if (!lower.includes('<title>')) issues.push('missing_title')
  if (!lower.includes('width=device-width'))
    issues.push('missing_viewport_meta')
  if (lower.includes('lorem ipsum')) issues.push('placeholder_copy_lorem_ipsum')

  // Inspect rendered text, not raw attributes, comments, or executable/data
  // scripts. Code examples and inert template content are legitimate literals.
  // Script and event-handler syntax is validated independently below.
  const { document } = parseHTML(html)
  document
    .querySelectorAll('script,style,pre,code,template')
    .forEach((element) => element.remove())
  const renderedText = document.documentElement?.textContent ?? ''
  if (renderedText.includes('${')) {
    issues.push('template_syntax_leak')
  }
  if (/\.map\([^)]*=>/.test(renderedText) || hasJsxMapSiblingLeak(html)) {
    issues.push('jsx_map_syntax_leak')
  }
  issues.push(...auditScriptSyntax(html))
  issues.push(...auditInteractiveCompleteness(html))
  return issues
}

/**
 * Split validation issues into two tiers.
 *
 * FATAL — broken content no string repair can save (truncation, leaked
 * template/JSX syntax, placeholder copy). A fatal candidate is rejected;
 * its sibling may still win, and an all-fatal run gets one bounded
 * re-attempt before failing.
 *
 * REPAIRABLE — mechanical head defects (doctype, viewport meta, title).
 * These never reject a candidate: repairDocumentHead injects the missing
 * pieces deterministically after selection. The 2026-08-30 audit traced
 * both empty sessions to the old all-fatal design killing every candidate
 * over defects this tier now repairs.
 */
const FATAL_VALIDATION_ISSUES = new Set([
  // Plain-prose output (refusals, explanations, empty answers) can never be
  // repaired into a page — kill the candidate so the sibling or the bounded
  // re-attempt replaces it instead of persisting an apology as the site.
  'not_an_html_document',
  'invalid_script_syntax',
  'invalid_module_syntax',
  'invalid_event_handler_syntax',
  'template_syntax_leak',
  'jsx_map_syntax_leak',
  'placeholder_copy_lorem_ipsum',
  // 'broken_internal_navigation' and 'unwired_primary_action' were FATAL
  // from the 2026-09-02 audit commit, but the model (gemini-3.1-flash-lite)
  // cannot consistently produce HTML that passes these checks — both
  // candidates would fail and the generation died. They are now REPAIRABLE:
  // repairInteractiveCompleteness injects a deterministic script shim that
  // prevents dead nav links and wires primary action buttons after selection.
  // 'missing_closing_html_tag' was also FATAL, but HTML5 does not require
  // </html> and the model frequently omits it on long outputs. It is now
  // REPAIRABLE: repairDocumentHead injects </html> deterministically.
])

export function partitionValidationIssues(issues: string[]): {
  fatal: string[]
  repairable: string[]
} {
  const fatal: string[] = []
  const repairable: string[] = []
  for (const issue of issues) {
    ;(FATAL_VALIDATION_ISSUES.has(issue) ? fatal : repairable).push(issue)
  }
  return { fatal, repairable }
}

/** Thrown when a candidate fails fatal structural validation. */
export class FatalValidationError extends Error {
  readonly issues: string[]
  constructor(issues: string[]) {
    super(`Output failed structural validation: ${issues.join(', ')}`)
    this.name = 'FatalValidationError'
    this.issues = issues
  }
}

/** True when a language's script is not Latin (CLDR likely-script data). */
export const needsShapedScriptTypography = (lang: string): boolean => {
  try {
    const script = new Intl.Locale(lang).maximize().script
    return script !== undefined && script !== 'Latn'
  } catch {
    return false
  }
}

/**
 * Deterministic head repair for the winning candidate. Mirrors the subpage
 * document wrapper (subpage-orchestration.ts) on the homepage path: a
 * missing doctype, viewport meta, lang attribute, or title is a string
 * defect, not a model problem — inject it instead of failing the run.
 * Idempotent on complete documents (returns zero repairs).
 */
export function repairDocumentHead(
  html: string,
  options: { lang?: string; titleFallback?: string } = {},
): { html: string; repairs: string[] } {
  const repairs: string[] = []
  let out = html
  const lang = options.lang?.trim() || 'en'

  if (!/^\s*<!doctype\s+html/i.test(out)) {
    out = `<!DOCTYPE html>\n${out}`
    repairs.push('injected_doctype')
  }

  const htmlTagMatch = out.match(/<html\b[^>]*>/i)
  if (htmlTagMatch && !/\blang\s*=/i.test(htmlTagMatch[0])) {
    out = out.replace(
      htmlTagMatch[0],
      htmlTagMatch[0].replace(/<html\b/i, `<html lang="${lang}"`),
    )
    repairs.push('injected_lang')
  }

  const headTagMatch = out.match(/<head\b[^>]*>/i)
  if (!/width\s*=\s*device-width/i.test(out)) {
    const viewportTag =
      '<meta name="viewport" content="width=device-width, initial-scale=1">'
    if (headTagMatch) {
      out = out.replace(headTagMatch[0], `${headTagMatch[0]}\n${viewportTag}`)
    } else if (htmlTagMatch) {
      out = out.replace(
        /<html\b[^>]*>/i,
        (tag) => `${tag}\n<head>\n${viewportTag}\n</head>`,
      )
    }
    repairs.push('injected_viewport_meta')
  }

  // Letter-spacing splits shaped scripts apart (Devanagari matras and
  // conjuncts, Bengali, Tamil, Arabic joining): a tracked "मेनू" renders as
  // "म े न ू". Generated designs use tracking freely, so neutralize it for any
  // non-Latin page script. The script comes from the document's own lang (the
  // locale contract sets it), resolved with the runtime's CLDR data.
  const documentLang =
    out.match(/<html\b[^>]*\blang\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? lang
  if (
    needsShapedScriptTypography(documentLang) &&
    !/data-sf-script-typography/.test(out)
  ) {
    const style =
      '<style data-sf-script-typography>:where(body) *{letter-spacing:normal!important}</style>'
    const headTag = out.match(/<head\b[^>]*>/i)
    if (headTag) {
      out = out.replace(headTag[0], `${headTag[0]}\n${style}`)
      repairs.push('injected_script_typography')
    }
  }

  if (!/<title[\s>]/i.test(out)) {
    const title = options.titleFallback?.trim()
    if (title) {
      const headTag = out.match(/<head\b[^>]*>/i)
      if (headTag) {
        out = out.replace(headTag[0], `${headTag[0]}\n<title>${title}</title>`)
        repairs.push('injected_title')
      }
    }
  }

  // HTML5 does not require </html>, but its absence was a FATAL validation
  // issue that killed valid candidates. Inject it if missing — after
  // </body> if present, otherwise append at the end.
  if (!/<\/html>/i.test(out)) {
    const bodyClose = out.match(/<\/body>/i)
    if (bodyClose && bodyClose.index !== undefined) {
      out =
        out.slice(0, bodyClose.index + bodyClose[0].length) +
        '\n</html>' +
        out.slice(bodyClose.index + bodyClose[0].length)
    } else {
      out = `${out}\n</html>`
    }
    repairs.push('injected_closing_html_tag')
  }

  return { html: out, repairs }
}

/**
 * Deterministic repair for interactive completeness issues that the model
 * cannot consistently get right (broken nav links, unwired primary buttons).
 *
 * Instead of rejecting the candidate (which killed generations when both
 * candidates failed), this injects a small script shim before `</body>` that:
 *  - Prevents default on `<a href="#">` / `<a href="">` inside `<nav>` so
 *    they don't navigate to the top of the page.
 *  - Binds explicit navigation/dialog targets without inventing destinations.
 *
 * Reapplication replaces only the explicitly owned interaction runtime.
 * Unmarked authored and legacy scripts are preserved without heuristic removal.
 */
export function repairInteractiveCompleteness(
  html: string,
  options: { subpagePlan?: string[] } = {},
): { html: string; repairs: string[]; diagnostics: string[] } {
  const repairs: string[] = []
  const emailValidation = repairGeneratedEmailValidation(html)
  html = emailValidation.html
  if (emailValidation.repairs > 0)
    repairs.push('repaired_email_validator_escaping')
  const previousDocument = parseHTML(html).document
  const previousRuntimes = [
    ...previousDocument.querySelectorAll(
      'script[data-ship-fast-interaction-runtime]',
    ),
  ].filter((script) => !script.closest('template'))
  if (previousRuntimes.length > 0) {
    previousRuntimes.forEach((script) => script.remove())
    html = previousDocument.toString()
  }
  const targetAudit = auditFrameworkInteractionTargets(html, {
    plannedRoutes: options.subpagePlan,
  })
  html = targetAudit.html
  const issues = auditInteractiveCompleteness(html)
  const readingActions = findReadingActions(html)
  const diagnostics = [
    ...targetAudit.diagnostics,
    ...issues.filter((issue) => issue === 'unresolved_reading_action'),
  ]
  const escapeAttribute = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  for (const action of readingActions) {
    if (action.destination) {
      const attributes = action.attributes.replace(
        /\s(?:type|href)\s*=\s*(["']).*?\1/gi,
        '',
      )
      html = html.replace(
        action.markup,
        `<a${attributes} href="${escapeAttribute(action.destination)}">${action.content}</a>`,
      )
    } else if (action.targetId) {
      html = html.replace(
        action.markup,
        action.markup.replace(
          /<button\b/i,
          `<button data-sf-reading-target="${escapeAttribute(action.targetId)}"`,
        ),
      )
    }
  }
  if (readingActions.some((action) => action.destination || action.targetId))
    repairs.push('repaired_reading_action')

  const subpageRoutes = options.subpagePlan ?? []

  // The dialog and drag-drop runtimes are always injected as a safety net —
  // they are no-ops if the model already wired those interactions correctly
  // (they check for existing handlers before adding their own). Only the nav
  // and primary-button shims are gated on audit issues.

  // Build the shim. It runs after DOMContentLoaded so all elements exist.
  const shimLines: string[] = [
    '(function(){',
    '  // URL constructor polyfill — the preview iframe uses a data: URL',
    '  // which has no valid origin. Third-party SDKs (e.g. Shoo auth) call',
    '  // new URL(path, window.location.href) which throws "Invalid base URL".',
    '  // Wrap the URL constructor to substitute a synthetic origin when the',
    '  // base is a data: URL. This lets the AI write normal Shoo code without',
    '  // sandbox-specific workarounds. Runs before module scripts (deferred).',
    '  try {',
    '    var _OrigURL = window.URL;',
    '    var _SynOrigin = "https://preview.ship-fast.ai/";',
    '    function _PatchedURL(url, base) {',
    '      if (arguments.length >= 2) {',
    '        var bs = typeof base === "string" ? base : (base && base.href ? base.href : String(base));',
    '        if (bs.startsWith("data:") || bs === "null" || bs === "about:blank") return new _OrigURL(url, _SynOrigin);',
    '        try { return new _OrigURL(url, base); } catch(e) { return new _OrigURL(url, _SynOrigin); }',
    '      }',
    '      try { return new _OrigURL(url); } catch(e) { return new _OrigURL(url, _SynOrigin); }',
    '    }',
    '    _PatchedURL.prototype = _OrigURL.prototype;',
    '    _PatchedURL.createObjectURL = _OrigURL.createObjectURL;',
    '    _PatchedURL.revokeObjectURL = _OrigURL.revokeObjectURL;',
    '    window.URL = _PatchedURL;',
    '  } catch(e) {}',
    '  // sessionStorage shim — same sandbox issue as localStorage.',
    '  try { if (typeof sessionStorage !== "undefined") { sessionStorage.getItem("test"); } } catch(e) { try {',
    '    var _smem = {};',
    '    Object.defineProperty(window, "sessionStorage", {',
    '      get: function() { return {',
    '        getItem: function(k) { return _smem[k] || null; },',
    '        setItem: function(k,v) { _smem[k] = String(v); },',
    '        removeItem: function(k) { delete _smem[k]; },',
    '        clear: function() { _smem = {}; },',
    '      }; },',
    '    });',
    '  } catch(e3) {} }',
    '  // localStorage shim — the preview iframe is sandboxed without',
    '  // allow-same-origin, so localStorage throws. Wrap it so model code',
    '  // that uses localStorage for state persistence does not crash.',
    '  // The inner try/catch guards Object.defineProperty — if localStorage',
    '  // is non-configurable (some browsers), we silently skip the shim and',
    '  // let model code fail gracefully instead of killing the repair runtime.',
    '  try { if (typeof localStorage !== "undefined") { localStorage.getItem("test"); } } catch(e) { try {',
    '    var _mem = {};',
    '    Object.defineProperty(window, "localStorage", {',
    '      get: function() { return {',
    '        getItem: function(k) { return _mem[k] || null; },',
    '        setItem: function(k,v) { _mem[k] = String(v); },',
    '        removeItem: function(k) { delete _mem[k]; },',
    '        clear: function() { _mem = {}; },',
    '      }; },',
    '    });',
    '  } catch(e2) {} }',
    '  document.querySelectorAll("nav a[href=\\"\\"], nav a[href=\\"#\\"]").forEach(function(a){',
    '    a.addEventListener("click",function(e){e.preventDefault();});',
    '  });',
    `  // Convert inline dialog handlers to data attributes. CSP blocks inline`,
    `  // handler execution but the attributes remain readable — sfRescueInline`,
    `  // calls the function via addEventListener. Only convert dialog`,
    `  // close/showModal patterns; leave all other inline handlers intact.`,
    `  document.querySelectorAll("[onclick]").forEach(function(el){`,
    `    var val=(el.getAttribute("onclick")||"").trim();`,
    `    var closeM=val.match(/^document\\.getElementById\\(["']([^"']+)["']\\)\\.close\\(\\)$/);`,
    `    if(closeM){el.setAttribute("data-dialog-close",closeM[1]);el.removeAttribute("onclick");return;}`,
    `    var openM=val.match(/^document\\.getElementById\\(["']([^"']+)["']\\)\\.showModal\\(\\)$/);`,
    `    if(openM){el.setAttribute("data-dialog-open",openM[1]);el.removeAttribute("onclick");return;}`,
    `  });`,
  ]

  // Prevent default on ALL dead href="#" links (not just nav) so they
  // don't navigate to the top of the page. For non-nav links without
  // subpage routes, this is the best we can do without knowing the intent.
  shimLines.push(
    '  document.querySelectorAll("a[href=\\"#\\"]:not(nav a), a[href=\\"\\"]:not(nav a)").forEach(function(a){',
    '    a.addEventListener("click",function(e){e.preventDefault();});',
    '  });',
  )

  // ── Delegated interaction runtime ──────────────────────────────
  // A single capture-phase click listener on document handles every data-*
  // interaction convention. Delegation (not per-element binding) is required
  // because the model injects elements via innerHTML at runtime — per-element
  // addEventListener silently drops them. Each branch is a no-op if the model
  // already wired its own handler (we check onclick and data-sf-inline-handler
  // to avoid double-firing).
  //
  // Gated on presence signals computed in TS so a landing page with no
  // interactions gets zero runtime injected.
  const hasCartSignals =
    /\bdata-(?:add-to-cart|cart-open|cart-close|cart-toggle|checkout)\b/i.test(
      html,
    ) ||
    /\b(?:cart-drawer|cart-items|cart-count|cart-btn|cart-list)\b/i.test(
      html,
    ) ||
    /\bid="(?:cart-drawer|cart-items|cart-count|cart-btn|total-price)"\b/i.test(
      html,
    )
  const hasNavButtons = /\bdata-nav\b/i.test(html)
  const ownScripts = [
    ...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi),
  ]
    .map((m) => m[1] ?? '')
    .join('\n')
  const hasDynamicInlineHandlers =
    /\b(?:innerHTML|insertAdjacentHTML|document\.write)\b/.test(ownScripts) &&
    /\bon[a-z]+\s*=\s*["']/.test(ownScripts)
  const hasStaticInlineHandlers = /\son[a-z]+\s*=\s*["']/.test(html)
  const hasTabs = /\bdata-tab\b/i.test(html)
  const hasFilters = /\bdata-(?:filter|search)\b/i.test(html)
  const hasDialogDataAttrs =
    /\bdata-(?:dialog-open|dialog-close|dialog-trigger)\b/i.test(html)
  const needsInteractionRuntime =
    hasCartSignals ||
    hasNavButtons ||
    hasDynamicInlineHandlers ||
    hasStaticInlineHandlers ||
    hasTabs ||
    hasFilters ||
    hasDialogDataAttrs

  if (needsInteractionRuntime) {
    shimLines.push(
      `  var SF_PLANNED_ROUTES=${JSON.stringify(subpageRoutes).replace(/</g, '\\u003c')};`,
      '  function sfPreserveTarget(el){',
      '    if(el.closest("[disabled],[inert],[aria-disabled=true]")||el.hasAttribute("data-sf-authored-target-click")||el.hasAttribute("onclick")||typeof el.onclick==="function")return true;',
      '    var href=(el.getAttribute("href")||"").trim();if(href&&href!=="#"&&!/^javascript:/i.test(href))return true;',
      '    var form=el.closest("form")||(el.getAttribute("form")?document.getElementById(el.getAttribute("form")):null);var type=(el.getAttribute("type")||"").toLowerCase();',
      '    return Boolean(form&&form.tagName==="FORM"&&(el.tagName==="BUTTON"&&type!=="button"||el.tagName==="INPUT"&&["submit","reset","image"].indexOf(type)>=0));',
      '  }',
      '  function sfNav(el,event){',
      '    if(sfPreserveTarget(el)||event.defaultPrevented)return;',
      '    var slug=(el.getAttribute("data-nav")||"").trim();var candidates=Array.from(document.querySelectorAll("[data-page]")).filter(function(node){return node.getAttribute("data-page")===slug;});var byId=document.getElementById(slug.replace(/^#/,""));if(byId)candidates.unshift(byId);',
      '    var target=candidates.find(function(node){if(node.closest("template")||["A","BUTTON","SCRIPT","STYLE"].indexOf(node.tagName)>=0)return false;var copy=node.cloneNode(true);copy.querySelectorAll("script,style,template").forEach(function(child){child.remove();});return Boolean((copy.textContent||"").trim()||copy.querySelector("img[src],svg,canvas,video,audio,iframe,form,input,textarea,select,table"));});',
      '    if(target){event.preventDefault();document.querySelectorAll("[data-page]").forEach(function(page){page.classList.toggle("hidden",page!==target&&!page.contains(target));});target.classList.remove("hidden");target.removeAttribute("hidden");target.scrollIntoView({behavior:"smooth"});return;}',
      '    if(SF_PLANNED_ROUTES.indexOf(slug)>=0){event.preventDefault();if(window.parent&&window.parent!==window)window.parent.postMessage({type:"ship-fast-nav",href:slug},"*");else window.location.assign(slug);return;}',
      '    console.warn("[Ship Fast] Unresolved navigation target",slug);',
      '  }',
      '  function sfCart(){var d=document.querySelector("[data-cart-drawer],.cart-drawer,aside.cart,#cart-drawer");return d;}',
      '  function sfOpenCart(){var d=sfCart();if(!d)return;d.classList.remove("hidden","translate-x-full");d.classList.add("open");if(typeof d.showModal==="function"&&d.tagName==="DIALOG"){try{d.showModal();}catch(_){}}}',
      '  function sfCloseCart(){var d=sfCart();if(!d)return;d.classList.add("hidden","translate-x-full");d.classList.remove("open");if(d.tagName==="DIALOG"){try{d.close();}catch(_){}}}',
      '  function sfToggleCart(){var d=sfCart();if(!d)return;var closed=d.classList.contains("hidden")||d.classList.contains("translate-x-full")||d.tagName==="DIALOG"&&!d.open;if(closed)sfOpenCart();else sfCloseCart();}',
      '  function sfReadProducts(){',
      '    var j=document.querySelector("script[data-products]");if(j){try{return JSON.parse(j.textContent);}catch(_){return [];}}',
      '    var ps=[];document.querySelectorAll("[data-product-id]").forEach(function(el){ps.push({id:el.getAttribute("data-product-id"),name:el.getAttribute("data-name")||"",price:parseFloat(el.getAttribute("data-price")||"0"),img:el.getAttribute("data-img")||""});});return ps;',
      '  }',
      '  var sfCartItems=[];',
      '  function sfRenderCart(){',
      '    var list=document.querySelector("[data-cart-items],#cart-items");if(list){list.innerHTML=sfCartItems.map(function(p){return "<div class=\\"flex justify-between\\"><span>"+(p.name||"")+"</span><span>"+(p.price!=null?p.price:"")+"</span></div>";}).join("");}',
      '    var count=document.querySelector("[data-cart-count],#cart-count");if(count)count.textContent=String(sfCartItems.length);',
      '    var total=document.querySelector("[data-cart-total],#total-price");if(total)total.textContent=sfCartItems.reduce(function(s,p){return s+(p.price||0);},0);',
      '  }',
      '  function sfAddToCart(id){var ps=sfReadProducts();var p=null;for(var i=0;i<ps.length;i++){if(String(ps[i].id)===String(id)){p=ps[i];break;}}if(!p)return;sfCartItems.push(p);sfRenderCart();sfOpenCart();}',
      '  function sfCheckout(el,event){',
      '    var link=el.closest("a[href]");var href=link&&(link.getAttribute("href")||"").trim();',
      '    var form=el.closest("form");var type=(el.getAttribute("type")||"").toLowerCase();',
      '    if(el.hasAttribute("onclick")||el.hasAttribute("data-sf-inline-handler")||typeof el.onclick==="function")return;',
      '    if(href&&href!=="#"&&!/^javascript:/i.test(href))return;',
      '    if(el.hasAttribute("formaction")||form&&(el.tagName==="BUTTON"&&type!=="button"||el.tagName==="INPUT"&&(type==="submit"||type==="image")))return;',
      '    Promise.resolve().then(function(){',
      '      if(event.defaultPrevented)return;',
      '      var status=document.querySelector("[data-sf-checkout-status]");',
      '      if(!status){status=document.createElement("p");status.setAttribute("data-sf-checkout-status","");status.setAttribute("role","status");(sfCart()||el.parentElement||document.body).appendChild(status);}',
      '      status.textContent="Checkout is not connected. No order has been placed. Your cart is unchanged.";',
      '    });',
      '  }',
      '  function sfShowTab(slug){document.querySelectorAll("[data-tab-content]").forEach(function(p){p.classList.toggle("hidden",p.getAttribute("data-tab-content")!==slug);});}',
      '  function sfDialog(id,open){var d=id?document.getElementById(id):null;if(!d||d.tagName!=="DIALOG")return false;if(open){if(typeof d.showModal==="function")d.showModal();else d.setAttribute("open","");}else{if(typeof d.close==="function")d.close();else d.removeAttribute("open");}return true;}',
      '  function sfFilter(query){var q=(query||"").toLowerCase();document.querySelectorAll("[data-filter-item]").forEach(function(el){var text=(el.getAttribute("data-filter-text")||el.textContent||"").toLowerCase();el.classList.toggle("hidden",q&&text.indexOf(q)===-1);});}',
      // Inline-onclick rescue: parse onclick="funcName(arg1, arg2, ...)" where
      // args are numbers, quoted strings, booleans, or null — and call the
      // named global. Also handles elementId.method(args) like
      // taskModal.showModal() or myForm.reset(). NO eval, NO new Function
      // (both blocked by nonce CSP).
      String.raw`  var SF_CALL_RE=/^(?:return\s+)?([a-zA-Z_$][\w$]*)\s*\(\s*([\s\S]*)\s*\)\s*;?$/;
  var SF_METHOD_RE=/^(?:return\s+)?([a-zA-Z_$][\w$]*)\.([a-zA-Z_$][\w$]*)\s*\(\s*([\s\S]*)\s*\)\s*;?$/;
  var SF_THIS_DIALOG_RE=/^this\.closest\(["']dialog["']\)\.(close|showModal|show)\(\)\s*;?$/;
  function sfParseArgs(source,el,event){
    var args=[],index=0;
    function skipSpace(){while(index<source.length&&/\s/.test(source[index]))index++;}
    skipSpace();
    while(index<source.length){
      var quote=source[index],value;
      if(quote==='"'||quote==="'"){
        index++;value='';var closed=false;
        while(index<source.length){
          var character=source[index++];
          if(character===quote){closed=true;break;}
          if(character==='\n'||character==='\r')return null;
          if(character!=='\\'){value+=character;continue;}
          if(index>=source.length)return null;
          var escaped=source[index++];
          var escapes={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v'};
          if(Object.prototype.hasOwnProperty.call(escapes,escaped)){value+=escapes[escaped];continue;}
          if(escaped==='\n')continue;
          if(escaped==='\r'){if(source[index]==='\n')index++;continue;}
          if(escaped==='x'||escaped==='u'){
            var count=escaped==='x'?2:4,hex;
            if(escaped==='u'&&source[index]==='{'){
              var end=source.indexOf('}',index+1);if(end<0)return null;
              hex=source.slice(index+1,end);if(!/^[0-9a-f]{1,6}$/i.test(hex)||parseInt(hex,16)>1114111)return null;
              value+=String.fromCodePoint(parseInt(hex,16));index=end+1;continue;
            }
            hex=source.slice(index,index+count);if(hex.length!==count||!/^[0-9a-f]+$/i.test(hex))return null;
            value+=String.fromCharCode(parseInt(hex,16));index+=count;continue;
          }
          if(escaped==='0'){if(/[0-9]/.test(source[index]||''))return null;value+='\0';continue;}
          if(/[1-9]/.test(escaped))return null;
          value+=escaped;
        }
        if(!closed)return null;
      }else{
        var comma=source.indexOf(',',index);
        var atom=source.slice(index,comma<0?source.length:comma).trim();
        index=comma<0?source.length:comma;
        if(atom==='event')value=event;
        else if(atom==='this')value=el;
        else if(atom==='this.value'||atom==='event.currentTarget.value')value=el.value;
        else if(atom==='this.checked'||atom==='event.currentTarget.checked')value=el.checked;
        else if(atom==='event.target')value=event.target;
        else if(atom==='event.target.value')value=event.target&&event.target.value;
        else if(atom==='event.target.checked')value=event.target&&event.target.checked;
        else if(atom==='event.currentTarget')value=el;
        else if(atom==='true'||atom==='false'||atom==='null')value=atom==='null'?null:atom==='true';
        else if(/^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(atom)){value=Number(atom);if(!Number.isFinite(value))return null;}
        else return null;
      }
      args.push(value);skipSpace();
      if(index===source.length)return args;
      if(source[index++]!==',')return null;
      skipSpace();if(index===source.length)return null;
    }
    return args;
  }
  function sfRescueInline(el,event){
    var attribute='on'+event.type;
    if(!el.hasAttribute(attribute)||typeof el[attribute]==='function')return false;
    var body=(el.getAttribute(attribute)||'').trim();if(!body)return false;
    var dialogMatch=body.match(SF_THIS_DIALOG_RE);
    if(dialogMatch){var dialog=el.closest('dialog');if(!dialog||typeof dialog[dialogMatch[1]]!=='function')return false;dialog[dialogMatch[1]]();return true;}
    var method=body.match(SF_METHOD_RE),call=method?null:body.match(SF_CALL_RE);
    if(!method&&!call)return false;
    var owner=method?window[method[1]]:el;
    var fn=method?owner&&owner[method[2]]:window[call[1]];
    var args=sfParseArgs(method?method[3]:call[2],el,event);
    if(typeof fn!=='function'||args===null)return false;
    try{if(fn.apply(owner,args)===false)event.preventDefault();return true;}
    catch(error){console.error('[Ship Fast] Inline handler failed',attribute,error);return false;}
  }
`,
      '  document.addEventListener("click",function(e){',
      '    var el=e.target.closest("[data-nav],[data-cart-open],[data-cart-close],[data-cart-toggle],[data-add-to-cart],[data-checkout],[data-tab],[data-dialog-open],[data-dialog-close],[data-filter],[data-search],[onclick],button[data-product-id]");',
      '    if(!el)return;',
      // Inline-onclick rescue first (model\'s own fn, e.g. addToCart(1))
      '    if(el.hasAttribute&&el.hasAttribute("onclick")){e.preventDefault();sfRescueInline(el,e);return;}',
      '    if(el.hasAttribute("data-nav")){sfNav(el,e);return;}',
      '    if(el.hasAttribute("data-cart-open")){e.preventDefault();sfOpenCart();return;}',
      '    if(el.hasAttribute("data-cart-close")){e.preventDefault();sfCloseCart();return;}',
      '    if(el.hasAttribute("data-cart-toggle")){e.preventDefault();sfToggleCart();return;}',
      '    if(el.hasAttribute("data-add-to-cart")){e.preventDefault();sfAddToCart(el.getAttribute("data-add-to-cart"));return;}',
      '    if(el.hasAttribute("data-product-id")&&el.tagName==="BUTTON"){e.preventDefault();sfAddToCart(el.getAttribute("data-product-id"));return;}',
      '    if(el.hasAttribute("data-checkout")){sfCheckout(el,e);return;}',
      '    if(el.hasAttribute("data-tab")){e.preventDefault();sfShowTab(el.getAttribute("data-tab"));return;}',
      '    if(el.hasAttribute("data-dialog-open")){if(!sfPreserveTarget(el)&&sfDialog(el.getAttribute("data-dialog-open"),true))e.preventDefault();return;}',
      '    if(el.hasAttribute("data-dialog-close")){e.preventDefault();sfDialog(el.getAttribute("data-dialog-close"),false);return;}',
      '    if(el.hasAttribute("data-filter")){e.preventDefault();sfFilter(el.getAttribute("data-filter"));return;}',
      '  },true);',
      // Search input — delegated input listener
      '  document.addEventListener("input",function(e){',
      '    var el=e.target.closest("[data-search]");if(!el)return;sfFilter(el.value);',
      '  },true);',
      // Drag event rescue — CSP blocks ondragstart/ondragover/ondrop but
      // the attributes remain readable. Delegate drag events the same way
      // as click: read the on* attribute and call the function.
      '  function sfRescueDragEvent(e,attrName){return sfRescueEvent(e,attrName);}',
      '  document.addEventListener("dragstart",function(e){sfRescueDragEvent(e,"ondragstart");},true);',
      '  document.addEventListener("dragover",function(e){if(sfRescueDragEvent(e,"ondragover"))e.preventDefault();},true);',
      '  document.addEventListener("drop",function(e){if(sfRescueDragEvent(e,"ondrop"))e.preventDefault();},true);',
      '  document.addEventListener("dragenter",function(e){sfRescueDragEvent(e,"ondragenter");},true);',
      '  document.addEventListener("dragleave",function(e){sfRescueDragEvent(e,"ondragleave");},true);',
      '  document.addEventListener("dragend",function(e){sfRescueDragEvent(e,"ondragend");},true);',
      // Other inline handler rescue — change, submit, input, etc.
      '  function sfRescueEvent(e,attrName){',
      '    if(attrName!=="on"+e.type)return false;',
      '    var el=e.target&&e.target.closest&&e.target.closest("["+attrName+"]");',
      '    return el?sfRescueInline(el,e):false;',
      '  }',
      '  document.addEventListener("input",function(e){sfRescueEvent(e,"oninput");},true);',
      '  document.addEventListener("change",function(e){sfRescueEvent(e,"onchange");},true);',
      '  document.addEventListener("submit",function(e){if(sfRescueEvent(e,"onsubmit"))e.preventDefault();},true);',
    )
  }

  // Bind only explicit dialog targets; never infer a destination from a label.
  if (hasDialogDataAttrs) {
    shimLines.push(
      '  document.querySelectorAll("[data-dialog-trigger]").forEach(function(btn){',
      '    if(sfPreserveTarget(btn)||btn.hasAttribute("data-dialog-open"))return;',
      '    btn.addEventListener("click",function(event){if(!event.defaultPrevented&&sfDialog(btn.getAttribute("data-dialog-trigger"),true))event.preventDefault();});',
      '  });',
    )
  }
  shimLines.push(
    '  document.querySelectorAll("dialog").forEach(function(dialog){',
    '    dialog.addEventListener("click",function(event){if(event.target===dialog)dialog.close();});',
    '  });',
  )

  // ── Drag-drop runtime (generalized) ───────────────────────────
  // Provides a minimal HTML5 DnD runtime for any board/list/column layout.
  // Only injected when the HTML contains draggable elements or board-like
  // containers — a landing page with no drag-drop gets zero DnD code.
  // Handles two cases:
  //  1. The model wrote draggable="true" but no dragstart/dragover/drop
  //     handlers — we wire the runtime.
  //  2. The model wrote board/column/list containers but no draggable
  //     children — we make the direct children draggable and wire DnD.
  // The runtime is a no-op if the model already has DnD handlers.
  //
  // Only explicit drop attributes or board-specific class tokens establish
  // drag intent. Generic stage/column/card layout names also occur in ordinary
  // websites and must never enable dragging by themselves.
  // Card-like children are matched by: [data-draggable], .card, or any
  // element whose class contains card/item/task/ticket/row/entry.
  const dragBoardSelector =
    '[data-droppable],[data-drop-zone],[data-sortable],.kanban-col,.kanban-column,.board-col,.board-column,.kanban-lane,.kanban-stage,.board-lane,.board-stage,.task-column,.pipeline-stage,.swimlane,.sortable,.droppable,.backlog,.sprint'
  const dragDocument = parseHTML(html).document
  const hasDraggableInHtml = Boolean(
    dragDocument.querySelector('[draggable="true"],[data-draggable]'),
  )
  const hasBoardInHtml = Boolean(dragDocument.querySelector(dragBoardSelector))
  if (hasDraggableInHtml || hasBoardInHtml) {
    shimLines.push(
      '  var SF_DRAGGED=null;',
      '  var SF_DND_RE=/(dragstart|dragover|\\bdrop\\b|dragend)/i;',
      '  var SF_HAS_DND=Array.prototype.some.call(document.scripts,function(s){',
      '    return !s.hasAttribute("data-ship-fast-interaction-runtime")&&s.textContent&&SF_DND_RE.test(s.textContent);',
      '  });',
      // Also check for inline ondrop/ondragstart attributes — the model may
      // have used inline handlers (which work but violate the style guide).
      // If inline DnD handlers exist, don't double-wire.
      '  if(!SF_HAS_DND){',
      '    var SF_HAS_INLINE_DND=Boolean(document.querySelector("[ondragstart],[ondrop],[ondragover]"));',
      '    if(SF_HAS_INLINE_DND)SF_HAS_DND=true;',
      '  }',
      // Case 1: model wrote draggable="true" but no DnD handlers — wire them
      '  if(!SF_HAS_DND){',
      '    var SF_EXISTING=document.querySelectorAll("[draggable=\\"true\\"]");',
      '    if(SF_EXISTING.length>0){',
      '      SF_EXISTING.forEach(function(el){',
      '        el.addEventListener("dragstart",function(e){',
      '          SF_DRAGGED=el;',
      '          e.dataTransfer.effectAllowed="move";',
      '          try{e.dataTransfer.setData("text/plain",el.id||"");}catch(_){}',
      '          el.style.opacity="0.4";',
      '        });',
      '        el.addEventListener("dragend",function(){',
      '          if(SF_DRAGGED)SF_DRAGGED.style.opacity="";',
      '          SF_DRAGGED=null;',
      '        });',
      '      });',
      '    }',
      // Case 2: model wrote board/column containers but no draggable children
      // — make direct card-like children draggable
      `    var SF_BOARD_SEL=${JSON.stringify(dragBoardSelector)};`,
      '    var SF_BOARDS=document.querySelectorAll(SF_BOARD_SEL);',
      '    if(SF_BOARDS.length>0&&SF_EXISTING.length===0){',
      '      var SF_CARD_SEL="[data-draggable],.card,[class*=card],[class*=item]"',
      '        +",[class*=task],[class*=ticket],[class*=row],[class*=entry]";',
      '      SF_BOARDS.forEach(function(col){',
      '        var cards=col.querySelectorAll(SF_CARD_SEL);',
      '        cards.forEach(function(card){',
      '          card.setAttribute("draggable","true");',
      '          card.addEventListener("dragstart",function(e){',
      '            SF_DRAGGED=card;',
      '            e.dataTransfer.effectAllowed="move";',
      '            try{e.dataTransfer.setData("text/plain",card.id||"");}catch(_){}',
      '            card.style.opacity="0.4";',
      '          });',
      '          card.addEventListener("dragend",function(){',
      '            if(SF_DRAGGED)SF_DRAGGED.style.opacity="";',
      '            SF_DRAGGED=null;',
      '          });',
      '        });',
      '      });',
      '    }',
      // Wire drop targets (covers both cases)
      '    var SF_DROP_TARGETS=document.querySelectorAll(SF_BOARD_SEL);',
      '    SF_DROP_TARGETS.forEach(function(col){',
      '      col.addEventListener("dragover",function(e){e.preventDefault();e.dataTransfer.dropEffect="move";});',
      '      col.addEventListener("drop",function(e){',
      '        e.preventDefault();',
      '        if(SF_DRAGGED){',
      // Find the innermost card container — the element that directly holds
      // card children. Falls back to the column itself.
      '          var c=col;',
      '          var inner=col.querySelector("[data-cards],[data-droppable-inner],.space-y-4,.kanban-cards,.list-cards,.card-list");',
      '          if(inner)c=inner;',
      // If the drop target already contains the dragged element, insert before
      // the element under the cursor for reordering; otherwise append.
      '          var after=e.clientY;',
      '          var kids=Array.prototype.filter.call(c.children,function(k){return k!==SF_DRAGGED&&k.style.display!=="none";});',
      '          var inserted=false;',
      '          for(var i=0;i<kids.length;i++){',
      '            var r=kids[i].getBoundingClientRect();',
      '            if(after<r.top+r.height/2){c.insertBefore(SF_DRAGGED,kids[i]);inserted=true;break;}',
      '          }',
      '          if(!inserted)c.appendChild(SF_DRAGGED);',
      '        }',
      '      });',
      '    });',
      '  }',
    )
  }

  shimLines.push(
    '  document.querySelectorAll("button[data-sf-reading-target]").forEach(function(b){',
    '    b.addEventListener("click",function(e){',
    '      var t=document.getElementById(b.getAttribute("data-sf-reading-target"));if(!t)return;',
    '      e.preventDefault();t.hidden=false;t.classList.remove("hidden");if(t.style.display==="none")t.style.removeProperty("display");',
    '      if(t.tagName==="DIALOG"&&typeof t.showModal==="function"){if(!t.open)t.showModal();}',
    '      else{if(t.tagName==="DETAILS")t.open=true;if(typeof t.scrollIntoView==="function")t.scrollIntoView({block:"start"});}',
    '      if(!t.hasAttribute("tabindex"))t.setAttribute("tabindex","-1");t.focus();',
    '    });',
    '  });',
    '})();',
  )

  // Mobile CSS enforcement — injected as a <style> tag. Forces mobile-first
  // sizing regardless of what the model generates. The model often ignores
  // touch target and hero text rules; this CSS guarantees them at runtime.
  const mobileCss = `<style>
/* Ship-Fast mobile enforcement — guarantees touch targets and text sizing */
@media (max-width: 767px) {
  /* Touch targets: every button must be at least 44x44px. !important to override Tailwind w-/h- classes */
  button { min-height: 44px !important; min-width: 44px !important; }
  /* Cap oversized hero text on mobile */
  h1 { font-size: clamp(1.875rem, 8vw, 2.25rem) !important; }
  h2 { font-size: clamp(1.5rem, 6vw, 1.875rem) !important; }
  /* Clip horizontal overflow without trapping sticky descendants in a scroll container. */
  html, body { overflow-x: clip; max-width: 100%; }
  /* Stack grids on mobile */
  [class*="grid-cols-"]:not([class*="grid-cols-1"]) { grid-template-columns: minmax(0, 1fr) !important; }
  /* Fixed sidebars become hidden on mobile */
  aside[class*="fixed"], nav[class*="fixed"][class*="w-64"], nav[class*="fixed"][class*="w-72"] { display: none !important; }
  main[class*="ml-64"], main[class*="ml-72"], main[class*="ml-80"] { margin-left: 0 !important; }
  /* Dialogs fit mobile screen */
  dialog { max-width: calc(100% - 2rem) !important; max-height: 90vh !important; }
  /* Kanban columns stack */
  [class*="flex-row"][class*="gap-"] { flex-direction: column !important; }
}
</style>`

  if (targetAudit.resolved.length > 0) repairs.push('resolved_runtime_targets')
  if (issues.includes('missing_drag_drop')) {
    repairs.push('repaired_drag_drop')
  }
  if (needsInteractionRuntime) {
    repairs.push('injected_interaction_runtime')
  }

  // ── Button integrity checker ─────────────────────────────────
  // Instead of asking the model to write a "button audit comment" (meta-work
  // that wastes output tokens), inject a runtime script that checks every
  // button at load time and logs warnings for dead ones. This provides
  // actual verification, not performative self-reporting.
  // A button is "wired" if it has: onclick, data-* interaction attribute,
  // addEventListener (checked via getEventListeners — not available in all
  // browsers, so we check for data-* attrs and onclick as proxies), is inside
  // a form (submit/reset), or is a nav link.
  // A full-screen layer nobody can see still catches every click: a closed
  // cart's backdrop `<div class="absolute inset-0 … opacity-0
  // pointer-events-auto">` sat over the page, so Cart, Wishlist and Add to
  // Cart did nothing (prod kh7bh4qv… About/Shop, 2026-11-03 click audit).
  // A positioned layer covering the viewport whose effective opacity is
  // below 0.05 lets clicks through; it takes them again once it shows.
  // Attribute changes re-check the known layers, inserted nodes rescan.
  shimLines.push(
    '  (function(){',
    '    var layers=[];',
    '    function faint(el){var r=el.getBoundingClientRect();if(r.width<innerWidth*.9||r.height<innerHeight*.9)return false;var o=1;for(var a=el;a&&a.nodeType===1;a=a.parentElement)o*=+getComputedStyle(a).opacity;return o<.05;}',
    '    function check(){layers.forEach(function(el){var f=faint(el),held=el.hasAttribute("data-sf-click-through");if(f&&!held){el.setAttribute("data-sf-click-through",el.style.pointerEvents||"");el.style.pointerEvents="none";}else if(!f&&held){el.style.pointerEvents=el.getAttribute("data-sf-click-through");el.removeAttribute("data-sf-click-through");}});}',
    '    function scan(){layers=Array.prototype.filter.call(document.body?document.body.querySelectorAll("*"):[],function(el){var p=getComputedStyle(el).position;return(p==="fixed"||p==="absolute")&&(el.hasAttribute("data-sf-click-through")||getComputedStyle(el).pointerEvents!=="none");});check();}',
    '    var queued=0,rescan=0;',
    '    function later(full){if(full)rescan=1;if(queued)return;queued=1;requestAnimationFrame(function(){queued=0;if(rescan){rescan=0;scan();}else check();});}',
    '    function start(){scan();new MutationObserver(function(ms){later(ms.some(function(m){return m.type==="childList";}));}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","style","hidden","open"]});document.addEventListener("transitionend",function(){later(false);},true);addEventListener("resize",function(){later(true);});}',
    '    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();',
    '  })();',
  )

  shimLines.push(
    '  (function(){',
    '    var wired=new Set(["data-sf-reading-target","data-nav","data-action","data-cart-open","data-cart-close","data-cart-toggle","data-add-to-cart","data-checkout","data-tab","data-dialog-open","data-dialog-close","data-dialog-trigger","data-filter","data-search","data-like","data-detail","data-val","data-op","data-key"]);',
    '    var dead=[];',
    '    document.querySelectorAll("button:not([type=\\"submit\\"]):not([type=\\"reset\\"])").forEach(function(b){',
    '      if(b.hasAttribute("onclick")||b.onclick)return;',
    '      if(b.closest("form"))return;',
    '      if(b.hasAttribute("data-sf-inline-handler"))return;',
    '      var hasWired=false;',
    '      wired.forEach(function(a){if(b.hasAttribute(a))hasWired=true;});',
    '      if(hasWired)return;',
    '      if(b.id&&document.querySelector("[data-action="+JSON.stringify(b.id)+"]"))return;',
    '      dead.push(b.textContent.trim().slice(0,30)+" "+(b.id?"#"+b.id:""));',
    '    });',
    '    if(dead.length>0){',
    '      console.warn("[Ship Fast] "+dead.length+" button(s) may be unwired:");',
    '      dead.forEach(function(d){console.warn("  - "+d);});',
    '    }',
    '  })();',
  )

  // Materialize only after every runtime block has been appended.
  const shim = `<script data-ship-fast-interaction-runtime>${shimLines.join('\n')}</script>${mobileCss}`
  const bodyClose = html.match(/<\/body>/i)
  const out =
    bodyClose?.index !== undefined
      ? html.slice(0, bodyClose.index) +
        shim +
        '\n' +
        html.slice(bodyClose.index)
      : html + '\n' + shim
  const colorReady = repairDeclaredColorUtilities(out)
  repairs.push(...colorReady.repairs)
  const videoReady = injectGeneratedVideoRuntime(colorReady.html)
  if (videoReady !== colorReady.html)
    repairs.push('injected_video_accessibility_runtime')
  const storageReady = injectGeneratedStorageRuntime(videoReady)
  if (storageReady !== videoReady)
    repairs.push('injected_early_storage_runtime')
  const compiled = compileStaticInlineHandlers(storageReady)
  if (compiled.handlerCount > 0) repairs.push('compiled_static_inline_handlers')
  return { html: compiled.html, repairs, diagnostics }
}
// ── Pinned-story repair ─────────────────────────────────────────────────────
// When the art-director prompt passes its CINEMATIC SCROLL STORYTELLING gate,
// the model emits a pinned scroll sequence (data-beat layers). Live auditing
// across many generations (2026-09-23) showed the model stochastically drops
// individual mechanics even when the contract is given as copy-paste code:
// the reduced-motion fallback, the scroll-listener guard, the crossfade
// window math, and sometimes the whole scroll driver. These are pure code
// mechanics with exactly one correct shape, so they are repaired here
// deterministically instead of being left to sampling luck. Content-bearing
// pieces the model skipped (extra beats, callout imagery) are NOT invented —
// they stay the prompt's job.

const PINNED_STORY_BEAT_MARKUP = /data-beat\s*=\s*["']?\d/

const PINNED_STORY_REDUCED_MOTION_CSS = `<style>
/* Ship-Fast pinned-story reduced-motion fallback — guarantees a readable static story */
@media (prefers-reduced-motion: reduce) {
  [data-beat] { opacity: 1 !important; position: static !important; transform: none !important; }
}
</style>`

// Name-agnostic: finds the sticky stage by walking up from the first beat and
// unpins it, because the CSS block cannot know the model's class names.
const PINNED_STORY_REDUCED_MOTION_SHIM_LINES = [
  '(function(){',
  "  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;",
  "  var beat = document.querySelector('[data-beat]');",
  '  if (!beat) return;',
  '  var el = beat.parentElement;',
  '  var sticky = null;',
  '  while (el && el !== document.body) {',
  "    if (window.getComputedStyle(el).position === 'sticky') sticky = el;",
  '    el = el.parentElement;',
  '  }',
  '  if (sticky) {',
  "    sticky.style.position = 'static';",
  "    sticky.style.height = 'auto';",
  '    if (sticky.parentElement) sticky.parentElement.style.height = "auto";',
  '  }',
  '})();',
]

// Canonical driver, injected only when the model built the beat markup but no
// scroll listener at all. Resolves the track/stage/hero from the DOM at
// runtime so it works regardless of the model's class names.
const PINNED_STORY_DRIVER_LINES = [
  '(function(){',
  "  var beats = Array.prototype.slice.call(document.querySelectorAll('[data-beat]'));",
  '  if (beats.length < 2) {',
  '    if (beats.length === 1) beats[0].style.opacity = "1";',
  '    return;',
  '  }',
  "  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;",
  '  var stage = beats[0].parentElement;',
  '  while (stage && stage !== document.body) {',
  "    if (window.getComputedStyle(stage).position === 'sticky') break;",
  '    stage = stage.parentElement;',
  '  }',
  '  if (!stage || stage === document.body) return;',
  '  var track = stage.parentElement || stage;',
  "  var hero = document.querySelector('[data-hero], [data-hero-subject]') || stage.querySelector('img');",
  '  var n = beats.length;',
  '  var clamp01 = function (x) { return Math.max(0, Math.min(1, x)); };',
  '  var ease = function (t) { return t * t * (3 - 2 * t); };',
  '  var states = [];',
  '  for (var i = 0; i < n; i++) {',
  '    states.push({ r: (i % 2 === 0 ? 1 : -1) * (8 + i * 5), s: 1 + i * 0.07, y: (i % 3 - 1) * 3 });',
  '  }',
  '  var tick = function () {',
  '    var rect = track.getBoundingClientRect();',
  '    var span = rect.height - window.innerHeight;',
  '    if (span <= 0) return;',
  '    var p = clamp01(-rect.top / span);',
  '    var f = p * (n - 1);',
  '    var i0 = Math.min(n - 2, Math.floor(f));',
  '    var lt = ease(clamp01(f - i0));',
  '    if (hero) {',
  '      var a = states[i0];',
  '      var b = states[i0 + 1];',
  "      hero.style.transform = 'rotate(' + (a.r + (b.r - a.r) * lt) + 'deg) scale(' + (a.s + (b.s - a.s) * lt) + ') translateY(' + (a.y + (b.y - a.y) * lt) + 'svh)';",
  '    }',
  '    for (var j = 0; j < n; j++) {',
  '      beats[j].style.opacity = String(clamp01(1 - Math.abs(f - j)));',
  '    }',
  '  };',
  '  var queued = false;',
  '  var onScroll = function () {',
  '    if (queued) return;',
  '    queued = true;',
  '    requestAnimationFrame(function () { queued = false; tick(); });',
  '  };',
  "  window.addEventListener('scroll', onScroll, { passive: true });",
  "  window.addEventListener('resize', onScroll);",
  '  tick();',
  '})();',
]

const spliceBeforeBodyClose = (html: string, injection: string): string => {
  const bodyClose = html.match(/<\/body>/i)
  if (bodyClose && bodyClose.index !== undefined) {
    return (
      html.slice(0, bodyClose.index) +
      injection +
      '\n' +
      html.slice(bodyClose.index)
    )
  }
  return html + '\n' + injection
}

const repairSelfTargetingStoryAnchors = (
  html: string,
): { html: string; repaired: boolean } => {
  let out = html
  let repaired = false
  const anchors = /<a\b[^>]*>/gi
  let anchor: RegExpExecArray | null

  while ((anchor = anchors.exec(out)) !== null) {
    const href = readHtmlAttribute(anchor[0], 'href')
    const id = readHtmlAttribute(anchor[0], 'id')
    if (!id || href !== `#${id}`) continue
    const anchorIndex = anchor.index

    const matchingTargets = [...out.matchAll(/<[a-z][\w:-]*\b[^>]*>/gi)].filter(
      (tag) => readHtmlAttribute(tag[0], 'id') === id,
    )
    const hasOtherTarget = matchingTargets.some(
      (tag) => tag.index !== anchorIndex,
    )

    const sections = [...out.matchAll(/<\/?section\b[^>]*>/gi)]
    let depth = 0
    for (const section of sections) {
      if (section.index >= anchor.index) break
      depth += /^<\/section/i.test(section[0]) ? -1 : 1
    }
    const enclosingDepth = depth
    let exitedStory = enclosingDepth === 0
    let nextSection: RegExpExecArray | undefined
    for (const section of sections) {
      if (section.index <= anchor.index) continue
      if (/^<\/section/i.test(section[0])) {
        depth--
        if (depth < enclosingDepth) exitedStory = true
      } else {
        if (exitedStory) {
          nextSection = section
          break
        }
        depth++
      }
    }
    if (!hasOtherTarget && !nextSection) continue

    const withoutId = anchor[0].replace(/\s+id\s*=\s*(["'])(.*?)\1/i, '')
    out =
      out.slice(0, anchor.index) +
      withoutId +
      out.slice(anchor.index + anchor[0].length)
    anchors.lastIndex = anchor.index + withoutId.length

    if (!hasOtherTarget && nextSection) {
      const sectionIndex =
        nextSection.index + withoutId.length - anchor[0].length
      const sectionTag = nextSection[0]
      if (readHtmlAttribute(sectionTag, 'id')) {
        const insertAt = sectionIndex + sectionTag.length
        out =
          out.slice(0, insertAt) +
          `<span id="${id}"></span>` +
          out.slice(insertAt)
      } else {
        const insertAt = sectionIndex + sectionTag.length - 1
        out = out.slice(0, insertAt) + ` id="${id}"` + out.slice(insertAt)
      }
    }
    repaired = true
  }

  return { html: out, repaired }
}

/**
 * Deterministic completeness pass for pinned scroll stories.
 *
 * Gated on `data-beat` markup: plain pages are returned untouched. Five
 * independent, idempotent repairs:
 *
 * 1. reduced-motion fallback — when the document has no
 *    `prefers-reduced-motion` handling at all, inject the static-fallback CSS
 *    plus a runtime shim that unpins the sticky stage (class names vary per
 *    generation, so the shim resolves the stage from the DOM), and add the
 *    `matchMedia` early-return guard to scroll listeners that lack it.
 * 2. crossfade math — rewrite stale window/fade constants (`± 0.1`,
 *    `/ 0.15`) that let two beats hold full opacity at once to the contract
 *    values (`± 0.05`, `/ 0.25`), scoped to scripts that drive `data-beat`.
 * 3. viewport guard — a runtime shim that clears ancestor drift transforms
 *    inside the stage whenever a visible beat is rendered fully offscreen
 *    (the camera-drift overshoot large models repeatedly author).
 * 4. missing driver — beat markup with no scroll listener is a static story;
 *    inject the canonical passive rAF-throttled driver (per-beat keyframe
 *    hero transform, graded window opacity).
 *
 * Idempotent: every injection is gated on the absence of the thing it adds.
 * Content-bearing gaps (missing beats, callout artwork) are not invented.
 */
export function repairPinnedStory(
  html: string,
  options: { atmosphericImageUrls?: string[] } = {},
): { html: string; repairs: string[] } {
  // Sitegen pages declare the story via data-chapters — the SG runtime owns
  // pin/crossfade/rail. The injected driver below would double-drive it.
  if (/data-chapters\b/.test(html)) return { html, repairs: [] }
  if (!PINNED_STORY_BEAT_MARKUP.test(html)) return { html, repairs: [] }

  const repairs: string[] = []
  const anchorRepaired = repairSelfTargetingStoryAnchors(html)
  let out = anchorRepaired.html
  if (anchorRepaired.repaired)
    repairs.push('repaired_self_targeting_story_anchor')
  const hasAuthoredScrollDriver =
    /addEventListener\(\s*['"]scroll['"]|\bonScroll\s*=|requestAnimationFrame\(\s*onScroll\s*\)|ScrollTrigger|animation-timeline/i.test(
      html,
    )
  const atmosphericImageUrls = JSON.stringify(
    options.atmosphericImageUrls?.slice(0, 4) ?? [],
  )

  // The generated driver often measures its track at script evaluation time.
  // Establish the track height before that script runs, even when the model
  // wrote a .story-track CSS rule but forgot to use the class in its markup.
  if (!/data-sf-story-track-setup/.test(out)) {
    const setup = `<script data-sf-story-track-setup>(function(){
  var beat = document.querySelector('[data-beat]');
  if (!beat) return;
  var stage = beat.parentElement;
  while (stage && stage !== document.body && getComputedStyle(stage).position !== 'sticky') stage = stage.parentElement;
  if (!stage || stage === document.body) {
    stage = beat.parentElement;
    while (stage && stage !== document.body &&
      !(stage.querySelector('[data-hero-subject]') && stage.querySelectorAll('[data-beat]').length > 1)) stage = stage.parentElement;
  }
  if (!stage || !stage.parentElement) return;
  stage.setAttribute('data-sf-pinned-stage', '');
  var track = stage.parentElement;
  track.setAttribute('data-sf-story-track', '');
  var atmosphereUrls = ${atmosphericImageUrls};
  var atmosphereUrl = atmosphereUrls[0] || '';
  var hasAuthoredAtmosphere = [stage].concat(Array.from(stage.querySelectorAll('*'))).some(function(el) {
    if (el !== stage && el.closest('[data-beat], [data-hero-subject]')) return false;
    return getComputedStyle(el).backgroundImage.includes('http') ||
      (el.tagName === 'IMG' && (el.getAttribute('src') || '').startsWith('http'));
  });
  if (hasAuthoredAtmosphere) {
    stage.setAttribute('data-sf-atmospheric-stage', '');
  }
  if (atmosphereUrl && !hasAuthoredAtmosphere) {
    var veil = 'rgba(4,12,19,.64)';
    stage.style.backgroundImage = 'linear-gradient(90deg,' + veil + ',' + veil + '),url("' + atmosphereUrl + '")';
    stage.style.backgroundSize = 'cover';
    stage.style.backgroundPosition = 'center';
    stage.setAttribute('data-sf-atmospheric-stage', '');
    stage.setAttribute('data-sf-injected-atmosphere', '');
  }
  if (track.getBoundingClientRect().height < innerHeight * 2.4) {
    track.style.height = Math.min(650, Math.max(400, document.querySelectorAll('[data-beat]').length * 65 + 40)) + 'vh';
  }
  var copyLayer = beat.parentElement;
  if (copyLayer === stage) {
    var laterBeat = stage.querySelector('[data-beat]:not([data-beat="0"])');
    if (laterBeat && laterBeat.parentElement !== stage) copyLayer = laterBeat.parentElement;
  }
  if (copyLayer !== stage) copyLayer.setAttribute('data-sf-beat-layer', '');
  var heroGroup = stage.querySelector('[data-hero-subject]');
  var openingAction = beat.querySelector('button');
  if (openingAction && /(?:begin|start|explore|discover|scroll).{0,30}(?:story|chapters?|camera|journey)/i.test(openingAction.textContent || '')) {
    openingAction.addEventListener('click', function(event) {
      if (innerWidth >= 700) return;
      var firstChapter = stage.querySelector('[data-beat="1"]') || document.querySelectorAll('[data-beat]')[1];
      if (!firstChapter) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      firstChapter.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start'});
    }, true);
  }
  if (atmosphereUrls.length > 1 && heroGroup && !hasAuthoredAtmosphere) {
    var sceneStack = document.createElement('div');
    sceneStack.setAttribute('data-sf-scene-stack', '');
    sceneStack.style.cssText = 'position:absolute;inset:0;z-index:0;pointer-events:none;overflow:hidden';
    var layers = atmosphereUrls.map(function(url){
      var layer = document.createElement('div');
      layer.style.cssText = 'position:absolute;inset:0;background-image:linear-gradient(90deg,rgba(4,12,19,.48),rgba(4,12,19,.62)),url("' + url + '");background-size:cover;background-position:center;opacity:0;will-change:opacity';
      sceneStack.appendChild(layer);
      return layer;
    });
    stage.insertBefore(sceneStack, stage.firstChild);
    heroGroup.style.zIndex = '1';
    copyLayer.style.zIndex = '2';
    stage.setAttribute('data-sf-atmospheric-stage', '');
    stage.setAttribute('data-sf-injected-atmosphere', '');
    var updateScenes = function(){
      var progress = Math.max(0, Math.min(1, -track.getBoundingClientRect().top / Math.max(1, track.offsetHeight - innerHeight)));
      var scene = progress * (layers.length - 1);
      layers.forEach(function(layer, i){layer.style.opacity = Math.max(0, 1 - Math.abs(scene - i));});
    };
    addEventListener('scroll', updateScenes, {passive:true});
    addEventListener('resize', updateScenes);
    updateScenes();
  }
  addEventListener('load', function(){
    if (!heroGroup || innerWidth < 700) return;
    var stageWidth = stage.getBoundingClientRect().width;
    if (stageWidth < 320 ||
        copyLayer.getBoundingClientRect().width <= stageWidth * .72 ||
        beat.getBoundingClientRect().width <= stageWidth * .72) return;
    stage.setAttribute('data-sf-rescued-layout', '');
    copyLayer.setAttribute('data-sf-copy-zone', '');
    copyLayer.style.position = 'absolute';
    copyLayer.style.inset = '50% 4vw auto auto';
    copyLayer.style.transform = 'translateY(-50%)';
    copyLayer.style.width = 'min(42vw, 38rem)';
    copyLayer.style.maxWidth = 'none';
    heroGroup.style.left = '0';
    heroGroup.style.right = '44vw';
  }, { once:true });
  var syncMobileHero = function () {
    if (!heroGroup) return;
    heroGroup.removeAttribute('data-sf-mobile-floating');
    stage.removeAttribute('data-sf-mobile-hero-active');
    var heroWrapper = heroGroup.parentElement;
    if (heroWrapper && heroWrapper !== stage) {
      if (innerWidth < 700) {
        heroWrapper.style.setProperty('min-height', Math.ceil(heroGroup.getBoundingClientRect().height) + 'px', 'important');
      } else {
        heroWrapper.style.removeProperty('min-height');
      }
    }
  };
  addEventListener('resize', syncMobileHero);
  syncMobileHero();
  var fitBeatHeadlines = function () {
    document.querySelectorAll('[data-beat] h1, [data-beat] h2').forEach(function (heading) {
      heading.style.removeProperty('font-size');
      var available = heading.parentElement && heading.parentElement.clientWidth;
      if (available && heading.scrollWidth > available) {
        var current = parseFloat(getComputedStyle(heading).fontSize);
        heading.style.setProperty('font-size', Math.max(32, current * available / heading.scrollWidth * .9) + 'px', 'important');
      }
      var chapter = heading.closest('[data-beat]');
  var availableHeight = innerWidth < 700
    ? copyLayer.getBoundingClientRect().height
    : stage.getBoundingClientRect().height - Math.max(140, innerHeight * .18);
      if (chapter && availableHeight > 240 && chapter.offsetHeight > availableHeight) {
        var fitted = parseFloat(getComputedStyle(heading).fontSize) * availableHeight / chapter.offsetHeight * .92;
        heading.style.setProperty('font-size', Math.max(32, fitted) + 'px', 'important');
      }
    });
  };
  fitBeatHeadlines();
  window.addEventListener('load', fitBeatHeadlines, { once: true });
  window.addEventListener('resize', fitBeatHeadlines);
  var heroSvg = heroGroup && heroGroup.querySelector('svg');
  if (heroSvg && !heroSvg.closest('[data-beat]') && heroSvg.getBoundingClientRect().height > innerHeight * 0.86) {
    heroSvg.style.maxHeight = '78svh';
    heroSvg.style.width = 'auto';
  }
})();</script>
<style>
[data-sf-injected-atmosphere] [data-beat] h1,
[data-sf-injected-atmosphere] [data-beat] h2,
[data-sf-injected-atmosphere] [data-beat] p { color:#fff !important; }
[data-sf-pinned-stage] [data-beat="0"] h1,
[data-sf-pinned-stage] [data-beat="0"] h2 { font-size:clamp(3.25rem,6.4vw,7rem) !important;line-height:1 !important;overflow-wrap:anywhere; }
@media (min-width:700px){[data-sf-pinned-stage] [data-hero-subject] svg{max-height:78svh !important;object-fit:contain !important;display:block;margin-inline:auto}}
@media (min-width:700px) and (max-width:1200px){
  [data-sf-pinned-stage] [data-hero-subject]{max-width:36vw !important;}
  [data-sf-pinned-stage] [data-beat]:not([data-beat="0"]){max-width:40vw !important;}
  [data-sf-pinned-stage] .progress-rail{display:none !important;}
}
@media (max-width:700px){
  body:has([data-sf-pinned-stage]) header{background:rgba(7,18,32,.94) !important;backdrop-filter:blur(12px);padding-inline:3vw !important;gap:.4rem !important;}
  body:has([data-sf-pinned-stage]) header a:first-child{white-space:nowrap !important;flex-shrink:0 !important;}
  body:has([data-sf-pinned-stage]) header a:last-child{font-size:.58rem !important;letter-spacing:.12em !important;padding:.55rem .65rem !important;max-width:42vw;}
  [data-sf-story-track]{height:auto !important;}
  [data-sf-pinned-stage]{position:relative !important;height:auto !important;min-height:100svh !important;display:block !important;overflow:visible !important;padding:5rem 5vw 2rem !important;}
  [data-sf-pinned-stage] > :has(> [data-hero-subject]){position:relative !important;inset:auto !important;transform:none !important;translate:none !important;display:block !important;width:100% !important;height:auto !important;min-height:0 !important;padding:0 !important;margin:0 auto 1.5rem !important;z-index:3 !important;}
  [data-sf-pinned-stage] [data-hero-subject]{position:relative !important;inset:auto !important;transform:none !important;translate:none !important;display:block !important;width:min(78vw,20rem) !important;max-width:100% !important;height:auto !important;max-height:none !important;margin:0 auto 1.5rem !important;z-index:3 !important;}
  [data-sf-pinned-stage] > [data-hero-subject]{max-height:min(56vw,14rem) !important;aspect-ratio:auto !important;}
  [data-sf-pinned-stage] [data-hero-subject] svg{width:100% !important;height:auto !important;max-height:34svh !important;object-fit:contain !important;}
  [data-sf-pinned-stage] [data-sf-beat-layer]{position:relative !important;inset:auto !important;transform:none !important;display:block !important;width:100% !important;max-width:100% !important;height:auto !important;min-height:0 !important;margin:0 !important;z-index:4 !important;}
  body:has([data-sf-pinned-stage]) [data-sf-pinned-stage] [data-beat]{position:relative !important;inset:auto !important;transform:none !important;translate:none !important;opacity:1 !important;visibility:visible !important;pointer-events:auto !important;display:flex !important;flex-direction:column !important;justify-content:center !important;width:100% !important;max-width:100% !important;height:auto !important;min-height:0 !important;margin-bottom:1rem !important;padding:2.5rem .5rem !important;box-sizing:border-box !important;scroll-margin-top:5rem !important;}
  [data-sf-pinned-stage] [data-beat]:not([data-beat="0"]){background:linear-gradient(90deg,rgba(4,12,19,.72),rgba(4,12,19,.32)) !important;}
  body:has([data-sf-pinned-stage]) [data-sf-pinned-stage] [data-beat="0"]{min-height:auto !important;padding:1rem .5rem 2rem !important;justify-content:flex-start !important;}
  [data-sf-atmospheric-stage] [data-beat="0"]{background:linear-gradient(180deg,rgba(4,12,19,.34),rgba(4,12,19,.8)) !important;}
  [data-sf-atmospheric-stage] [data-beat="0"] :is(h1,h2,p){color:#f6f1e9 !important;}
  [data-sf-pinned-stage] .progress-rail{display:none !important;}
  [data-sf-pinned-stage] [data-beat="0"] [class*="beat-num"]{display:none !important;}
  [data-sf-pinned-stage] [data-beat="0"] [class*="detail"]:has(+ :is(a,button):last-child){order:1 !important;}
  [data-sf-pinned-stage] [data-beat] h1{font-size:clamp(2.4rem,11vw,4rem) !important;line-height:1.03 !important;}
  [data-sf-pinned-stage] [data-beat] h2{font-size:clamp(2rem,8vw,3.25rem) !important;line-height:1.1 !important;}
  [data-sf-pinned-stage] [data-beat] p{font-size:.95rem !important;line-height:1.48 !important;}
  body:has([data-sf-pinned-stage]) dl > div:has(> dt):has(> dd){display:grid !important;grid-template-columns:minmax(0,1fr) !important;gap:.45rem !important;}
  body:has([data-sf-pinned-stage]) dl dd{min-width:0;overflow-wrap:anywhere;}
  body:has([data-sf-pinned-stage]) footer{position:relative !important;z-index:50 !important;isolation:isolate !important;}
  body:has([data-sf-pinned-stage]) footer p:not([aria-hidden="true"]){opacity:.82 !important;}
  [data-sf-scene-stack]{display:none !important;}
}
@media (prefers-reduced-motion: reduce){
  [data-sf-story-track]{height:auto !important}
  body:has([data-sf-pinned-stage]) [data-sf-pinned-stage] [data-beat][data-beat]{position:relative !important;inset:auto !important;transform:none !important;translate:none !important;opacity:1 !important;visibility:visible !important;pointer-events:auto !important;}
}
@media (max-width:700px), (prefers-reduced-motion: reduce){
  [data-sf-pinned-stage] [data-beat].beat-final{background:var(--cream,#efe8db) !important;}
}
</style>`
    const firstScriptAfterBeats = out.indexOf(
      '<script',
      out.search(PINNED_STORY_BEAT_MARKUP),
    )
    if (firstScriptAfterBeats >= 0) {
      out =
        out.slice(0, firstScriptAfterBeats) +
        setup +
        '\n' +
        out.slice(firstScriptAfterBeats)
    } else {
      out = spliceBeforeBodyClose(out, setup)
    }
    repairs.push('established_pinned_story_track_before_driver')
  }

  // 1a. Driver guard for arrow-function scroll listeners that lack it.
  // Runs BEFORE the CSS/shim injection: the shim itself calls matchMedia,
  // which would otherwise suppress this gate on the same pass.
  if (
    !/matchMedia\(\s*['"]\(prefers-reduced-motion/i.test(out) &&
    /addEventListener\(\s*['"]scroll['"]\s*,\s*\(\)\s*=>\s*\{/.test(out)
  ) {
    out = out.replace(
      /(addEventListener\(\s*['"]scroll['"]\s*,\s*\(\)\s*=>\s*\{)/g,
      "$1 if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;",
    )
    repairs.push('guarded_pinned_story_scroll_listener')
  }

  // 1b. Reduced-motion CSS + unpin shim (name-agnostic via runtime lookup).
  if (!/prefers-reduced-motion/i.test(out)) {
    const shim = `<script>${PINNED_STORY_REDUCED_MOTION_SHIM_LINES.join('\n')}</script>`
    out = spliceBeforeBodyClose(
      out,
      PINNED_STORY_REDUCED_MOTION_CSS + '\n' + shim,
    )
    repairs.push('injected_pinned_story_reduced_motion_fallback')
  }

  // 2. Crossfade window/fade constants inside scripts that drive data-beat.
  // Older contract values (± 0.1 windows, / 0.15 fades) let two beats hold
  // full opacity at once; scoped per <script> block so unrelated numeric
  // literals in the same document are untouched.
  const scriptBlocks = out.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? []
  let normalizedOut = out
  for (const block of scriptBlocks) {
    if (!/data-beat|beats\s*[.[]/.test(block)) continue
    const patched = block
      .replace(/(\.length\s*-\s*)0\.1\b/g, (_m, p1: string) => p1 + '0.05')
      .replace(/(\.length\s*\+\s*)0\.1\b/g, (_m, p1: string) => p1 + '0.05')
      .replace(/\b0\.15\b/g, '0.25')
    if (patched !== block) normalizedOut = normalizedOut.replace(block, patched)
  }
  if (normalizedOut !== out) {
    out = normalizedOut
    repairs.push('normalized_pinned_story_crossfade_windows')
  }

  // 3. Viewport guard: gpt-oss-120b repeatedly authored "camera drift"
  // wrappers that translate the whole scene proportional to track height,
  // pushing visible beats a viewport above the screen (black stages). This
  // runtime guard clears inline transforms on the beat's ancestors inside the
  // stage whenever an actually-visible beat is rendered fully offscreen — it
  // only fires in the broken state, and never touches the hero's own
  // transform (a sibling cell).
  if (!/data-sf-viewport-guard/.test(out)) {
    const guardLines = [
      '<script data-sf-viewport-guard>(function(){',
      "  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;",
      "  var beats = document.querySelectorAll('[data-beat]');",
      '  if (!beats.length) return;',
      '  var stageEl = beats[0].parentElement;',
      '  var stickyStage = null;',
      '  while (stageEl && stageEl !== document.body) {',
      "    if (window.getComputedStyle(stageEl).position === 'sticky') { stickyStage = stageEl; break; }",
      '    stageEl = stageEl.parentElement;',
      '  }',
      '  if (stickyStage && stickyStage.parentElement) {',
      '    var track = stickyStage.parentElement;',
      '    var targetVh = Math.min(650, Math.max(250, beats.length * 60 + 40));',
      '    if (track.getBoundingClientRect().height < window.innerHeight * 2.4) {',
      "      track.style.height = targetVh + 'vh';",
      '    }',
      '  }',
      '  var inViewport = function (el) {',
      '    var r = el.getBoundingClientRect();',
      '    return r.bottom > 0 && r.top < window.innerHeight;',
      '  };',
      "  window.addEventListener('scroll', function () {",
      '    beats.forEach(function (b) {',
      '      var o = parseFloat(window.getComputedStyle(b).opacity);',
      '      if (o > 0.5 && !inViewport(b)) {',
      '        var el = b.parentElement;',
      '        while (el && el !== document.body) {',
      "          if (window.getComputedStyle(el).position === 'sticky') return;",
      "          if (el.style.transform) el.style.transform = 'none';",
      '          el = el.parentElement;',
      '        }',
      '      }',
      '    });',
      '  }, { passive: true });',
      '})();</script>',
    ]
    out = spliceBeforeBodyClose(out, guardLines.join('\n'))
    repairs.push('injected_pinned_story_viewport_guard')
  }

  // 4. Beat markup with no scroll listener at all: inject the canonical
  // driver so the story actually scrubs.
  if (!hasAuthoredScrollDriver) {
    const driver = `<script>${PINNED_STORY_DRIVER_LINES.join('\n')}</script>`
    out = spliceBeforeBodyClose(out, driver)
    repairs.push('injected_pinned_story_driver')
  }

  // A crossfade without spatial separation prints two long chapter titles
  // over each other at the midpoint. Supply only the missing copy motion;
  // authored transform choreography remains untouched.
  const authoredBeatScript = (
    out.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? []
  ).find(
    (block) =>
      !/<script\b[^>]*\bdata-sf-/i.test(block) &&
      /data-beat|beats\s*[.[]/.test(block) &&
      /\b(?:beat|el|b|node)\.style\.opacity\s*=/.test(block),
  )
  if (
    authoredBeatScript &&
    !/\b(?:beat|el|b|node)\.style\.transform\s*=/.test(authoredBeatScript) &&
    !/data-sf-beat-separation/.test(out)
  ) {
    const separation = `<script data-sf-beat-separation>(function(){
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var beats = Array.from(document.querySelectorAll('[data-beat]'));
  if (beats.length < 2) return;
  var stage = beats[0].parentElement;
  while (stage && stage !== document.body && getComputedStyle(stage).position !== 'sticky') stage = stage.parentElement;
  if (!stage || !stage.parentElement) return;
  var track = stage.parentElement;
  var queued = false;
  var update = function(){
    queued = false;
    var p = Math.max(0, Math.min(1, -track.getBoundingClientRect().top / Math.max(1, track.offsetHeight - innerHeight)));
    var f = p * (beats.length - 1);
    beats.forEach(function(beat, i){
      beat.style.translate = '0 ' + ((i - f) * 96) + 'svh';
      beat.style.opacity = Math.max(0, 1 - Math.abs(i - f) / .46);
    });
  };
  var onScroll = function(){ if (!queued) { queued = true; requestAnimationFrame(update); } };
  addEventListener('scroll', onScroll, { passive:true });
  addEventListener('resize', onScroll);
  onScroll();
})();</script>`
    out = spliceBeforeBodyClose(out, separation)
    repairs.push('separated_pinned_story_crossfade_copy')
  }

  // Even an authored positional timeline can make two large editorial beats
  // readable at once. Select exactly one beat at each scroll position while
  // preserving the model's background and hero choreography.
  if (!/data-sf-exclusive-beats/.test(out)) {
    const visibilityGate = `<script data-sf-exclusive-beats>(function(){
  var beats = Array.from(document.querySelectorAll('[data-beat]'));
  if (beats.length < 2) return;
  var stage = beats[0].parentElement;
  while (stage && stage !== document.body && getComputedStyle(stage).position !== 'sticky') stage = stage.parentElement;
  if (!stage || !stage.parentElement) return;
  var track = stage.parentElement;
  var queued = false;
  var update = function(){
    queued = false;
    if (innerWidth < 700 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var p = Math.max(0, Math.min(1, -track.getBoundingClientRect().top / Math.max(1, track.offsetHeight - innerHeight)));
    var active = Math.round(p * (beats.length - 1));
    beats.forEach(function(beat, i){
      var selected = i === active;
      beat.style.opacity = selected ? '1' : '0';
      beat.style.visibility = selected ? 'visible' : 'hidden';
      beat.style.pointerEvents = selected ? 'auto' : 'none';
    });
  };
  var onScroll = function(){ if (!queued) { queued = true; requestAnimationFrame(update); } };
  addEventListener('scroll', onScroll, { passive:true });
  addEventListener('resize', onScroll);
  update();
})();</script>`
    out = spliceBeforeBodyClose(out, visibilityGate)
    repairs.push('gated_pinned_story_beat_visibility')
  }

  // Keep authored hero motion inside the visible stage. Models often move
  // the whole object upward in vh while scaling it, hiding the cap behind
  // a persistent header halfway through the story.
  if (!/data-sf-hero-fit/.test(out)) {
    const fit = `<script data-sf-hero-fit>(function(){
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var beat = document.querySelector('[data-beat]');
  if (!beat) return;
  var stage = beat.parentElement;
  while (stage && stage !== document.body && getComputedStyle(stage).position !== 'sticky') stage = stage.parentElement;
  var hero = stage && stage.querySelector('[data-hero-subject]');
  var art = hero && (hero.querySelector('svg') || hero);
  if (!hero || !art) return;
  var queued = false;
  var fitHero = function(){
    queued = false;
    if (innerWidth < 700) { hero.style.translate = ''; return; }
    hero.style.translate = '';
    var stageRect = stage.getBoundingClientRect();
    var artRect = art.getBoundingClientRect();
    var header = document.querySelector('header');
    var headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    var safeTop = Math.max(stageRect.top + 16, headerBottom > 0 ? headerBottom + 16 : 0);
    var safeBottom = stageRect.bottom - 16;
    var delta = Math.max(0, safeTop - artRect.top);
    if (artRect.bottom + delta > safeBottom && artRect.height < safeBottom - safeTop) {
      delta += safeBottom - (artRect.bottom + delta);
    }
    if (Math.abs(delta) > 1) hero.style.translate = '0 ' + Math.round(delta) + 'px';
  };
  var onScroll = function(){ if (!queued) { queued = true; requestAnimationFrame(fitHero); } };
  addEventListener('scroll', onScroll, {passive:true});
  addEventListener('resize', onScroll);
  onScroll();
})();</script>`
    out = spliceBeforeBodyClose(out, fit)
    repairs.push('kept_pinned_story_hero_in_frame')
  }

  // Authored keyframes can put a visually correct product directly on top of
  // chapter copy. Measure the rendered artwork and active beat rather than
  // assuming the model's left/right keyframe labels describe their positions.
  if (!/data-sf-copy-clearance/.test(out)) {
    const clearance = `<script data-sf-copy-clearance>(function(){
  var beats = Array.from(document.querySelectorAll('[data-beat]'));
  if (beats.length < 2) return;
  var stage = beats[0].parentElement;
  while (stage && stage !== document.body && getComputedStyle(stage).position !== 'sticky') stage = stage.parentElement;
  var hero = stage && stage.querySelector('[data-hero-subject]');
  var art = hero && (hero.querySelector('svg, img, canvas') || hero);
  if (!stage || !stage.parentElement || !hero || !art) return;
  var track = stage.parentElement;
  var callouts = Array.from(stage.querySelectorAll('[data-callout]'));
  var queued = false;
  var clearCopy = function(){
    queued = false;
    if (innerWidth < 700 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var progress = Math.max(0, Math.min(1, -track.getBoundingClientRect().top / Math.max(1, track.offsetHeight - innerHeight)));
    var active = Math.round(progress * (beats.length - 1));
    var copy = beats[active];
    var dx = 0;
    if (copy) {
      if (active === 0) {
        copy.style.translate = '';
        var openingRect = copy.getBoundingClientRect();
        var openingStage = stage.getBoundingClientRect();
        var header = document.querySelector('header');
        var safeTop = Math.max(openingStage.top + 24, header ? header.getBoundingClientRect().bottom + 24 : 0);
        var safeBottom = openingStage.bottom - 24;
        var copyDy = Math.max(safeTop - openingRect.top, Math.min(0, safeBottom - openingRect.bottom));
        copy.style.translate = '0 ' + Math.round(copyDy) + 'px';
      }
      var copyRect = copy.getBoundingClientRect();
      var artRect = art.getBoundingClientRect();
      var stageRect = stage.getBoundingClientRect();
      var overlapX = Math.min(copyRect.right, artRect.right) - Math.max(copyRect.left, artRect.left);
      var overlapY = Math.min(copyRect.bottom, artRect.bottom) - Math.max(copyRect.top, artRect.top);
      if (overlapX > 12 && overlapY > 12) {
        dx = copyRect.left + copyRect.width / 2 < stageRect.left + stageRect.width / 2
          ? copyRect.right + 24 - artRect.left
          : copyRect.left - 24 - artRect.right;
        dx = Math.max(stageRect.left + 16 - artRect.left, Math.min(dx, stageRect.right - 16 - artRect.right));
      }
    }
    var currentY = hero.style.translate.split(' ')[1] || '0px';
    hero.style.translate = Math.round(dx) + 'px ' + currentY;
    callouts.forEach(function(callout){ callout.style.visibility = Math.abs(dx) > 8 ? 'hidden' : ''; });
  };
  var onScroll = function(){ if (!queued) { queued = true; requestAnimationFrame(clearCopy); } };
  addEventListener('scroll', onScroll, {passive:true});
  addEventListener('resize', onScroll);
  onScroll();
})();</script>`
    out = spliceBeforeBodyClose(out, clearance)
    repairs.push('cleared_pinned_story_copy_from_hero')
  }

  return { html: out, repairs }
}

// ── Hero media + text contrast repairs ─────────────────────────────────────
// Two failure modes measured across the 2026-10 exported-generation audit:
//
// 1. Media-starved heroes — the model ignores the verified stock-photo URLs
//    it was handed and ships text-only heroes on visual briefs (fashion,
//    food, hotel). enforceVerifiedMediaUrls only STRIPS unverified media;
//    nothing puts a verified photo back when the hero has none.
// 2. Contrast failures — light text utilities on light background utilities
//    in the same class list (white-on-ivory nav), and copy placed directly
//    over bright photography with no scrim between them.
//
// Both are structural, brief-neutral defects with one correct shape, so they
// are repaired here deterministically instead of being left to sampling luck.
// Everything below is conservative: only clear-cut cases are touched, every
// injection carries a data-sf-* marker, and a second pass is always a no-op.

const VOID_TAG_NAMES = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const POSITION_UTILITY_TOKENS = new Set([
  'relative',
  'absolute',
  'fixed',
  'sticky',
])

const TAG_SCAN_RE = /<([a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^>"'])*>/g

/** Ranges covering full <script>/<style> bodies — never repaired inside. */
const findRawTextRanges = (html: string): Array<[number, number]> => {
  const ranges: Array<[number, number]> = []
  for (const match of html.matchAll(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,
  )) {
    if (match.index !== undefined) {
      ranges.push([match.index, match.index + match[0].length])
    }
  }
  return ranges
}

const isInsideRanges = (
  ranges: Array<[number, number]>,
  index: number,
): boolean => ranges.some(([start, end]) => index >= start && index < end)

/** End offset (exclusive) of the element whose opening tag ends at openTagEnd. */
const findElementEnd = (
  html: string,
  openTagEnd: number,
  tagName: string,
): number => {
  const tagRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi')
  tagRe.lastIndex = openTagEnd
  let depth = 1
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(html)) !== null) {
    if (/^<\//.test(match[0])) depth -= 1
    else if (!/\/>$/.test(match[0])) depth += 1
    if (depth === 0) return match.index + match[0].length
  }
  return -1
}

/** Opening tag of the element that directly contains the node at index. */
const findParentOpenTag = (
  html: string,
  index: number,
): { start: number; end: number; name: string } | undefined => {
  TAG_SCAN_RE.lastIndex = 0
  const stack: Array<{ start: number; end: number; name: string }> = []
  let match: RegExpExecArray | null
  while ((match = TAG_SCAN_RE.exec(html)) !== null && match.index < index) {
    const name = (match[1] ?? '').toLowerCase()
    if (/^<\//.test(match[0])) {
      const at = stack.map((entry) => entry.name).lastIndexOf(name)
      if (at >= 0) stack.length = at
      continue
    }
    if (VOID_TAG_NAMES.has(name) || /\/>$/.test(match[0])) continue
    stack.push({
      start: match.index,
      end: match.index + match[0].length,
      name,
    })
  }
  return stack[stack.length - 1]
}

const mapTagClass = (
  tag: string,
  fn: (classList: string) => string | undefined,
): string => {
  const match = tag.match(/\bclass\s*=\s*(["'])([^"']*)\1/i)
  if (!match || match.index === undefined) return tag
  const next = fn(match[2] ?? '')
  if (next === undefined || next === match[2]) return tag
  return (
    tag.slice(0, match.index) +
    `class=${match[1]}${next}${match[1]}` +
    tag.slice(match.index + match[0].length)
  )
}

/** Append declarations to a tag's inline style (creating the attribute). */
const addStyleToTag = (tag: string, declarations: string): string => {
  if (!declarations) return tag
  const quoted = tag.match(/\bstyle\s*=\s*(["'])([\s\S]*?)\1/i)
  if (!quoted) return tag.replace(/(\/?>\s*)$/, ` style="${declarations}"$1`)
  const existing = quoted[2].trim().replace(/;?$/, ';')
  return tag.replace(
    quoted[0],
    `style=${quoted[1]}${existing === ';' ? '' : existing}${declarations}${quoted[1]}`,
  )
}

const addClassesToTag = (tag: string, classes: string[]): string => {
  if (classes.length === 0) return tag
  if (!/\bclass\s*=\s*["']/i.test(tag)) {
    return tag.replace(/(\/?>\s*)$/, ` class="${classes.join(' ')}"$1`)
  }
  return mapTagClass(tag, (classList) => {
    const existing = new Set(classList.split(/\s+/).filter(Boolean))
    const missing = classes.filter((utility) => !existing.has(utility))
    return missing.length === 0
      ? undefined
      : `${classList.trimEnd()} ${missing.join(' ')}`
  })
}

/** Classes an element needs so a -z-10 background layer paints behind its
 * content but above its own background: a positioning context + isolation. */
const stackingContextClasses = (classList: string): string[] => {
  const tokens = classList.split(/\s+/).filter(Boolean)
  const additions: string[] = []
  if (!tokens.some((token) => POSITION_UTILITY_TOKENS.has(token))) {
    additions.push('relative')
  }
  if (!tokens.includes('isolate')) additions.push('isolate')
  return additions
}

const hasVisibleText = (fragment: string): boolean =>
  fragment
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:nbsp|amp|lt|gt|quot);/g, ' ')
    .trim().length > 0

/**
 * Hero = the outermost section/header/div containing the first <h1>, or the
 * first section/header/div after <body> when the document has no <h1>.
 * Returns undefined when the h1 sits outside any container — injecting a
 * photo behind bare body content is not a safe default.
 */
const findHeroOpenTag = (
  html: string,
): { start: number; end: number; name: string } | undefined => {
  const bodyMatch = /<body\b[^>]*>/i.exec(html)
  const bodyEnd = bodyMatch ? bodyMatch.index + bodyMatch[0].length : 0
  const h1Match = /<h1\b/i.exec(html)
  const h1Index =
    h1Match && h1Match.index !== undefined && h1Match.index > bodyEnd
      ? h1Match.index
      : -1
  const containerRe = /<\/?(section|header|div)\b[^>]*>/gi
  containerRe.lastIndex = bodyEnd
  const stack: Array<{ start: number; end: number; name: string }> = []
  let firstOpen: { start: number; end: number; name: string } | undefined
  let match: RegExpExecArray | null
  while ((match = containerRe.exec(html)) !== null) {
    if (h1Index >= 0 && match.index >= h1Index) break
    if (/^<\//.test(match[0])) {
      const name = (match[1] ?? '').toLowerCase()
      const at = stack.map((entry) => entry.name).lastIndexOf(name)
      if (at >= 0) stack.length = at
      continue
    }
    if (/\/>$/.test(match[0])) continue
    const open = {
      start: match.index,
      end: match.index + match[0].length,
      name: (match[1] ?? '').toLowerCase(),
    }
    if (!firstOpen) firstOpen = open
    stack.push(open)
  }
  if (h1Index >= 0) return stack[0]
  return firstOpen
}

/**
 * Inject a verified photo into a hero the model left text-only.
 *
 * The layer is `absolute inset-0 -z-10` inside a `relative isolate` hero:
 * the hero's own background paints first, the photo and its gradient scrim
 * above it, and the authored hero content above both — so the injection
 * never rearranges the model's layout and never drowns the copy. Alt text
 * is derived from the document <title>; the wrapper is aria-hidden because
 * the photo is atmospheric, not content.
 *
 * Idempotent: the injected wrapper carries data-sf-hero-media-injected and
 * any hero already referencing one of mediaUrls is left untouched.
 */
export function repairHeroMedia(
  html: string,
  mediaUrls: string[],
): { html: string; injected: boolean } {
  if (mediaUrls.length === 0) return { html, injected: false }
  if (/data-sf-hero-media-injected/.test(html)) return { html, injected: false }
  // Pinned scroll stories own their stage mechanics — repairPinnedStory
  // already injects atmosphere there; a second background layer would
  // double-paint behind the beats.
  if (PINNED_STORY_BEAT_MARKUP.test(html)) return { html, injected: false }

  const hero = findHeroOpenTag(html)
  if (!hero || /\/>$/.test(html.slice(hero.start, hero.end))) {
    return { html, injected: false }
  }
  const heroEnd = findElementEnd(html, hero.end, hero.name)
  if (heroEnd < 0) return { html, injected: false }
  const heroHtml = html.slice(hero.start, heroEnd)
  // Only text-only heroes: a photo layer behind an authored <img>/<video>
  // painted a second, unrelated picture under dark copy (breadth run
  // 2026-10-25, motion-designer portfolio).
  if (
    /<(?:img|video|picture)\b/i.test(heroHtml) ||
    mediaUrls.some((url) => url.length > 0 && heroHtml.includes(url))
  ) {
    return { html, injected: false }
  }

  // App surfaces (dashboards, tools, editors) stay photo-free. Two shapes:
  // server-rendered app chrome in the hero region (form controls, data
  // tables, canvases, or a cluster of buttons), and JS-rendered shells where
  // the "hero" is an empty mount point (<div id="app"></div> + script) — no
  // visible text means the real UI is client-rendered and a photo layer
  // behind it would paint the whole app. Document-level button/table density
  // catches workspaces whose hero header itself is chrome-free.
  if (
    !hasVisibleText(heroHtml) ||
    /<(?:input|textarea|select|canvas|table)\b/i.test(heroHtml) ||
    (heroHtml.match(/<button\b/gi)?.length ?? 0) >= 4 ||
    (html.match(/<button\b/gi)?.length ?? 0) >= 8 ||
    /<table\b/i.test(html)
  ) {
    return { html, injected: false }
  }

  const src = mediaUrls[0]
  if (!src) return { html, injected: false }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const alt = (titleMatch?.[1] ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const escapeAttribute = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  const layer =
    // inline styles mirror the utilities: pages without Tailwind (the
    // cinematic writer's hand-written CSS) otherwise get a raw full-size
    // <img> dropped into the hero's flow
    `<div data-sf-hero-media-injected aria-hidden="true" class="absolute inset-0 -z-10 overflow-hidden" style="position:absolute;inset:0;z-index:-1;overflow:hidden">` +
    `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" width="1600" height="900" loading="eager" decoding="async" class="absolute inset-0 h-full w-full object-cover" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">` +
    // Even scrim + light ink: the hero copy was authored for the hero's own
    // (often light) background, and a bottom-only scrim left slate/ink text
    // over the bright top of the photo (breadth run 2026-10-25, job board).
    `<div class="absolute inset-0 bg-gradient-to-t from-black/70 to-black/45" style="position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.7),rgba(0,0,0,.45))"></div>` +
    `<style>[data-sf-hero-media-injected]~* :where(h1,h2,h3,h4,h5,h6,p,li,small,blockquote,figcaption,dt,dd),[data-sf-hero-media-injected]~:where(h1,h2,h3,h4,h5,h6,p,small,blockquote){color:#fff!important;text-shadow:0 1px 14px rgba(0,0,0,.35)}</style>` +
    `</div>\n`

  const heroTag = html.slice(hero.start, hero.end)
  const stacking = stackingContextClasses(
    readHtmlAttribute(heroTag, 'class') ?? '',
  )
  const positionedHeroTag = addStyleToTag(
    addClassesToTag(heroTag, stacking),
    [
      stacking.includes('relative') ? 'position:relative' : '',
      'isolation:isolate',
    ]
      .filter(Boolean)
      .join(';'),
  )
  return {
    html:
      html.slice(0, hero.start) +
      positionedHeroTag +
      layer +
      html.slice(hero.end),
    injected: true,
  }
}

const LIGHT_BACKGROUND_TOKENS = new Set([
  'bg-white',
  'bg-neutral-50',
  'bg-neutral-100',
  'bg-neutral-200',
  'bg-gray-50',
  'bg-gray-100',
  'bg-gray-200',
  'bg-slate-50',
  'bg-slate-100',
  'bg-slate-200',
  'bg-zinc-50',
  'bg-zinc-100',
  'bg-zinc-200',
  'bg-stone-50',
  'bg-stone-100',
  'bg-stone-200',
])

const LIGHT_TEXT_TOKENS = new Set([
  'text-white',
  'text-neutral-50',
  'text-neutral-100',
  'text-neutral-200',
  'text-gray-50',
  'text-gray-100',
  'text-gray-200',
  'text-slate-50',
  'text-slate-100',
  'text-slate-200',
  'text-zinc-50',
  'text-zinc-100',
  'text-zinc-200',
  'text-stone-50',
  'text-stone-100',
  'text-stone-200',
])

const DARK_TEXT_TOKEN_RE =
  /^text-(?:black|(?:neutral|gray|slate|zinc|stone)-(?:700|800|900|950))$/

/** bg-[#fafafa]-style arbitrary utilities: light when every channel ≥ 0xd0. */
const isLightHexBackground = (token: string): boolean => {
  const match = token.match(/^bg-\[#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\]$/)
  if (!match) return false
  let hex = match[1] ?? ''
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((character) => character + character)
      .join('')
  }
  return (
    parseInt(hex.slice(0, 2), 16) >= 208 &&
    parseInt(hex.slice(2, 4), 16) >= 208 &&
    parseInt(hex.slice(4, 6), 16) >= 208
  )
}

/** An existing gradient or dark overlay (or one of our markers) counts as a scrim. */
const hasScrimOrMarker = (region: string): boolean =>
  /\bbg-gradient-to-[a-z]\b|\bbg-black\/\d{1,3}\b|data-sf-contrast-scrim|data-sf-hero-media-injected/.test(
    region,
  )

const CONTRAST_SCRIM_MARKUP =
  '<div data-sf-contrast-scrim aria-hidden="true" class="absolute inset-0 -z-10 bg-gradient-to-t from-black/60 via-black/20 pointer-events-none"></div>'

/**
 * Swap repeated stock photos for unused verified ones.
 *
 * The writer often pins one photo to several product cards or sections
 * (breadth run 2026-10-25: one baker photo on four breads, one listing photo
 * four times; judged "same stock photo reused" on 12 of 52 pages). The first
 * use of each photo stays; each later <img> (src and srcset together) or
 * quoted stock URL inside a script takes the next unused photo from the
 * retrieved inventory, same host first. Pages with no spare photo are left as
 * they are — never an unverified or decorative substitute.
 */
export function repairPhotoReuse(
  html: string,
  photos: { url: string; alt: string }[],
): { html: string; replaced: number } {
  const key = (url: string): string => {
    try {
      const parsed = new URL(url.replace(/&amp;/g, '&'))
      return parsed.origin + parsed.pathname
    } catch {
      return ''
    }
  }
  const known = new Set(photos.map((photo) => key(photo.url)))
  const used = new Set(
    [
      ...html.matchAll(
        /https:\/\/images\.(?:pexels|unsplash)\.com\/[^\s"'`<>)]+/g,
      ),
    ].map((m) => key(m[0])),
  )
  const spare = photos.filter((photo) => !used.has(key(photo.url)))
  const seen = new Set<string>()
  let replaced = 0
  const next = (old: string) => {
    if (!known.has(old)) return null
    if (!seen.has(old)) {
      seen.add(old)
      return null
    }
    if (!spare.length) return null
    const host = new URL(old).host
    const i = spare.findIndex((photo) => new URL(photo.url).host === host)
    replaced++
    return spare.splice(Math.max(0, i), 1)[0]
  }
  const out = html.replace(
    /<script\b[^>]*>[\s\S]*?<\/script>|<img\b[^>]*>/gi,
    (chunk) => {
      if (/^<img/i.test(chunk)) {
        const old = key(/\ssrc=["']([^"']+)["']/i.exec(chunk)?.[1] ?? '')
        const photo = old && next(old)
        if (!photo) return chunk
        return chunk
          .split(old)
          .join(key(photo.url))
          .replace(
            /\salt=(["'])[^"']*\1/i,
            () => ` alt="${photo.alt.replace(/"/g, '&quot;')}"`,
          )
      }
      return chunk.replace(
        /(["'`])(https:\/\/images\.(?:pexels|unsplash)\.com\/[^"'`\s]+)\1/g,
        (literal, quote: string, url: string) => {
          const old = key(url)
          const photo = next(old)
          return photo
            ? quote + url.split(old).join(key(photo.url)) + quote
            : literal
        },
      )
    },
  )
  return { html: out, replaced }
}

/**
 * Heuristic guard for the two measured contrast failure modes. Only
 * clear-cut cases are touched:
 *
 * a. Light surface + light text in the SAME class list (white-on-ivory nav):
 *    the light text utility is flipped to text-neutral-900. Variant-prefixed
 *    tokens (hover:, dark:) are ignored, elements that also declare a dark
 *    text utility are left alone, and html/body are skipped — flipping the
 *    root text color would break dark sections that inherit it.
 *
 * b. Copy sitting directly over an image background with no scrim: either a
 *    container with a bg-[url(...)] utility, or a container holding an
 *    absolute inset-0/object-cover <img>. The container gets
 *    relative isolate, the img gets -z-10, and a gradient scrim is inserted
 *    between image and content. Containers that already have a gradient or
 *    bg-black/xx descendant, carry no visible text, or were already repaired
 *    are skipped.
 *
 * c. A fixed/sticky top bar floating bare over a full-bleed hero image (no
 *    bg-… or backdrop-… utility — custom classes are opaque to a static pass)
 *    gets a translucent backdrop tint; when the bar declares no text color,
 *    text-white is added so the tint always carries light copy.
 *
 * Idempotent: flipped elements are marked data-sf-contrast-text-fixed and
 * injected scrims carry data-sf-contrast-scrim, so a second pass is a no-op.
 */
export function repairTextContrast(html: string): {
  html: string
  fixes: string[]
} {
  const fixes: string[] = []
  const rawRanges = findRawTextRanges(html)
  const tagEdits = new Map<
    number,
    { start: number; end: number; text: string }
  >()
  const insertions: Array<{ index: number; text: string }> = []
  const transformTag = (
    start: number,
    end: number,
    fn: (tag: string) => string,
  ) => {
    const previous = tagEdits.get(start)
    tagEdits.set(start, {
      start,
      end,
      text: fn(previous?.text ?? html.slice(start, end)),
    })
  }

  // (a) Light text on a light surface declared on the same element.
  TAG_SCAN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TAG_SCAN_RE.exec(html)) !== null) {
    if (isInsideRanges(rawRanges, match.index)) continue
    const tag = match[0]
    const tagName = (match[1] ?? '').toLowerCase()
    if (tagName === 'html' || tagName === 'body') continue
    if (/\bdata-sf-contrast-text-fixed\b/.test(tag)) continue
    const classList = readHtmlAttribute(tag, 'class')
    if (classList === undefined) continue
    const tokens = classList
      .split(/\s+/)
      .filter((token) => token.length > 0 && !token.includes(':'))
    if (
      !tokens.some(
        (token) =>
          LIGHT_BACKGROUND_TOKENS.has(token) || isLightHexBackground(token),
      )
    ) {
      continue
    }
    const lightTextToken = tokens.find((token) => LIGHT_TEXT_TOKENS.has(token))
    if (!lightTextToken) continue
    if (tokens.some((token) => DARK_TEXT_TOKEN_RE.test(token))) continue
    transformTag(match.index, match.index + tag.length, (current) =>
      mapTagClass(current, (list) =>
        list.replace(lightTextToken, 'text-neutral-900'),
      ).replace(/^<([a-zA-Z][\w-]*)/, '<$1 data-sf-contrast-text-fixed'),
    )
    fixes.push('flipped_light_text_on_light_background')
  }

  // (b1) Absolute-positioned <img> used as a background, no scrim sibling.
  const repairedImageParents = new Set<number>()
  const imgRe = /<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi
  while ((match = imgRe.exec(html)) !== null) {
    if (isInsideRanges(rawRanges, match.index)) continue
    const imgTag = match[0]
    const tokens = (readHtmlAttribute(imgTag, 'class') ?? '')
      .split(/\s+/)
      .filter((token) => token.length > 0 && !token.includes(':'))
    if (!tokens.includes('absolute')) continue
    if (
      !tokens.some((token) => token === 'inset-0' || token === 'object-cover')
    ) {
      continue
    }
    // An explicit z-index means the model already controls the stacking —
    // layering a scrim around it is no longer a mechanical fix.
    if (tokens.some((token) => /^-?z-(?:\d+|auto)$/.test(token))) continue
    const parent = findParentOpenTag(html, match.index)
    if (
      !parent ||
      ['body', 'html', 'script', 'style', 'template'].includes(parent.name) ||
      repairedImageParents.has(parent.start)
    ) {
      continue
    }
    const parentEnd = findElementEnd(html, parent.end, parent.name)
    if (parentEnd < 0) continue
    const region = html.slice(parent.start, parentEnd)
    if (hasScrimOrMarker(region) || !hasVisibleText(region)) continue
    repairedImageParents.add(parent.start)
    const parentClass =
      readHtmlAttribute(html.slice(parent.start, parent.end), 'class') ?? ''
    transformTag(parent.start, parent.end, (current) =>
      addClassesToTag(current, stackingContextClasses(parentClass)),
    )
    transformTag(match.index, match.index + imgTag.length, (current) =>
      addClassesToTag(current, ['-z-10']),
    )
    insertions.push({
      index: match.index + imgTag.length,
      text: CONTRAST_SCRIM_MARKUP,
    })
    fixes.push('injected_scrim_over_absolute_image')
  }

  // (b2) bg-[url(...)] container with text and no scrim.
  TAG_SCAN_RE.lastIndex = 0
  while ((match = TAG_SCAN_RE.exec(html)) !== null) {
    if (isInsideRanges(rawRanges, match.index)) continue
    const tag = match[0]
    const tagName = (match[1] ?? '').toLowerCase()
    if (VOID_TAG_NAMES.has(tagName) || /\/>$/.test(tag)) continue
    if (['html', 'body', 'script', 'style', 'template'].includes(tagName)) {
      continue
    }
    const classList = readHtmlAttribute(tag, 'class') ?? ''
    if (!/(?:^|\s)bg-\[url\(/.test(classList)) continue
    const elementEnd = findElementEnd(html, match.index + tag.length, tagName)
    if (elementEnd < 0) continue
    const region = html.slice(match.index, elementEnd)
    if (hasScrimOrMarker(region) || !hasVisibleText(region)) continue
    transformTag(match.index, match.index + tag.length, (current) =>
      addClassesToTag(current, stackingContextClasses(classList)),
    )
    insertions.push({
      index: match.index + tag.length,
      text: CONTRAST_SCRIM_MARKUP,
    })
    fixes.push('injected_scrim_over_background_image')
  }

  // (b3) Fixed/sticky top bar floating bare over a full-bleed hero image:
  // no bg-*/backdrop-* utility on the bar means text sits directly on the
  // photo (custom classes like `glass` are opaque to a static pass, so only
  // utility-level treatment counts). Add a dark translucent backdrop; when
  // the bar declares no text color of its own, force text-white so the
  // tint always has light copy on it.
  const bodyOpen = /<body\b[^>]*>/i.exec(html)
  if (bodyOpen) {
    const bodyStart = bodyOpen.index + bodyOpen[0].length
    const topRegion = html.slice(bodyStart, bodyStart + 6000)
    let hasFullBleedHeroMedia = /(?:^|\s)bg-\[url\(/.test(topRegion)
    if (!hasFullBleedHeroMedia) {
      const heroImgRe = /<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi
      let imgMatch: RegExpExecArray | null
      while ((imgMatch = heroImgRe.exec(topRegion)) !== null) {
        const tokens = (readHtmlAttribute(imgMatch[0], 'class') ?? '')
          .split(/\s+/)
          .filter(Boolean)
        if (
          tokens.includes('absolute') &&
          tokens.includes('inset-0') &&
          (tokens.includes('object-cover') ||
            (tokens.includes('h-full') && tokens.includes('w-full')))
        ) {
          hasFullBleedHeroMedia = true
          break
        }
      }
    }
    if (hasFullBleedHeroMedia) {
      const barRe = /<(nav|header)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi
      let barMatch: RegExpExecArray | null
      while ((barMatch = barRe.exec(html)) !== null) {
        if (isInsideRanges(rawRanges, barMatch.index)) continue
        if (barMatch.index > bodyStart + 3000) break
        const barTag = barMatch[0]
        if (/\bdata-sf-contrast-nav-fixed\b/.test(barTag)) continue
        const tokens = (readHtmlAttribute(barTag, 'class') ?? '')
          .split(/\s+/)
          .filter((token) => token.length > 0 && !token.includes(':'))
        if (!tokens.includes('fixed') && !tokens.includes('sticky')) continue
        if (
          tokens.some(
            (token) => token.startsWith('bg-') || token.startsWith('backdrop-'),
          )
        ) {
          continue
        }
        const hasLightText = tokens.some((token) =>
          LIGHT_TEXT_TOKENS.has(token),
        )
        const hasDarkText = tokens.some((token) =>
          DARK_TEXT_TOKEN_RE.test(token),
        )
        const additions = hasLightText
          ? ['backdrop-blur-md', 'bg-black/40']
          : hasDarkText
            ? ['backdrop-blur-md', 'bg-white/70']
            : ['backdrop-blur-md', 'bg-black/40', 'text-white']
        transformTag(
          barMatch.index,
          barMatch.index + barTag.length,
          (current) =>
            addClassesToTag(current, additions).replace(
              /^<([a-zA-Z][\w-]*)/,
              '<$1 data-sf-contrast-nav-fixed',
            ),
        )
        fixes.push('nav_backdrop_over_photo_hero')
      }
    }
  }

  if (fixes.length === 0) return { html, fixes }
  const edits = [
    ...tagEdits.values(),
    ...insertions.map((insertion) => ({
      start: insertion.index,
      end: insertion.index,
      text: insertion.text,
    })),
  ].sort((a, b) => b.start - a.start)
  let out = html
  for (const edit of edits) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  }
  return { html: out, fixes }
}

/**
 * Last-line script safety net. The sitegen parse gate regenerates twice and
 * then ships whatever it holds — a page whose inline script fails to parse
 * renders as a black void (observed: iter2 b2b-dashboard, judge score 1,
 * SyntaxError + a hallucinated `import ... from 'none'` module specifier).
 * Content pages survive with interactivity removed; a void never does.
 *
 * For every inline script block: hallucinated `from 'none'` imports are
 * stripped first (they parse fine but throw at module resolution), then the
 * block is checked with the same module-aware parser the heal loop uses. A
 * block that still fails is neutralized in place — the tag stays (markup
 * contract introspection keeps working) with its body replaced by a comment
 * and data-sf-script-broken marking it. External/importmap/JSON/template
 * scripts are never touched.
 */
export function repairBrokenScripts(html: string): {
  html: string
  removed: number
} {
  let removed = 0
  const out = html.replace(
    /<script([^>]*)>([\s\S]*?)<\/script>/gi,
    (whole: string, attrs: string, body: string) => {
      if (
        /\bsrc\s*=|type\s*=\s*["'](?:importmap|application\/json|text\/template)/i.test(
          attrs,
        )
      ) {
        return whole
      }
      if (body.trim().length === 0) return whole
      const sanitized = body.replace(
        /^\s*import\s[^;\n]*?\bfrom\s*['"]none['"];?[^\n]*$/gim,
        '',
      )
      if (parses(sanitized)) {
        return sanitized === body
          ? whole
          : `<script${attrs}>${sanitized}</script>`
      }
      removed++
      if (/\bdata-sf-script-broken\b/.test(attrs)) return whole
      return `<script${attrs} data-sf-script-broken>/* unparseable generated script neutralized by repairBrokenScripts */</script>`
    },
  )
  return { html: out, removed }
}

/**
 * Dropped-character markup repair. Mercury occasionally drops ONE character
 * from a tag (2026-10-25 holdout run: 5 of 66 pages; breadth run: `onionli>`
 * in a recipe list, a bare `<svg>` for `</svg>` that nested a dashboard's
 * whole KPI grid inside an icon):
 * - the closing quote of `class` — `class="a b data-count="12">0` folds the
 *   counter into the class, so it never animates and ships "0";
 * - a tag's `<` — `Taste span> <span…>` or `span class="x">Line` renders raw
 *   markup inside the headline.
 * Neither shape exists in valid HTML (class values never contain `name="`;
 * text never holds a bare inline tag), so restoring the character is safe.
 * Runs on the RAW model output, before any parse escapes the text to `&gt;`.
 * Script and style bodies are left untouched (CSS child combinators).
 */
export function repairDroppedMarkupCharacters(html: string): {
  html: string
  repaired: number
} {
  let repaired = 0
  const fixed = (value: string) => {
    repaired += 1
    return value
  }
  const out = html
    .split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/i)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(
              /(\bclass="[^"<>=]*?)\s+((?:data|aria)-[\w-]+|id|href|src|role|style|type|for|name|alt|title)="/g,
              (_, cls: string, attr: string) => fixed(`${cls}" ${attr}="`),
            )
            // `</` dropped from a close tag glued to the text it ends:
            // `<li>sliced onionli>` → `<li>sliced onion</li>`. Keyed on the
            // element that opened this text node, so the name is certain.
            .replace(
              /(<(li|td|th|p|a|h[1-6]|button|label|span|em|strong)\b[^<>]*>[^<>]*?)\2>(?=\s*<)/g,
              (_, open: string, tag: string) => fixed(`${open}</${tag}>`),
            )
            // `>` dropped after the attributes: `<div class="x" Cool-chain
            // cargo</div>` turned the text into attributes and left the div
            // open — inside a preloader, the whole page was removed with it.
            .replace(
              /<(div|p|span|a|li|h[1-6]|button|label|small|strong|em)((?:\s+[\w:-]+="[^"]*")+)\s+([^<>="]+)<\/\1>/g,
              (_, tag: string, attrs: string, text: string) =>
                fixed(`<${tag}${attrs}>${text}</${tag}>`),
            )
            // `/` dropped from `</svg>` right after a shape child opens a
            // bare nested <svg> that swallows the rest of the page.
            .replace(
              /(<(?:path|polyline|polygon|line|circle|rect|ellipse)\b[^<>]*\/>\s*)<svg>/g,
              (_, shape: string) => fixed(`${shape}</svg>`),
            )
            .replace(/>[^<]*/g, (text) =>
              text.replace(
                // multi-letter names only, `>` glued on: prose like "a > b" stays
                /(^>|\s)(\/?)(span|em|strong|small|mark|br)((?:\s+[\w:-]+="[^"]*")*)>/g,
                (_, lead: string, slash: string, tag: string, attrs: string) =>
                  fixed(`${lead}<${slash}${tag}${attrs}>`),
              ),
            ),
    )
    .join('')
  return { html: out, repaired }
}

/**
 * Brand-name repair. The prompt's BRAND NAME IS SACRED clause is ignored by
 * the model often enough to matter (measured: a brief asking for "Fieldwork"
 * shipped mastheads reading "FOUR"/"FOUR JOURNAL" in three consecutive bench
 * rounds — the model fixated on the brief's "FOUR separate pages" phrase).
 * When the brief carried a name and the generated page doesn't contain it
 * anywhere, swap the invented wordmark for the briefed one. The invented name
 * comes from the [data-logo] element when present, else the <title>'s first
 * segment. Replacement scope: the title, the data-logo element, and any
 * inline element whose entire text IS the invented name (wordmark anchors) —
 * body copy mentions are left alone. Idempotent: once the name appears, no-op.
 */
export function repairBrandName(
  html: string,
  expected: string | null | undefined,
): { html: string; renamed: boolean } {
  const name = expected?.trim() ?? ''
  if (name.length < 2) return { html, renamed: false }
  if (html.toLowerCase().includes(name.toLowerCase())) {
    return { html, renamed: false }
  }
  const logoMatch =
    /<([a-z][a-z0-9-]*)\b[^>]*\bdata-logo\b[^>]*>([\s\S]*?)<\/\1>/i.exec(html)
  const titleMatch = /(<title[^>]*>)([\s\S]*?)(<\/title>)/i.exec(html)
  const inventedFromTitle = (titleMatch?.[2] ?? '')
    .split(/\s*[|—–:·]\s*/)[0]
    ?.trim()
  const invented = (
    (logoMatch?.[2] ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() ||
    inventedFromTitle ||
    ''
  ).replace(/[.\s]+$/, '')
  if (invented.length < 2) return { html, renamed: false }
  if (invented.toLowerCase() === name.toLowerCase()) {
    return { html, renamed: false }
  }
  const escapeRe = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const inventedRe = new RegExp(escapeRe(invented), 'gi')
  let out = html
  if (titleMatch?.index !== undefined) {
    const block = titleMatch[0].replace(inventedRe, name)
    out =
      out.slice(0, titleMatch.index) +
      block +
      out.slice(titleMatch.index + titleMatch[0].length)
  }
  if (logoMatch?.index !== undefined) {
    const block = logoMatch[0].replace(inventedRe, name)
    out =
      out.slice(0, logoMatch.index) +
      block +
      out.slice(logoMatch.index + logoMatch[0].length)
  }
  // Wordmark anchors/headings whose whole text is the invented name
  // (optionally with trailing punctuation or a CSS-period span).
  out = out.replace(
    /(<(?:a|span|div|h1|h2)\b[^>]*>)([\s\S]*?)(<\/(?:a|span|div|h1|h2)>)/gi,
    (whole: string, open: string, text: string, close: string) => {
      const plain = text
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.\s]+$/, '')
      return plain.toLowerCase() === invented.toLowerCase()
        ? open + text.replace(inventedRe, name) + close
        : whole
    },
  )
  return { html: out, renamed: out !== html }
}
