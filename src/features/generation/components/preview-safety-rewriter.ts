const INLINE_HANDLER_PATTERN =
  /\s(on[a-z][a-z0-9]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi

const injectBeforeBody = (html: string, script: string): string =>
  /<\/body\s*>/i.test(html)
    ? html.replace(/<\/body\s*>/i, `${script}</body>`)
    : `${html}${script}`

/**
 * Strips the contents of <script>, <style>, <pre>, and <code> blocks from the
 * HTML, returning the stripped markup and a map of placeholder → original
 * content. Inline `on*` handlers inside a <script> template literal (e.g.
 * `grid.innerHTML = products.map(p => \`...<button onclick="addToCart(${p.id})">...\`)`)
 * must NOT be rewritten — they are JavaScript source, not HTML attributes.
 * Rewriting them corrupts the model's string AND emits a bootstrap whose body
 * contains template syntax (`addToCart(${p.id})`) that is a SyntaxError outside
 * a template literal, crashing the bootstrap and killing every dynamic
 * interaction. <pre>/<code> legitimately display code samples that may contain
 * `onclick=` as readable text — also not handlers.
 */
const maskNonMarkupBlocks = (
  html: string,
): { masked: string; restore: (s: string) => string } => {
  const placeholders: Array<{ token: string; content: string }> = []
  const pattern = /<(script|style|pre|code)\b[\s\S]*?<\/\1>/gi
  const masked = html.replace(pattern, (content) => {
    const token = `\u0000SF_MASK_${placeholders.length}\u0000`
    placeholders.push({ token, content })
    return token
  })
  const restore = (s: string): string =>
    placeholders.reduce(
      (acc, { token, content }) => acc.split(token).join(content),
      s,
    )
  return { masked, restore }
}

/**
 * Moves generated inline event handlers into a nonce-bearing script. CSP
 * blocks `onclick="..."` in srcdoc documents, while listeners installed from
 * an allowed script keep the generated interaction intact.
 *
 * Correctness requirement: only HTML attributes are rewritten — never `on*=`
 * inside <script>, <style>, <pre>, or <code>. Those are JavaScript source
 * (template literals like `innerHTML = \`...<button onclick="fn(${id})">\``)
 * or readable code samples; rewriting them corrupts the model's string and
 * emits a bootstrap whose body contains template syntax (`fn(${id})`) — a
 * SyntaxError outside a template literal that crashes the bootstrap and kills
 * every dynamic interaction.
 *
 * The bootstrap binds each handler with per-element addEventListener at load
 * time. The body is embedded directly in the script source (parsed at load,
 * not eval'd), so it is CSP-safe under a nonce-only `script-src`. Dynamically
 * injected elements (innerHTML templates, render() functions) that carry
 * inline `on*=` attributes are NOT covered here — they are rescued by the
 * delegated inline-handler runtime in repairInteractiveCompleteness, which
 * parses `funcName(literalArgs)` and calls the global without eval.
 */
export const rewriteInlineEventHandlers = (html: string): string => {
  const { masked, restore } = maskNonMarkupBlocks(html)

  const handlers: Array<{ eventName: string; body: string; id: number }> = []
  const rewrittenMasked = masked.replace(
    INLINE_HANDLER_PATTERN,
    (
      _attribute,
      eventName: string,
      doubleQuoted: string,
      singleQuoted: string,
    ) => {
      const id = handlers.length
      handlers.push({
        eventName: eventName.slice(2).toLowerCase(),
        body: doubleQuoted ?? singleQuoted ?? '',
        id,
      })
      return ` data-sf-inline-handler="${id}"`
    },
  )

  if (handlers.length === 0) return html

  const registrations = handlers
    .map(
      ({ eventName, body, id }) =>
        `document.querySelectorAll('[data-sf-inline-handler="${id}"]').forEach(function(element){element.addEventListener(${JSON.stringify(eventName)},function(event){${body}\n})})`,
    )
    .join(';')

  return restore(
    injectBeforeBody(
      rewrittenMasked,
      `<script data-sf-inline-handler-bootstrap>(function(){${registrations}})()</script>`,
    ),
  )
}

const SAFE_EVALUATOR_SCRIPT = `<script data-sf-safe-expression-runtime>(function(){
  function safeExpression(value) {
    var tokens = String(value).replace(/\\s+/g, '').match(/(?:\\d+(?:\\.\\d*)?|\\.\\d+)|[()+\\-*/%]/g);
    if (!tokens || tokens.join('') !== String(value).replace(/\\s+/g, '')) throw new Error('Unsupported expression');
    var index = 0;
    function primary() {
      if (tokens[index] === '(') { index += 1; var nested = additive(); if (tokens[index] !== ')') throw new Error('Unbalanced expression'); index += 1; return nested; }
      var number = Number(tokens[index]);
      if (!Number.isFinite(number)) throw new Error('Expected number');
      index += 1;
      return number;
    }
    function unary() {
      if (tokens[index] === '+') { index += 1; return unary(); }
      if (tokens[index] === '-') { index += 1; return -unary(); }
      return primary();
    }
    function multiplicative() {
      var result = unary();
      while (tokens[index] === '*' || tokens[index] === '/' || tokens[index] === '%') {
        var operator = tokens[index++];
        var operand = unary();
        if (operator === '*') result *= operand;
        else if (operator === '/') result /= operand;
        else result %= operand;
      }
      return result;
    }
    function additive() {
      var result = multiplicative();
      while (tokens[index] === '+' || tokens[index] === '-') {
        var operator = tokens[index++];
        var operand = multiplicative();
        result = operator === '+' ? result + operand : result - operand;
      }
      return result;
    }
    var result = additive();
    if (index !== tokens.length || !Number.isFinite(result)) throw new Error('Unsupported expression');
    return result;
  }
  window.__shipFastSafeEval = safeExpression;
})();</script>`

/** Replaces CSP-blocked eval calls in generated arithmetic tools. */
export const rewriteUnsafeEvaluation = (html: string): string => {
  if (!/\beval\s*\(/.test(html)) return html
  return injectBeforeBody(
    html.replace(/\beval\s*\(/g, '__shipFastSafeEval('),
    SAFE_EVALUATOR_SCRIPT,
  )
}
