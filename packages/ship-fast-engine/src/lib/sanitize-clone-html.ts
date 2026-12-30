/**
 * Sanitizes crawled HTML body content before it is injected via
 * dangerouslySetInnerHTML in generated clone pages.
 *
 * This is a defense-in-depth measure — the crawled HTML comes from external
 * sites and could contain malicious scripts, event handlers, or dangerous
 * URIs. The sanitizer strips:
 *
 * - <script> tags and their content
 * - Inline event handler attributes (on*=)
 * - javascript: URIs in href/src
 * - data:text/html URIs
 * - <iframe>, <object>, <embed>, <applet> tags
 * - <base> tags (can redirect resource loading)
 * - <meta http-equiv="refresh"> tags (can redirect the page)
 *
 * RESIDUAL RISK — this is NOT a full HTML sanitizer like DOMPurify; it is
 * regex-based, and regex sanitizers are bypassable in principle (mutation-XSS
 * via the parser's own error recovery, exotic attribute delimiters, entity or
 * NUL-byte obfuscation). Two things bound the impact and are the reason a full
 * parser-based rewrite is not mandated here:
 *
 * 1. bodyHtml is rendered inside a sandboxed iframe WITHOUT `allow-same-origin`,
 *    so even a successful bypass executes in an opaque origin with no access to
 *    the parent document, its cookies, or its storage.
 * 2. The content is the user's own cloned site, served from the generated site's
 *    own origin — a bypass cannot reach Ship Fast application data.
 *
 * If either of those two conditions ever changes (bodyHtml rendered outside a
 * sandboxed iframe, or `allow-same-origin` added), replace this with a real
 * parser-based sanitizer before shipping that change.
 *
 * Hardening applied below: the strip passes run to a fixed point rather than
 * once, which defeats the classic nesting bypass (`<scr<script>ipt>` collapsing
 * into a live tag after a single pass), and dangling open tags are removed even
 * when the matching close tag is absent.
 */

const MAX_SANITIZE_PASSES = 5

function sanitizePass(input: string): string {
  let result = input

  // Remove <script> tags and their content, then any dangling/unclosed <script>
  result = result.replace(/<script[\s\S]*?<\/script>/gi, '')
  result = result.replace(/<\/?script[^>]*>/gi, '')

  // Remove <iframe> tags (with and without closing tags)
  result = result.replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
  result = result.replace(/<iframe[^>]*>/gi, '')

  // Remove <object>, <embed>, <applet> tags
  result = result.replace(/<object[\s\S]*?<\/object>/gi, '')
  result = result.replace(/<object[^>]*>/gi, '')
  result = result.replace(/<embed[^>]*>/gi, '')
  result = result.replace(/<applet[\s\S]*?<\/applet>/gi, '')
  result = result.replace(/<applet[^>]*>/gi, '')

  // Remove <base> tags (can redirect resource loading)
  result = result.replace(/<base[^>]*>/gi, '')

  // Remove <meta http-equiv="refresh"> tags (can redirect the page)
  result = result.replace(
    /<meta[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi,
    '',
  )

  // Remove inline event handler attributes (on*=)
  result = result.replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
  result = result.replace(/\son\w+\s*=\s*'[^']*'/gi, '')
  result = result.replace(/\son\w+\s*=\s*[^\s>]+/gi, '')

  // Remove javascript: URIs in href, src, xlink:href, action, formaction
  result = result.replace(
    /((?:xlink:)?href|src|action|formaction)\s*=\s*"[^"]*javascript:[^"]*"/gi,
    '',
  )
  result = result.replace(
    /((?:xlink:)?href|src|action|formaction)\s*=\s*'[^']*javascript:[^']*'/gi,
    '',
  )
  result = result.replace(
    /((?:xlink:)?href|src|action|formaction)\s*=\s*javascript:[^\s>]+/gi,
    '',
  )

  // Remove data:text/html URIs
  result = result.replace(
    /((?:xlink:)?href|src)\s*=\s*"[^"]*data:text\/html[^"]*"/gi,
    '',
  )
  result = result.replace(
    /((?:xlink:)?href|src)\s*=\s*'[^']*data:text\/html[^']*'/gi,
    '',
  )

  // Remove srcdoc (an inline document body that would otherwise smuggle markup
  // past every tag-shaped rule above)
  result = result.replace(/\ssrcdoc\s*=\s*"[^"]*"/gi, '')
  result = result.replace(/\ssrcdoc\s*=\s*'[^']*'/gi, '')
  result = result.replace(/\ssrcdoc\s*=\s*[^\s>]+/gi, '')

  return result
}

export function sanitizeCloneHtml(html: string): string {
  if (!html || typeof html !== 'string') return ''

  // Run to a fixed point: a single pass can splice two harmless fragments into a
  // live tag (`<scr<script>ipt>` -> `<script>`), so keep stripping until the
  // output stops changing or the pass budget is exhausted.
  let result = html
  for (let pass = 0; pass < MAX_SANITIZE_PASSES; pass++) {
    const next = sanitizePass(result)
    if (next === result) return result
    result = next
  }
  return result
}
