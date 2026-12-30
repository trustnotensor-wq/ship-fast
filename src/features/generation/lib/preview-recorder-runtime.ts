/**
 * Session replay INSIDE the dashboard's preview of a generated page.
 *
 * The page runs in a sandboxed, opaque-origin frame (deliberately: untrusted
 * generated code must never get the app's origin). LogRocket cannot record
 * such a frame out of the box — the owner's replays showed a striped
 * "not recorded" placeholder where the site should be. Two things make it
 * work without giving the page a real origin:
 *
 * 1. In the frame (this runtime): storage is the preview's own in-memory
 *    storage (`generated-storage-runtime`, whose sync to the dashboard skips
 *    LogRocket's `_lr_` keys); `document.cookie`, which throws in an opaque
 *    origin, gets an in-memory stand-in; LogRocket loads asynchronously (it
 *    never delays the page's first paint) and starts in merge mode with the
 *    dashboard as its parent, so the recording joins the owner's session.
 * 2. In the dashboard (`relayOpaqueFrameLogRocketMessages`): browsers reject
 *    `postMessage(target "null")`, so LogRocket's messages from opaque frames
 *    are re-dispatched with origin `*` and its replies can reach the frame.
 *
 * Dashboard previews on staging/production only; published sites never
 * carry it. Typed input values stay masked (`inputSanitizer`), as in the app.
 */
export type PreviewRecorder = {
  /** LogRocket app id, e.g. `org/app`. */
  appId: string
  /** Origin of the dashboard that embeds the frame. */
  parentOrigin: string
}

/** LogRocket's standalone loader; it fetches the recorder itself. */
const LOGROCKET_SDK_URL = 'https://cdn.logrocket.com/LogRocket.min.js'

const HEAD_OPEN = /<head\b[^>]*>/i
/** Kept first: the charset must stay inside the document's first 1024 bytes. */
const LEADING_CHARSET = /^\s*<meta\s+charset\s*=[^>]*>/i

/** JSON for an inline script: `<` escaped so it cannot close the element. */
const inlineJson = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, '\\u003c')

const recorderScripts = ({ appId, parentOrigin }: PreviewRecorder): string => {
  const options = inlineJson({
    mergeIframes: true,
    parentDomain: parentOrigin,
    dom: { inputSanitizer: true, textSanitizer: false },
  })
  const bootstrap = `(function(){try{void document.cookie}catch(e){var jar={};try{Object.defineProperty(document,'cookie',{configurable:true,get:function(){return Object.keys(jar).map(function(k){return k+'='+jar[k]}).join('; ')},set:function(v){var p=String(v).split(';')[0],i=p.indexOf('=');if(i>0)jar[p.slice(0,i).trim()]=p.slice(i+1)}})}catch(x){}}window.__sfStartPreviewRecorder=function(){try{window.LogRocket&&window.LogRocket.init(${inlineJson(appId)},${options})}catch(e){}}})()`
  return `<script data-sf-preview-recorder>${bootstrap}</script><script data-sf-preview-recorder async src="${LOGROCKET_SDK_URL}" onload="window.__sfStartPreviewRecorder&&window.__sfStartPreviewRecorder()"></script>`
}

/** Puts the recorder at the top of `<head>` (its SDK loads asynchronously). */
export const injectPreviewRecorder = (
  html: string,
  recorder: PreviewRecorder,
): string => {
  const head = HEAD_OPEN.exec(html)
  if (!head) return html
  const afterHead = head.index + head[0].length
  const insertAt =
    afterHead + (LEADING_CHARSET.exec(html.slice(afterHead))?.[0].length ?? 0)
  return `${html.slice(0, insertAt)}${recorderScripts(recorder)}${html.slice(insertAt)}`
}
