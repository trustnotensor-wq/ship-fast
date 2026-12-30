/**
 * In-frame health bridge for the dashboard's preview of a generated page.
 *
 * The generated page runs in a sandboxed, opaque-origin frame that session
 * replay (LogRocket) cannot record, so its JS errors, failed assets, blank or
 * unstyled renders and missing documents never reached us — we only learned
 * of them from screen recordings. This tiny collector runs first in the
 * document's `<head>` and reports, in small de-duplicated batches with a hard
 * cap, to the embedding dashboard, which files them on the owner's LogRocket
 * timeline and in the server logs (`GeneratedModulePreview`).
 *
 * Dashboard previews only: published `<slug>.ship-fast.ai` sites never carry
 * it (see `reportHealth` on `PreviewDocumentInput`).
 */
export const PREVIEW_HEALTH_MESSAGE = 'ship-fast-preview-health'

export const PREVIEW_HEALTH_KINDS = [
  'js-error',
  'unhandled-rejection',
  'resource-failed',
  'csp-violation',
  'console-error',
  'slow-first-paint',
  'blank-page',
  'tailwind-missing',
  'horizontal-overflow',
] as const

export type PreviewHealthKind = (typeof PREVIEW_HEALTH_KINDS)[number]

export type PreviewHealthEvent = {
  kind: PreviewHealthKind
  detail: string
  /** ms since the document started. */
  at: number
}

export type PreviewHealthMessage = {
  type: typeof PREVIEW_HEALTH_MESSAGE
  events: PreviewHealthEvent[]
}

/** Events per document, whatever the page does. */
export const PREVIEW_HEALTH_MAX_EVENTS = 25
const DETAIL_MAX_LENGTH = 300

export const isPreviewHealthEvent = (
  value: unknown,
): value is PreviewHealthEvent =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  typeof value.kind === 'string' &&
  (PREVIEW_HEALTH_KINDS as readonly string[]).includes(value.kind) &&
  'detail' in value &&
  typeof value.detail === 'string' &&
  'at' in value &&
  typeof value.at === 'number'

/** Validates a message (the page is untrusted: it could post anything). */
export const isPreviewHealthMessage = (
  value: unknown,
): value is PreviewHealthMessage =>
  typeof value === 'object' &&
  value !== null &&
  'type' in value &&
  value.type === PREVIEW_HEALTH_MESSAGE &&
  'events' in value &&
  Array.isArray(value.events) &&
  value.events.length <= PREVIEW_HEALTH_MAX_EVENTS &&
  value.events.every(isPreviewHealthEvent)

const RUNTIME = `(function(){var MAX=${PREVIEW_HEALTH_MAX_EVENTS},sent=0,seen={},queue=[],timer=null;function flush(){timer=null;if(!queue.length)return;try{parent.postMessage({type:'${PREVIEW_HEALTH_MESSAGE}',events:queue.splice(0)},'*')}catch(e){}}function push(kind,detail){var d=String(detail==null?'':detail).slice(0,${DETAIL_MAX_LENGTH});var key=kind+'|'+d;if(seen[key]||sent>=MAX)return;seen[key]=1;sent++;queue.push({kind:kind,detail:d,at:Math.round(performance.now())});if(!timer)timer=setTimeout(flush,800)}addEventListener('error',function(e){if(typeof ErrorEvent!=='undefined'&&e instanceof ErrorEvent){push('js-error',(e.message||'error')+(e.filename?' @'+e.filename+':'+(e.lineno||0):''));return}var t=e.target;if(t&&t!==window){push('resource-failed',(t.tagName||'').toLowerCase()+' '+(t.currentSrc||t.src||t.href||''))}},true);addEventListener('unhandledrejection',function(e){var r=e.reason;push('unhandled-rejection',r&&r.message?r.message:r)});addEventListener('securitypolicyviolation',function(e){push('csp-violation',e.violatedDirective+' '+e.blockedURI)});try{var ce=console.error;console.error=function(){try{push('console-error',[].map.call(arguments,function(a){return a&&a.message?a.message:String(a)}).join(' '))}catch(x){}return ce.apply(console,arguments)}}catch(e){}try{new PerformanceObserver(function(l){l.getEntries().forEach(function(en){if(en.name==='first-contentful-paint'&&en.startTime>3000)push('slow-first-paint',Math.round(en.startTime)+'ms')})}).observe({type:'paint',buffered:true})}catch(e){}addEventListener('load',function(){setTimeout(function(){try{var b=document.body,text=b?(b.innerText||'').trim().length:0,media=document.querySelectorAll('img,video,canvas,svg').length;if(text<20&&media===0)push('blank-page','text '+text+' chars, no media');if(document.querySelector('script[src*="cdn.tailwindcss.com"]')&&![].some.call(document.querySelectorAll('style'),function(s){return(s.textContent||'').indexOf('--tw-')!==-1}))push('tailwind-missing','no Tailwind stylesheet 1.5 s after load');var over=document.documentElement.scrollWidth-innerWidth;if(over>8)push('horizontal-overflow',over+'px')}catch(x){}flush()},1500)})})()`

const HEAD_OPEN = /<head\b[^>]*>/i
/** Kept first: the charset must stay inside the document's first 1024 bytes. */
const LEADING_CHARSET = /^\s*<meta\s+charset\s*=[^>]*>/i

/** Puts the collector first in `<head>`, so it sees everything after it. */
export const injectPreviewHealthRuntime = (html: string): string => {
  const head = HEAD_OPEN.exec(html)
  if (!head) return html
  const afterHead = head.index + head[0].length
  const insertAt =
    afterHead + (LEADING_CHARSET.exec(html.slice(afterHead))?.[0].length ?? 0)
  return `${html.slice(0, insertAt)}<script data-sf-preview-health>${RUNTIME}</script>${html.slice(insertAt)}`
}
