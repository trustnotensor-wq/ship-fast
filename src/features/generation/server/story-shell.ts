import {
  STORY_SLOT,
  type StoryPlan,
} from '@/features/generation/server/story-contract'

const escape = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  )

/** The story owns all narrative and actions. Assembly supplies document chrome. */
export const createStoryLanding = (
  plan: StoryPlan,
  language = 'en',
  pages: string[] = [],
): string => `<!doctype html>
<html lang="${escape(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(plan.title)}</title><meta name="description" content="${escape(plan.premise)}">
<style>body{margin:0;background:${plan.palette.background};color:${plan.palette.foreground}}.sf-shell-nav,.sf-shell-footer{display:flex;align-items:center;justify-content:space-between;gap:24px;flex-wrap:wrap;padding:20px clamp(20px,5vw,80px);font:13px/1.5 ui-sans-serif,sans-serif}.sf-shell-nav{border-bottom:1px solid color-mix(in srgb,currentColor 14%,transparent)}.sf-shell-nav a,.sf-shell-footer a{color:inherit;text-decoration:none}.sf-shell-nav a:hover,.sf-shell-footer a:hover{text-decoration:underline}.sf-shell-brand{display:inline-flex;align-items:center;gap:10px;max-width:100%;min-width:0;font-weight:750;letter-spacing:-.025em}.sf-shell-logo{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none}.sf-shell-logo:empty{display:none}.sf-shell-logo img{display:block;width:100%;height:100%;object-fit:contain}.sf-shell-links{display:flex;gap:20px;flex-wrap:wrap}.sf-shell-footer{border-top:1px solid color-mix(in srgb,currentColor 14%,transparent)}.sf-shell-skip{position:absolute;left:20px;top:-100px}.sf-shell-skip:focus{top:10px;z-index:99;background:${plan.palette.background};color:${plan.palette.foreground};padding:12px}</style></head>
<body><a class="sf-shell-skip" href="#sf-story">Skip to story</a><header class="sf-shell-nav" id="top"><a class="sf-shell-brand" href="#top"><span class="sf-shell-logo" data-slot="logo-image" aria-hidden="true"></span><span>${escape(plan.title)}</span></a><nav class="sf-shell-links" aria-label="Main navigation">${pages
  .filter((path) => /^\/[\w/-]+$/.test(path))
  .map(
    (path) =>
      `<a href="${escape(path)}">${escape(path.split('/').filter(Boolean).at(-1)!.replace(/-/g, ' '))}</a>`,
  )
  .join(
    '',
  )}</nav></header><main>${STORY_SLOT}</main><footer class="sf-shell-footer"><span>${escape(plan.title)}</span><a href="#top">↑ Back to top</a></footer></body></html>`
