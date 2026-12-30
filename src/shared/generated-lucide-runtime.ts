import { parse } from 'acorn'
import { parseHTML } from 'linkedom'

type Node = { type: string; start: number; end: number; [key: string]: unknown }
export type LucideInitializationRepair = {
  html: string
  callCount: number
  diagnostics: string[]
}
const asNode = (value: unknown): Node | undefined =>
  value &&
  typeof value === 'object' &&
  'type' in value &&
  typeof value.type === 'string'
    ? (value as Node)
    : undefined
const children = (node: Node): Node[] =>
  Object.values(node).flatMap((value) =>
    Array.isArray(value)
      ? value.flatMap((child) => asNode(child) ?? [])
      : (asNode(value) ?? []),
  )
const visit = (node: Node, callback: (node: Node) => void): void => {
  callback(node)
  children(node).forEach((child) => visit(child, callback))
}
const name = (value: unknown): string | undefined => {
  const node = asNode(value)
  return node?.type === 'Identifier' && typeof node.name === 'string'
    ? node.name
    : undefined
}
const property = (value: unknown): string | undefined => {
  const node = asNode(value)
  return node?.type === 'MemberExpression' && !node.computed
    ? name(node.property)
    : undefined
}
const isLucide = (value: unknown): boolean =>
  name(value) === 'lucide' ||
  (property(value) === 'lucide' && name(asNode(value)?.object) === 'window')
const hasBinding = (program: Node): boolean => {
  let found = false
  const pattern = (value: unknown): void => {
    const node = asNode(value)
    if (node)
      visit(node, (child) => {
        if (['lucide', 'window'].includes(name(child) ?? '')) found = true
      })
  }
  visit(program, (node) => {
    if (
      [
        'VariableDeclarator',
        'FunctionDeclaration',
        'ClassDeclaration',
        'FunctionExpression',
      ].includes(node.type)
    )
      pattern(node.id)
    if (node.type.startsWith('Import')) pattern(node.local)
    if (node.type === 'CatchClause') pattern(node.param)
    if (Array.isArray(node.params)) node.params.forEach(pattern)
    if (
      node.type === 'WithStatement' ||
      (node.type === 'CallExpression' && name(node.callee) === 'eval')
    )
      found = true
  })
  return found
}

const RUNTIME = `(() => {
  const pending = [];
  const available = () => window.lucide && typeof window.lucide.createIcons === 'function';
  const flush = () => {
    if (!pending.length || !available()) return;
    const jobs = pending.splice(0);
    for (const args of jobs) {
      try { window.lucide.createIcons(...args); }
      catch (error) { console.error('[Ship Fast] Deferred Lucide initialization failed', error); }
    }
  };
  window.__sfCreateLucideIcons = (...args) => {
    if (available()) return window.lucide.createIcons(...args);
    pending.push(args);
  };
  document.addEventListener('load', flush, true);
  document.addEventListener('DOMContentLoaded', flush, { once: true });
})();`

/** Defer only known global calls; do not stub Lucide, rewrite strings, or delay argument evaluation. */
export const deferGeneratedLucideInitialization = (
  html: string,
): LucideInitializationRepair => {
  const { document } = parseHTML(html)
  const diagnostics: string[] = []
  const scripts: Array<{
    element: Element
    source: string
    program: Node
    module: boolean
    bound: boolean
  }> = []
  for (const element of document.querySelectorAll('script:not([src])')) {
    if (
      element.closest('template') ||
      element.hasAttribute('data-ship-fast-lucide-runtime')
    )
      continue
    const type = (element.getAttribute('type') ?? '').trim().toLowerCase()
    if (
      type &&
      !['module', 'text/javascript', 'application/javascript'].includes(type)
    )
      continue
    const source = element.textContent ?? ''
    try {
      const program = asNode(
        parse(source, {
          ecmaVersion: 'latest',
          sourceType: type === 'module' ? 'module' : 'script',
        }),
      )
      if (program)
        scripts.push({
          element,
          source,
          program,
          module: type === 'module',
          bound: hasBinding(program),
        })
    } catch {
      diagnostics.push(
        'lucide_init_unverified: unparseable inline script left unchanged',
      )
    }
  }
  // A classic script can create a cross-script global lexical binding. Skip conservatively.
  const classicBinding = scripts.some(
    (script) => !script.module && script.bound,
  )
  let callCount = 0
  for (const script of scripts) {
    const replacements: Array<{ start: number; end: number }> = []
    visit(script.program, (node) => {
      const callee = asNode(node.callee)
      if (
        node.type !== 'CallExpression' ||
        !callee ||
        property(callee) !== 'createIcons' ||
        !isLucide(callee.object)
      )
        return
      if (
        script.bound ||
        classicBinding ||
        node.optional ||
        callee.optional ||
        asNode(callee.object)?.optional
      ) {
        diagnostics.push(
          'lucide_init_unverified: shadowed or optional call left unchanged',
        )
        return
      }
      let dependsOnLucide = false
      if (Array.isArray(node.arguments))
        for (const argument of node.arguments) {
          const root = asNode(argument)
          if (root)
            visit(root, (child) => {
              if (isLucide(child)) dependsOnLucide = true
            })
        }
      if (dependsOnLucide) {
        diagnostics.push(
          'lucide_init_unverified: arguments depend on Lucide and were left unchanged',
        )
        return
      }
      replacements.push({ start: callee.start, end: callee.end })
    })
    if (!replacements.length) continue
    let source = script.source
    for (const replacement of replacements.sort((a, b) => b.start - a.start))
      source = `${source.slice(0, replacement.start)}window.__sfCreateLucideIcons${source.slice(replacement.end)}`
    script.element.textContent = source
    callCount += replacements.length
  }
  if (!callCount) return { html, callCount, diagnostics }
  if (!document.querySelector('script[data-ship-fast-lucide-runtime]')) {
    const runtime = document.createElement('script')
    runtime.setAttribute('data-ship-fast-lucide-runtime', '')
    runtime.textContent = RUNTIME
    document.head.prepend(runtime)
  }
  return { html: document.toString(), callCount, diagnostics }
}
