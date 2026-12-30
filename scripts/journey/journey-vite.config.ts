/**
 * journey-vite.config.ts — the app's real Vite config with live-reload off.
 *
 * Journey tests were failing in a way that looked like a broken Generate
 * button: the click landed, the form's submit event fired, and then nothing
 * happened. The cause was the dev server, not the app. Editing any file the
 * React plugin cannot Fast Refresh — `src/routes/__root.tsx` is one — makes
 * Vite issue a **full page reload**:
 *
 *   hmr invalidate /src/routes/__root.tsx Could not Fast Refresh
 *   page reload src/routes/__root.tsx
 *
 * A reload mid-flow tears down the page and cancels the in-flight request, so
 * the run fails with no error anywhere. While someone is working in the repo
 * that happens constantly, and it makes results non-reproducible.
 *
 * This wraps the real config rather than duplicating it, so journey runs stay
 * faithful to production behaviour and cannot drift from it.
 */
import baseConfig from '../../vite.config'

export default {
  ...baseConfig,
  server: {
    ...baseConfig.server,
    // No websocket client, so nothing can reload the page underneath a run.
    hmr: false,
    // Belt and braces: don't even watch, so an edit mid-run cannot restart the
    // SSR module graph either.
    watch: { ignored: ['**/*'] },
  },
}
