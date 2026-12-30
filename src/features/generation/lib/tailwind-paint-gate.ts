/** Pages styled by the Tailwind Play CDN (the only Tailwind the pipeline serves). */
const TAILWIND_CDN =
  /<script\b[^>]*\bsrc\s*=\s*["']https:\/\/cdn\.tailwindcss\.com/i
const HEAD_OPEN = /<head\b[^>]*>/i
/** Kept first: the charset must stay inside the document's first 1024 bytes. */
const LEADING_CHARSET = /^\s*<meta\s+charset\s*=[^>]*>/i

/** Longest the page may stay hidden, e.g. when the CDN fails to load. */
export const TAILWIND_PAINT_GATE_TIMEOUT_MS = 2500

/**
 * The Tailwind Play CDN generates its stylesheet asynchronously (its rebuild
 * awaits PostCSS, then appends a `<style>` to `<head>`), so the browser can
 * paint the fully parsed page once before any utility class exists: a cart
 * drawer meant to sit off-screen (`translate-x-full`) shows, links and
 * buttons render unstyled, then everything snaps into place.
 *
 * Worse, a browser that resolves style before that stylesheet lands (Safari
 * / WebKit does) then ANIMATES from its defaults to Tailwind's values
 * through the page's own `transition-*` classes: the closed cart drawer
 * slides out, its overlay fades from opaque, links fade from default blue —
 * a visible glitch on every load (observed in the dashboard preview).
 *
 * Until Tailwind's stylesheet is in the document this keeps the page
 * unpainted (`visibility: hidden` — layout and scripts run normally) and
 * disables every CSS transition. On release it forces one style pass with
 * the final CSS, then re-enables transitions and paints on the next frame,
 * so nothing has a "before" value to animate from. Never longer than the
 * timeout. Tailwind's output is recognised by its `--tw-` variables /
 * banner, which the page's own styles do not carry.
 */
const GATE = `<style data-sf-paint-gate>html[data-sf-paint-pending]{visibility:hidden}html[data-sf-paint-pending] *,html[data-sf-paint-pending] *::before,html[data-sf-paint-pending] *::after{transition:none!important}</style><script data-sf-paint-gate>(function(){var d=document.documentElement;d.setAttribute('data-sf-paint-pending','');var done=false;function reveal(){if(done)return;done=true;requestAnimationFrame(function(){void d.offsetHeight;d.removeAttribute('data-sf-paint-pending')})}function styled(){var s=document.head?document.head.getElementsByTagName('style'):[];for(var i=0;i<s.length;i++){var t=s[i].textContent||'';if(t.indexOf('--tw-')!==-1||t.indexOf('tailwindcss v')!==-1)return true}return false}var o=new MutationObserver(function(){if(styled()){o.disconnect();reveal()}});o.observe(document.head||d,{childList:true,subtree:true,characterData:true});setTimeout(function(){o.disconnect();reveal()},${TAILWIND_PAINT_GATE_TIMEOUT_MS})})()</script>`

/** Marks the server-compiled stylesheet (see `injectPrecompiledTailwind`). */
export const PRECOMPILED_TAILWIND_ATTRIBUTE = 'data-sf-tailwind-precompiled'
const PRECOMPILED_TAILWIND = /<style\s+data-sf-tailwind-precompiled\b/i

/** Adds the paint gate to a page that loads the Tailwind Play CDN. */
export const gateTailwindFirstPaint = (html: string): string => {
  if (!TAILWIND_CDN.test(html)) return html
  // Its stylesheet is already in the document: nothing to wait for.
  if (PRECOMPILED_TAILWIND.test(html)) return html
  const head = HEAD_OPEN.exec(html)
  if (!head) return html
  const afterHead = head.index + head[0].length
  const insertAt =
    afterHead + (LEADING_CHARSET.exec(html.slice(afterHead))?.[0].length ?? 0)
  return `${html.slice(0, insertAt)}${GATE}${html.slice(insertAt)}`
}
