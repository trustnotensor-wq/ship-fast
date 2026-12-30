import { parse } from 'acorn'
import { parseHTML } from 'linkedom'
import { auditFrameworkInteractionTargets } from '@/features/generation/server/framework-interaction-targets'

type Node = Record<string, unknown>
const node = (value: unknown): Node | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Node)
    : undefined
const literal = (value: unknown): string | undefined => {
  const item = node(value)
  return item?.type === 'Literal' && typeof item.value === 'string'
    ? item.value
    : undefined
}
const property = (value: unknown): string | undefined => {
  const item = node(value)
  return item?.computed
    ? literal(item.property)
    : typeof node(item?.property)?.name === 'string'
      ? String(node(item?.property)?.name)
      : undefined
}
const events = new Set([
  'click',
  'dblclick',
  'input',
  'change',
  'submit',
  'reset',
  'keydown',
  'keyup',
  'pointerdown',
  'pointerup',
  'touchstart',
  'touchend',
  'contextmenu',
  'dragstart',
  'dragover',
  'drop',
])
const active = (element: Element): boolean =>
  !element.closest(
    'template,[hidden],[inert],[disabled],[aria-disabled="true"]',
  )
const meaningfulBody = (value: unknown): boolean => {
  const item = node(value)
  if (!item) return false
  if (item.type !== 'BlockStatement' && item.type !== 'Program')
    return !['Literal', 'Identifier'].includes(String(item.type))
  return (
    Array.isArray(item.body) &&
    item.body.some((statement: unknown) => {
      const child = node(statement)
      return (
        child &&
        ![
          'EmptyStatement',
          'VariableDeclaration',
          'FunctionDeclaration',
          'ClassDeclaration',
        ].includes(String(child.type)) &&
        !(
          child.type === 'ExpressionStatement' &&
          node(child.expression)?.type === 'Literal'
        )
      )
    })
  )
}
const walk = (value: unknown, visit: (item: Node) => void): void => {
  if (Array.isArray(value)) {
    value.forEach((child) => walk(child, visit))
    return
  }
  const item = node(value)
  if (!item) return
  visit(item)
  Object.values(item).forEach((child) => walk(child, visit))
}

/** Syntactic authored wiring/native control evidence; never a behavioral acceptance proof. */
export const hasAuthoredInteractionEvidence = (
  html: string,
  plannedRoutes: readonly string[] = [],
): boolean => {
  const { document } = parseHTML(html)
  for (const element of document.querySelectorAll('*')) {
    if (!active(element)) continue
    for (const attribute of element.attributes) {
      if (
        !events.has(attribute.name.toLowerCase().slice(2)) ||
        !attribute.name.toLowerCase().startsWith('on')
      )
        continue
      try {
        if (
          meaningfulBody(
            parse(attribute.value, {
              ecmaVersion: 'latest',
              allowReturnOutsideFunction: true,
            }),
          )
        )
          return true
      } catch {
        /* Syntax validation owns malformed input. */
      }
    }
  }
  for (const anchor of document.querySelectorAll('a[href]')) {
    if (!active(anchor)) continue
    const href = (anchor.getAttribute('href') ?? '').trim()
    if (!href || href === '#' || /^(?:javascript|data):/i.test(href)) continue
    if (!href.startsWith('#')) return true
    try {
      if (document.getElementById(decodeURIComponent(href.slice(1))))
        return true
    } catch {
      /* Invalid URI is not navigation evidence. */
    }
  }
  for (const form of document.querySelectorAll('form')) {
    if (!active(form)) continue
    const action = (form.getAttribute('action') ?? '').trim()
    const method = (form.getAttribute('method') ?? 'get').toLowerCase()
    const destination =
      method === 'dialog'
        ? Boolean(form.closest('dialog'))
        : Boolean(
            action && action !== '#' && !/^(?:javascript|data):/i.test(action),
          )
    const submit = [...document.querySelectorAll('button,input')].some(
      (control) =>
        active(control) &&
        (control.closest('form') === form ||
          Boolean(form.id && control.getAttribute('form') === form.id)) &&
        (control.tagName === 'BUTTON'
          ? !control.hasAttribute('type') ||
            control.getAttribute('type')?.toLowerCase() === 'submit'
          : ['submit', 'image'].includes(
              (control.getAttribute('type') ?? '').toLowerCase(),
            )),
    )
    if (destination && submit) return true
  }
  if (
    auditFrameworkInteractionTargets(html, { plannedRoutes }).resolved.length >
    0
  )
    return true
  for (const script of document.querySelectorAll('script:not([src])')) {
    if (
      script.closest('template') ||
      [...script.attributes].some((attribute) =>
        attribute.name.startsWith('data-ship-fast-'),
      ) ||
      script.previousElementSibling?.hasAttribute(
        'data-ship-fast-mobile-preview',
      )
    )
      continue
    const type = (script.getAttribute('type') ?? '').trim().toLowerCase()
    if (
      type &&
      !['module', 'text/javascript', 'application/javascript'].includes(type)
    )
      continue
    try {
      const ast = parse(script.textContent ?? '', {
        ecmaVersion: 'latest',
        sourceType: type === 'module' ? 'module' : 'script',
      })
      const functions = new Map<string, unknown>()
      walk(ast, (item) => {
        if (
          item.type === 'FunctionDeclaration' &&
          typeof node(item.id)?.name === 'string'
        )
          functions.set(String(node(item.id)?.name), item)
        if (
          item.type === 'VariableDeclarator' &&
          typeof node(item.id)?.name === 'string'
        )
          functions.set(String(node(item.id)?.name), item.init)
      })
      const callable = (value: unknown): boolean => {
        const item = node(value)
        const resolved =
          item?.type === 'Identifier'
            ? node(functions.get(String(item.name)))
            : item
        return Boolean(
          resolved &&
          [
            'FunctionExpression',
            'ArrowFunctionExpression',
            'FunctionDeclaration',
          ].includes(String(resolved.type)) &&
          meaningfulBody(resolved.body),
        )
      }
      let found = false
      walk(ast, (item) => {
        const callee = node(item.callee),
          args = Array.isArray(item.arguments) ? item.arguments : []
        if (
          item.type === 'CallExpression' &&
          property(callee) === 'addEventListener' &&
          events.has(literal(args[0]) ?? '') &&
          callable(args[1])
        )
          found = true
        if (
          item.type === 'AssignmentExpression' &&
          item.operator === '=' &&
          events.has((property(item.left) ?? '').replace(/^on/, '')) &&
          (property(item.left) ?? '').startsWith('on') &&
          callable(item.right)
        )
          found = true
        if (
          item.type === 'CallExpression' &&
          callee?.name === '__sfBindStaticInline' &&
          events.has(literal(args[1]) ?? '') &&
          callable(args[2]) &&
          [...document.querySelectorAll('[data-sf-inline-handler]')].some(
            (element) =>
              active(element) &&
              element.getAttribute('data-sf-inline-handler') ===
                literal(args[0]),
          )
        )
          found = true
      })
      if (found) return true
    } catch {
      /* Syntax validation owns malformed scripts. */
    }
  }
  return false
}
