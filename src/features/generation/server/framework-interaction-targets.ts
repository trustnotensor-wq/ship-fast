import { parse } from 'acorn'
import { parseHTML } from 'linkedom'

export type FrameworkTargetAudit = {
  html: string
  diagnostics: string[]
  resolved: Array<{
    attribute: string
    target: string
    kind: 'content' | 'route' | 'dialog'
  }>
}

const nodeRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const literal = (value: unknown): string | undefined => {
  const node = nodeRecord(value)
  return node?.type === 'Literal' && typeof node.value === 'string'
    ? node.value
    : undefined
}

const property = (value: unknown): string | undefined => {
  const node = nodeRecord(value)
  const key = nodeRecord(node?.property)
  return node?.computed
    ? literal(key)
    : typeof key?.name === 'string'
      ? key.name
      : undefined
}

/** Only explicit registrations count; an unrelated listener plus a selector does not. */
const authoredClickTargets = (document: Document): Set<Element> => {
  const targets = new Set<Element>()
  const select = (value: unknown): Element[] => {
    const call = nodeRecord(value)
    const callee = nodeRecord(call?.callee)
    if (
      call?.type !== 'CallExpression' ||
      nodeRecord(callee?.object)?.name !== 'document'
    )
      return []
    const name = property(callee)
    const argument = Array.isArray(call.arguments)
      ? literal(call.arguments[0])
      : undefined
    if (argument === undefined) return []
    if (name === 'getElementById') {
      const element = document.getElementById(argument)
      return element ? [element] : []
    }
    if (name === 'querySelector') {
      try {
        const element = document.querySelector(argument)
        return element ? [element] : []
      } catch {
        return []
      }
    }
    return []
  }
  const isFunction = (value: unknown): boolean =>
    ['FunctionExpression', 'ArrowFunctionExpression'].includes(
      String(nodeRecord(value)?.type),
    )
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    const node = nodeRecord(value)
    if (!node) return
    const callee = nodeRecord(node.callee)
    if (
      node.type === 'CallExpression' &&
      property(callee) === 'addEventListener' &&
      Array.isArray(node.arguments) &&
      literal(node.arguments[0]) === 'click' &&
      isFunction(node.arguments[1])
    ) {
      select(callee?.object).forEach((element) => targets.add(element))
    }
    const left = nodeRecord(node.left)
    if (
      node.type === 'AssignmentExpression' &&
      node.operator === '=' &&
      property(left) === 'onclick' &&
      isFunction(node.right)
    ) {
      select(left?.object).forEach((element) => targets.add(element))
    }
    if (
      node.type === 'CallExpression' &&
      callee?.name === '__sfBindStaticInline' &&
      Array.isArray(node.arguments) &&
      literal(node.arguments[1]) === 'click' &&
      isFunction(node.arguments[2])
    ) {
      const id = literal(node.arguments[0])
      document
        .querySelectorAll('[data-sf-inline-handler]')
        .forEach((element) => {
          if (element.getAttribute('data-sf-inline-handler') === id)
            targets.add(element)
        })
    }
    Object.values(node).forEach(visit)
  }
  for (const script of document.querySelectorAll('script:not([src])')) {
    if (
      script.closest('template') ||
      script.hasAttribute('data-ship-fast-interaction-runtime')
    )
      continue
    const type = (script.getAttribute('type') ?? '').trim().toLowerCase()
    if (
      type &&
      !['module', 'text/javascript', 'application/javascript'].includes(type)
    )
      continue
    try {
      visit(
        parse(script.textContent ?? '', {
          ecmaVersion: 'latest',
          sourceType: type === 'module' ? 'module' : 'script',
        }),
      )
    } catch {
      /* Syntax validation owns malformed scripts. */
    }
  }
  return targets
}

/** Audit explicit framework conventions; never infer business behavior from labels. */
export const auditFrameworkInteractionTargets = (
  html: string,
  options: { plannedRoutes?: readonly string[] } = {},
): FrameworkTargetAudit => {
  const { document } = parseHTML(html)
  document
    .querySelectorAll('[data-sf-authored-target-click]')
    .forEach((element) =>
      element.removeAttribute('data-sf-authored-target-click'),
    )
  const authored = authoredClickTargets(document)
  const diagnostics: string[] = []
  const resolved: FrameworkTargetAudit['resolved'] = []
  const hasContent = (element: Element): boolean => {
    if (
      element.closest('template') ||
      ['A', 'BUTTON', 'SCRIPT', 'STYLE'].includes(element.tagName)
    )
      return false
    const clone = element.cloneNode(true) as Element
    clone
      .querySelectorAll('script,style,template')
      .forEach((node) => node.remove())
    return Boolean(
      clone.textContent?.trim() ||
      clone.querySelector(
        'img[src],svg,canvas,video,audio,iframe,form,input,textarea,select,table',
      ),
    )
  }
  for (const control of document.querySelectorAll(
    '[data-nav],[data-dialog-open],[data-dialog-trigger]',
  )) {
    if (control.closest('template,[disabled],[inert],[aria-disabled="true"]'))
      continue
    if (control.hasAttribute('onclick') || authored.has(control)) {
      control.setAttribute('data-sf-authored-target-click', '')
      continue
    }
    const href = control.getAttribute('href')?.trim()
    if (href && href !== '#' && !/^javascript:/i.test(href)) continue
    const type = (control.getAttribute('type') ?? '').toLowerCase()
    const form =
      control.closest('form') ||
      (control.getAttribute('form')
        ? document.getElementById(control.getAttribute('form')!)
        : null)
    if (
      form?.tagName === 'FORM' &&
      ((control.tagName === 'BUTTON' && type !== 'button') ||
        (control.tagName === 'INPUT' &&
          ['submit', 'reset', 'image'].includes(type)))
    )
      continue
    for (const attribute of [
      'data-nav',
      'data-dialog-open',
      'data-dialog-trigger',
    ]) {
      if (!control.hasAttribute(attribute)) continue
      const target = control.getAttribute(attribute)?.trim() ?? ''
      if (attribute === 'data-nav') {
        const elements = [
          document.getElementById(target.replace(/^#/, '')),
          ...document.querySelectorAll('[data-page]'),
        ].filter(
          (node) =>
            node &&
            (node.id === target.replace(/^#/, '') ||
              node.getAttribute('data-page') === target),
        )
        if (
          target &&
          elements.some((element) => element && hasContent(element))
        ) {
          resolved.push({ attribute, target, kind: 'content' })
          continue
        }
        if (target && options.plannedRoutes?.includes(target)) {
          resolved.push({ attribute, target, kind: 'route' })
          continue
        }
      } else if (
        target &&
        document.getElementById(target)?.tagName === 'DIALOG'
      ) {
        resolved.push({ attribute, target, kind: 'dialog' })
        continue
      }
      diagnostics.push(
        `unresolved_runtime_target: ${attribute}=${JSON.stringify(target)}${control.id ? ` on #${control.id}` : ''}`,
      )
    }
  }
  return { html: document.toString(), diagnostics, resolved }
}
