/**
 * Tailwind v3's per-process context caches (untyped internal CJS module). The
 * Convex site-CSS compiler (`convex/lib/site_css_compile.ts`) clears them
 * after every compile so a warm Node action does not grow with each page.
 * Imported dynamically, the caches are named exports when Node loads the
 * package and only on `default` (the CJS `exports`) in the Convex bundle.
 */
declare module 'tailwindcss-v3/lib/lib/sharedState.js' {
  type TailwindCaches = {
    contextMap?: Map<unknown, unknown>
    configContextMap?: Map<unknown, unknown>
    contextSourcesMap?: Map<unknown, unknown>
    sourceHashMap?: Map<unknown, unknown>
  }
  export const contextMap: TailwindCaches['contextMap']
  export const configContextMap: TailwindCaches['configContextMap']
  export const contextSourcesMap: TailwindCaches['contextSourcesMap']
  export const sourceHashMap: TailwindCaches['sourceHashMap']
  const sharedState: TailwindCaches
  export default sharedState
}
