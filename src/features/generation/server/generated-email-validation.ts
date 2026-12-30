import { parse } from 'acorn'
import { parseHTML } from 'linkedom'

type Node = { type: string; start: number; end: number; [key: string]: unknown }
const node = (value: unknown): value is Node =>
  !!value &&
  typeof value === 'object' &&
  'type' in value &&
  typeof value.type === 'string' &&
  'start' in value &&
  typeof value.start === 'number' &&
  'end' in value &&
  typeof value.end === 'number'
const children = (value: Node): Node[] =>
  Object.values(value).flatMap((item) =>
    Array.isArray(item) ? item.filter(node) : node(item) ? [item] : [],
  )
const emailGuard = (value: Node): boolean => {
  if (
    value.type === 'BinaryExpression' &&
    ['===', '=='].includes(String(value.operator))
  ) {
    const sides = [value.left, value.right]
    return sides.some(
      (side) => node(side) && side.type === 'Literal' && side.value === 'email',
    )
  }
  return (
    value.type === 'LogicalExpression' &&
    value.operator === '&&' &&
    children(value).some(emailGuard)
  )
}
const broken = String.raw`^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$`
const reordered = String.raw`^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$`
const emailMember = (value: unknown): boolean =>
  node(value) &&
  value.type === 'MemberExpression' &&
  value.computed === false &&
  !value.optional &&
  node(value.object) &&
  value.object.type === 'Identifier' &&
  node(value.property) &&
  value.property.type === 'Identifier' &&
  value.property.name === 'email'
const fixed = String.raw`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`
export const repairKnownEmailValidator = (
  source: string,
  sourceType: 'script' | 'module' = 'script',
): { source: string; repairs: number } => {
  let parsed: unknown
  try {
    parsed = parse(source, { ecmaVersion: 'latest', sourceType })
  } catch {
    return { source, repairs: 0 }
  }
  if (!node(parsed)) return { source, repairs: 0 }
  const replacements: Array<{ start: number; end: number }> = []
  const walk = (current: Node, ancestors: Node[]) => {
    const regex = current.regex
    const parent = ancestors.at(-1)
    const call = ancestors.at(-2)
    const guard = [...ancestors]
      .reverse()
      .find((item) => item.type === 'IfStatement')
    if (
      current.type === 'Literal' &&
      regex &&
      typeof regex === 'object' &&
      'pattern' in regex &&
      'flags' in regex &&
      (regex.pattern === broken || regex.pattern === reordered) &&
      regex.flags === '' &&
      parent?.type === 'MemberExpression' &&
      parent.object === current &&
      parent.computed === false &&
      node(parent.property) &&
      parent.property.type === 'Identifier' &&
      parent.property.name === 'test' &&
      call?.type === 'CallExpression' &&
      call.callee === parent &&
      Array.isArray(call.arguments) &&
      call.arguments.length === 1 &&
      ((!parent.optional && !call.optional && emailMember(call.arguments[0])) ||
        (guard &&
          node(guard.test) &&
          current.start >= guard.test.start &&
          current.end <= guard.test.end &&
          emailGuard(guard.test)))
    )
      replacements.push({ start: current.start, end: current.end })
    for (const child of children(current)) walk(child, [...ancestors, current])
  }
  walk(parsed, [])
  let result = source
  for (const change of replacements.reverse())
    result = result.slice(0, change.start) + fixed + result.slice(change.end)
  return { source: result, repairs: replacements.length }
}

export type GeneratedEmailValidationRepair = { html: string; repairs: number }

/**
 * Correct known double-escaped email literals, not arbitrary authored regexes.
 * No callback replacement, validation bypass, or full email-validity guarantee.
 */
export const repairGeneratedEmailValidation = (
  html: string,
): GeneratedEmailValidationRepair => {
  const { document } = parseHTML(html)
  let repairs = 0
  for (const element of document.querySelectorAll('script:not([src])')) {
    if (
      element.closest('template, noscript') ||
      element.hasAttribute('nomodule')
    )
      continue
    const type = (element.getAttribute('type') ?? '').trim().toLowerCase()
    if (
      type &&
      !['module', 'text/javascript', 'application/javascript'].includes(type)
    )
      continue
    const repaired = repairKnownEmailValidator(
      element.textContent ?? '',
      type === 'module' ? 'module' : 'script',
    )
    if (!repaired.repairs) continue
    element.textContent = repaired.source
    repairs += repaired.repairs
  }
  return { html: repairs ? document.toString() : html, repairs }
}
