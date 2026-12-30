import { parse, type Token } from 'acorn'
import { parseHTML } from 'linkedom'

export type StaticInlineHandlerCompilation = {
  html: string
  handlerCount: number
}

// Dynamic HTML retains its event attributes. The existing strict event runtime
// resolves names on window, whereas classic-script const/let functions live in
// the global lexical environment. Bridge only authored top-level callables
// referenced by literal event markup; never execute arbitrary source strings.
const lexicalHandlerBridges = (scripts: readonly Element[]): string[] => {
  const callables = new Set<string>()
  const referenced = new Set<string>()
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    if (!value || typeof value !== 'object') return
    const node = value as Record<string, unknown>
    const text =
      node.type === 'Literal' && typeof node.value === 'string'
        ? node.value
        : node.type === 'TemplateElement' &&
            node.value &&
            typeof node.value === 'object' &&
            'raw' in node.value &&
            typeof node.value.raw === 'string'
          ? node.value.raw
          : ''
    for (const match of text.matchAll(
      /\bon(?:click|input|change)\s*=\s*["']\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\(/g,
    ))
      referenced.add(match[1])
    Object.values(node).forEach(visit)
  }
  for (const script of scripts) {
    const type = script.getAttribute('type')?.trim().toLowerCase()
    if (
      script.hasAttribute('src') ||
      script.closest('template') ||
      (type && !['text/javascript', 'application/javascript'].includes(type))
    )
      continue
    try {
      const program = parse(script.textContent ?? '', {
        ecmaVersion: 'latest',
        sourceType: 'script',
      })
      for (const statement of program.body) {
        if (
          statement.type !== 'VariableDeclaration' ||
          !['const', 'let'].includes(statement.kind)
        )
          continue
        for (const declaration of statement.declarations) {
          if (
            declaration.id.type === 'Identifier' &&
            declaration.init &&
            ['ArrowFunctionExpression', 'FunctionExpression'].includes(
              declaration.init.type,
            )
          )
            callables.add(declaration.id.name)
        }
      }
      visit(program)
    } catch {
      /* Syntax validation remains owned by the generation validator. */
    }
  }
  return [...callables]
    .filter((name) => referenced.has(name))
    .map(
      (name) =>
        `if(!Object.prototype.hasOwnProperty.call(window,${JSON.stringify(name)}))Object.defineProperty(window,${JSON.stringify(name)},{configurable:true,writable:true,value:function(){return ${name}.apply(this,arguments);}});`,
    )
}

const compileHandlerBody = (body: string, attribute: string): string => {
  const prefix = 'function handler(event) {\n'
  const tokens: Token[] = []
  const program = parse(`${prefix}${body}\n}`, {
    ecmaVersion: 'latest',
    sourceType: 'script',
    onToken: tokens,
  })
  if (
    program.body.length !== 1 ||
    program.body[0]?.type !== 'FunctionDeclaration'
  ) {
    throw new Error(`Inline handler ${attribute} escapes its function body`)
  }
  const taggedTemplates: Array<{ start: number; end: number }> = []
  const collectTaggedTemplates = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(collectTaggedTemplates)
      return
    }
    if (!value || typeof value !== 'object') return
    const node = value as Record<string, unknown>
    if (
      node.type === 'TaggedTemplateExpression' &&
      typeof node.start === 'number' &&
      typeof node.end === 'number'
    ) {
      taggedTemplates.push({ start: node.start, end: node.end })
    }
    Object.values(node).forEach(collectTaggedTemplates)
  }
  if (/<\/script/i.test(body)) collectTaggedTemplates(program)
  // HTML closes script elements even inside JS strings. Escape literal slashes;
  // outside literals, spacing preserves the operator/comment instead.
  return body.replace(/<\/script/gi, (closing: string, offset: number) => {
    const position = offset + prefix.length
    const token = tokens.find(
      (candidate) => candidate.start <= position && candidate.end > position,
    )
    if (
      token?.type.label === 'template' &&
      taggedTemplates.some(
        (range) => range.start <= position && range.end > position,
      )
    ) {
      throw new Error(
        `Inline handler ${attribute} has a closing script boundary in a tagged template; use a normal string to preserve raw-text semantics`,
      )
    }
    return token?.type.label === 'string' || token?.type.label === 'template'
      ? closing.replace('/', '\\/')
      : closing.replace('/', ' /')
  })
}

/**
 * Compile actual static event attributes, never JavaScript template strings.
 * The caller's existing nonce policy must authorize the emitted script. No CSP
 * changes, eval, Function constructor, or dynamic innerHTML rewriting occurs.
 */
export const compileStaticInlineHandlers = (
  html: string,
): StaticInlineHandlerCompilation => {
  const { document } = parseHTML(html)
  const usedIds = new Set(
    [...document.querySelectorAll('[data-sf-inline-handler]')].map((element) =>
      element.getAttribute('data-sf-inline-handler'),
    ),
  )
  const registrations: string[] = []
  const bridges = document.querySelector('[data-sf-lexical-handler-bridge]')
    ? []
    : lexicalHandlerBridges([...document.querySelectorAll('script')])
  let sequence = 0
  for (const element of document.querySelectorAll('*')) {
    if (element.closest('template')) continue
    const attributes = [...element.attributes].filter((attribute) =>
      /^on[a-z]+$/i.test(attribute.name),
    )
    // a handler that does not compile stays an inert attribute, as a browser would leave it: one model slip in an
    // onclick failed the whole generation (`Unexpected token (2:56)`, breadth run 96)
    const compiled = attributes.flatMap((attribute) => {
      try {
        return [
          {
            attribute,
            body: compileHandlerBody(attribute.value, attribute.name),
          },
        ]
      } catch {
        return []
      }
    })
    if (compiled.length === 0) continue
    let id = `sf-static-${sequence++}`
    while (usedIds.has(id)) id = `sf-static-${sequence++}`
    usedIds.add(id)
    for (const { attribute, body } of compiled) {
      registrations.push(
        `__sfBindStaticInline(${JSON.stringify(id)},${JSON.stringify(attribute.name.slice(2).toLowerCase())},function(event){\n${body}\n});`,
      )
      element.removeAttribute(attribute.name)
    }
    element.setAttribute('data-sf-inline-handler', id)
  }
  if (registrations.length === 0 && bridges.length === 0)
    return { html, handlerCount: 0 }
  const bootstrap = document.createElement('script')
  bootstrap.setAttribute('data-sf-inline-handler-bootstrap', '')
  if (bridges.length)
    bootstrap.setAttribute('data-sf-lexical-handler-bridge', '')
  bootstrap.textContent = `(function(){
function __sfBindStaticInline(id,eventName,handler){
  document.querySelectorAll('[data-sf-inline-handler="'+id+'"]').forEach(function(element){
    element.addEventListener(eventName,function(event){
      if(handler.call(this,event)===false)event.preventDefault();
    });
  });
}
${registrations.join('\n')}
${bridges.join('\n')}
})();`
  // Validate the complete emitted source, still without executing user code.
  parse(bootstrap.textContent, { ecmaVersion: 'latest', sourceType: 'script' })
  document.body.appendChild(bootstrap)
  return { html: document.toString(), handlerCount: registrations.length }
}
