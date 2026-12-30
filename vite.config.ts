import { readFileSync } from 'node:fs'

import { defineConfig, loadEnv, lazyPlugins } from 'vite-plus'
import type { Plugin } from 'vite-plus'
import type { OxfmtConfig } from 'vite-plus/fmt'
import type { OxlintConfig } from 'vite-plus/lint'

import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import { assertNoClientExposedSecrets } from './scripts/assert-no-secret-vite-vars.ts'
import { deploymentSlugFromHostHeader } from './src/features/deployments/server/subdomain-slug-core.ts'
import { isTransientRequestDisconnect } from './src/lib/server/transient-request-disconnect.ts'

// `bun run dev` spawns vite under node, which does NOT inherit bun's auto-loaded
// .env vars. Read the env files directly so the dev image proxy actually has the
// keys (otherwise every image silently falls back to a random picsum photo).
const devEnv = loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), '')
// Merge every loaded var into process.env so server handlers (nitro routes,
// API endpoints, the prompt-language classifier, etc.) see the same keys the
// engine reads. Without this, server-only secrets like GROQ_API_KEY are present
// in .env.local but never reach the server process, silently breaking any
// handler that reads process.env.GROQ_API_KEY at request time.
for (const [key, value] of Object.entries(devEnv)) {
  if (process.env[key] === undefined) process.env[key] = value
}
const PEXELS_API_KEY = devEnv.PEXELS_API_KEY || process.env.PEXELS_API_KEY || ''
const UNSPLASH_ACCESS_KEY =
  devEnv.UNSPLASH_ACCESS_KEY || process.env.UNSPLASH_ACCESS_KEY || ''

type PexelsPhoto = {
  src?: {
    large?: string
    large2x?: string
    original?: string
    medium?: string
  }
}

type PexelsResponse = {
  photos?: PexelsPhoto[]
}

function clampInt(
  value: string | null,
  fallback: number,
  min: number,
  max: number,
) {
  const parsed = Number.parseInt(value ?? '', 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(parsed, min), max)
}

function orientationFromSize(
  w: number,
  h: number,
): 'landscape' | 'portrait' | 'square' {
  const ratio = w / h
  if (ratio > 1.15) return 'landscape'
  if (ratio < 0.87) return 'portrait'
  return 'square'
}

function seedIndex(seed: string, length: number) {
  if (length <= 1) return 0
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return hash % length
}

function picsumUrl(query: string, w: number, h: number) {
  const seed =
    query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'image'
  return `https://picsum.photos/seed/${seed}/${w}/${h}`
}

function choosePhotoUrl(photo: PexelsPhoto | undefined, w: number, h: number) {
  if (!photo?.src) return null
  if (w > 1200 || h > 1200)
    return (
      photo.src.original ??
      photo.src.large2x ??
      photo.src.large ??
      photo.src.medium ??
      null
    )
  if (w > 800 || h > 800)
    return (
      photo.src.large2x ??
      photo.src.large ??
      photo.src.original ??
      photo.src.medium ??
      null
    )
  if (w > 400 || h > 400)
    return (
      photo.src.large ??
      photo.src.large2x ??
      photo.src.medium ??
      photo.src.original ??
      null
    )
  return (
    photo.src.medium ??
    photo.src.large ??
    photo.src.large2x ??
    photo.src.original ??
    null
  )
}

type UnsplashPhoto = {
  urls?: { raw?: string; full?: string; regular?: string; small?: string }
}
type UnsplashResponse = { results?: UnsplashPhoto[] }

async function searchPexels(query: string, w: number, h: number, seed: string) {
  if (!PEXELS_API_KEY) return null
  const pexelsUrl = new URL('https://api.pexels.com/v1/search')
  pexelsUrl.searchParams.set('query', query.slice(0, 96))
  pexelsUrl.searchParams.set('per_page', '15')
  pexelsUrl.searchParams.set('orientation', orientationFromSize(w, h))
  try {
    const response = await fetch(pexelsUrl, {
      headers: { Authorization: PEXELS_API_KEY },
    })
    if (!response.ok) return null
    const data = (await response.json()) as PexelsResponse
    const photos = data.photos ?? []
    if (!photos.length) return null
    const photo = photos[seedIndex(seed, photos.length)]
    return choosePhotoUrl(photo, w, h)
  } catch {
    return null
  }
}

async function searchUnsplash(
  query: string,
  w: number,
  h: number,
  seed: string,
) {
  if (!UNSPLASH_ACCESS_KEY) return null
  const unsplashUrl = new URL('https://api.unsplash.com/search/photos')
  unsplashUrl.searchParams.set('query', query.slice(0, 96))
  unsplashUrl.searchParams.set('per_page', '15')
  unsplashUrl.searchParams.set('orientation', orientationFromSize(w, h))
  try {
    const response = await fetch(unsplashUrl, {
      headers: { Authorization: `Client-ID ${UNSPLASH_ACCESS_KEY}` },
    })
    if (!response.ok) return null
    const data = (await response.json()) as UnsplashResponse
    const results = data.results ?? []
    if (!results.length) return null
    const photo = results[seedIndex(seed, results.length)]
    const base =
      photo?.urls?.regular ??
      photo?.urls?.small ??
      photo?.urls?.full ??
      photo?.urls?.raw
    if (!base) return null
    const targetW = Math.min(Math.max(w, 400), 2400)
    const targetH = Math.min(Math.max(h, 300), 1600)
    return `${base}&w=${targetW}&h=${targetH}&fit=crop`
  } catch {
    return null
  }
}

async function resolvePexelsUrl(requestUrl: string) {
  const url = new URL(requestUrl, 'http://localhost/api/pexels')
  const query =
    (url.searchParams.get('query') ?? url.searchParams.get('q') ?? '').trim() ||
    'nature'
  const w = clampInt(url.searchParams.get('w'), 800, 100, 2400)
  const h = clampInt(url.searchParams.get('h'), 600, 100, 2400)
  const seed = url.searchParams.get('seed') ?? query
  const fallback = picsumUrl(query, w, h)

  return (
    (await searchPexels(query, w, h, seed)) ??
    (await searchUnsplash(query, w, h, seed)) ??
    fallback
  )
}

// Bundled CJS dependencies (notably `typescript`, pulled in by the export
// builders) reference the CommonJS globals `__filename` / `__dirname`. In the
// Nitro `nodeServer` ESM output those identifiers are undefined, so the first use
// throws `ReferenceError: __filename is not defined in ES module scope` and every
// SSR request that touches an export builder 500s. Inject per-chunk definitions so
// the free identifiers resolve to the running module's path. Only chunks that
// actually reference the globals are touched, and any chunk that already declares
// them is skipped to avoid a redeclaration SyntaxError.
function cjsDirnameShim() {
  return {
    name: 'ship-fast-cjs-dirname-shim',
    renderChunk(code: string) {
      if (!/(?<![.\w])__(?:filename|dirname)\b/.test(code)) return null
      if (/(?:const|let|var)\s+__(?:filename|dirname)\b/.test(code)) return null
      const shim =
        "import { fileURLToPath as __shimFileURLToPath } from 'node:url'\n" +
        'const __filename = __shimFileURLToPath(import.meta.url)\n' +
        "const __dirname = __filename.slice(0, Math.max(0, __filename.lastIndexOf('/')))\n"
      return { code: shim + code, map: null }
    },
  }
}

function pexelsDevApi(): Plugin {
  return {
    name: 'ship-fast-pexels-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/pexels', async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next()
          return
        }

        // Delegate to the real route handler so the Pollinations proxy +
        // caching path runs in dev too. The inline Pexels/Unsplash resolver
        // below is kept only as a fallback if the route handler import fails
        // (e.g. during a broken HMR state).
        try {
          const { createPexelsPreviewImageResponse } =
            await import('./src/features/media/server/pexels-preview-image.ts')
          const host = req.headers.host ?? 'localhost:3000'
          const request = new Request(
            new URL(req.url ?? '', `http://${host}/api/pexels`),
            {
              method: req.method,
            },
          )
          const response = await createPexelsPreviewImageResponse(request)
          res.statusCode = response.status
          response.headers.forEach((value, key) => {
            res.setHeader(key, value)
          })
          if (req.method === 'HEAD') {
            res.end()
            return
          }
          res.end(Buffer.from(await response.arrayBuffer()))
          return
        } catch (error) {
          console.error(
            '[pexels-dev-api] route handler failed, falling back to inline resolver:',
            error,
          )
        }

        const photoUrl = await resolvePexelsUrl(req.url ?? '')
        res.statusCode = 302
        res.setHeader('Location', photoUrl)
        res.setHeader(
          'Cache-Control',
          'public, max-age=3600, stale-while-revalidate=86400',
        )
        res.end()
      })
    },
  }
}

function logrocketDevProxy(): Plugin {
  return {
    name: 'ship-fast-logrocket-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const requestUrl = new URL(req.url ?? '', 'http://localhost/')
        if (!requestUrl.pathname.startsWith('/api/logrocket/')) {
          next()
          return
        }

        try {
          const bodyChunks: Buffer[] = []
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            for await (const chunk of req) bodyChunks.push(chunk as Buffer)
          }
          const { buildLogRocketProxyRequest, proxyLogRocketRequest } =
            await import('./src/features/logrocket/server/logrocket-proxy.ts')
          const proxyReq = buildLogRocketProxyRequest({
            method: req.method,
            url: req.url,
            headers: req.headers as Record<
              string,
              string | string[] | undefined
            >,
            body: bodyChunks.length > 0 ? Buffer.concat(bodyChunks) : undefined,
          })
          const proxyRes = await proxyLogRocketRequest(proxyReq)
          res.statusCode = proxyRes.status
          proxyRes.headers.forEach((value, key) => {
            res.setHeader(key, value)
          })
          const body = await proxyRes.arrayBuffer()
          res.end(Buffer.from(body))
        } catch (error) {
          res.statusCode = 502
          res.end('LogRocket proxy error')
        }
      })
    },
  }
}

function galleryImageRouteDevProxy(): Plugin {
  return {
    name: 'ship-fast-gallery-image-route-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next()
          return
        }

        const requestUrl = new URL(req.url ?? '', 'http://localhost/')
        if (!requestUrl.pathname.startsWith('/api/images/')) {
          next()
          return
        }

        if (requestUrl.searchParams.has('__gallery_image_bypass')) {
          next()
          return
        }

        const parts = requestUrl.pathname.split('/').filter(Boolean)
        const sessionId = parts[2]
        if (!sessionId) {
          next()
          return
        }

        try {
          const host = req.headers.host ?? 'localhost:3000'
          const forwardedUrl = new URL(
            `/api/images/${encodeURIComponent(sessionId)}`,
            `http://${host}`,
          )
          requestUrl.searchParams.forEach((value, key) => {
            if (key !== '__gallery_image_bypass') {
              forwardedUrl.searchParams.append(key, value)
            }
          })
          forwardedUrl.searchParams.set('__gallery_image_bypass', '1')

          const forwardedHeaders = new Headers()
          Object.entries(req.headers).forEach(([key, value]) => {
            if (
              value === undefined ||
              key === 'host' ||
              key === 'connection' ||
              key === 'content-length' ||
              key === 'sec-fetch-dest'
            ) {
              return
            }
            if (Array.isArray(value)) {
              value.forEach((item) => forwardedHeaders.append(key, item))
              return
            }
            forwardedHeaders.set(key, value)
          })

          // Do NOT follow redirects: the route handler returns 302 to a
          // Convex storage URL so the browser can cache the PNG directly.
          // Following the redirect here would (a) proxy every image load
          // through our server and (b) turn a dead-storage 302 into a 404
          // that the browser can't distinguish from a missing route.
          const response = await fetch(forwardedUrl, {
            headers: forwardedHeaders,
            method: req.method,
            redirect: 'manual',
          })

          res.statusCode = response.status
          response.headers.forEach((value, key) => {
            res.setHeader(key, value)
          })

          if (req.method === 'HEAD' || response.status === 302) {
            res.end()
            return
          }

          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (error) {
          if (isTransientRequestDisconnect(error)) {
            // Browser image requests are routinely cancelled during preview
            // refreshes and navigation. Do not promote that expected socket
            // lifecycle to Vite's fatal error overlay.
            if (!res.writableEnded && !res.destroyed) {
              res.statusCode = 499
              res.end()
            }
            return
          }
          next(error)
        }
      })
    },
  }
}

// --- Subdomain rewrite (dev server) -----------------------------------------
// TanStack Router's `rewrite.input` only receives a URL object whose host is
// `localhost:3000` in the Vite dev server — it cannot see the `Host` header
// that carries the deployment subdomain. This middleware rewrites `req.url`
// from `/<path>` to `/deployed/<slug>/<path>` BEFORE the Nitro/TanStack handler
// sees it, so SSR matches the `/deployed/$slug/$` route. The router's
// `rewrite.output` then maps the internal path back to `/<path>` for the
// browser URL. In production, a Nitro middleware does the same thing (see
// `server/middleware/subdomain-rewrite.ts`).
const SUBDOMAIN_BASE_DOMAIN = (
  devEnv.NEXT_PUBLIC_BASE_DOMAIN ||
  process.env.NEXT_PUBLIC_BASE_DOMAIN ||
  'ship-fast.ai'
)
  .toLowerCase()
  .replace(/^\.+|\.+$/g, '')
const SUBDOMAIN_RESERVED_EXACT_PATHS = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
])
const SUBDOMAIN_RESERVED_PATH_PREFIXES = [
  '/api/',
  '/export/',
  // Vite dev server internal asset paths — must not be rewritten
  '/@',
  '/src/',
  '/node_modules/',
  '/favicon',
  // App source modules served by Vite — must not be rewritten
  '/convex/',
  '/packages/',
  '/lib/',
  '/medusa-backend/',
]
const SUBDOMAIN_INTERNAL_PREFIX = '/deployed/'
// File extensions that indicate a static asset, not a route — skip rewrite.
// Route paths never have file extensions.
const SUBDOMAIN_ASSET_EXTENSION = /\.[a-zA-Z0-9]{1,8}$/

function subdomainRewriteDevMiddleware(): Plugin {
  return {
    name: 'ship-fast-subdomain-rewrite-dev',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next()
          return
        }
        const forwardedHost = req.headers['x-forwarded-host'] as
          | string
          | undefined
        const host = forwardedHost ?? req.headers.host ?? ''
        const slug = deploymentSlugFromHostHeader(host, SUBDOMAIN_BASE_DOMAIN)
        if (slug === undefined) {
          next()
          return
        }
        const pathname = req.url ?? '/'
        const queryIndex = pathname.indexOf('?')
        const path =
          queryIndex === -1 ? pathname : pathname.slice(0, queryIndex)
        const query = queryIndex === -1 ? '' : pathname.slice(queryIndex)
        if (path.startsWith(SUBDOMAIN_INTERNAL_PREFIX)) {
          next()
          return
        }
        if (SUBDOMAIN_RESERVED_EXACT_PATHS.has(path)) {
          next()
          return
        }
        for (const prefix of SUBDOMAIN_RESERVED_PATH_PREFIXES) {
          if (path.startsWith(prefix)) {
            next()
            return
          }
        }
        // Skip paths with file extensions — they're static assets, not routes
        if (SUBDOMAIN_ASSET_EXTENSION.test(path)) {
          next()
          return
        }
        const rest = path === '/' ? '' : path
        req.url = `/deployed/${slug}${rest}${query}`
        next()
      })
    },
  }
}

/**
 * `envPrefix` inlines every VITE_/NEXT_PUBLIC_ variable into the public
 * bundle. Fail the build rather than silently publish a credential that was
 * given the wrong prefix.
 */
function clientSecretExposureGuard(): Plugin {
  return {
    name: 'ship-fast-client-secret-exposure-guard',
    enforce: 'pre',
    config() {
      assertNoClientExposedSecrets()
    },
  }
}

export const nitroServerExternalDependencies: string[] = ['@sentry/*']

// Oxc config lives in .oxlintrc.json / .oxfmtrc.json so the oxc IDE
// extension, standalone oxlint/oxfmt, and `vp lint`/`vp fmt` all share one
// source of truth. Only vite-plus-specific keys stay inline here.
const oxlintrc = JSON.parse(
  readFileSync(new URL('./.oxlintrc.json', import.meta.url), 'utf8'),
) as OxlintConfig
const oxfmtrc = JSON.parse(
  readFileSync(new URL('./.oxfmtrc.json', import.meta.url), 'utf8'),
) as OxfmtConfig

const config = defineConfig({
  lint: {
    ...oxlintrc,
    options: {
      typeAware: true,
      typeCheck: false,
    },
    rules: {
      ...oxlintrc.rules,
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    jsPlugins: [
      {
        name: 'vite-plus',
        specifier: 'vite-plus/oxlint-plugin',
      },
    ],
  },
  fmt: oxfmtrc,
  define: {
    'import.meta.env.MEDUSA_BACKEND_URL': JSON.stringify(
      devEnv.MEDUSA_BACKEND_URL || process.env.MEDUSA_BACKEND_URL || '',
    ),
    // site-config.ts reads BASE_DOMAIN via process.env.NEXT_PUBLIC_BASE_DOMAIN.
    // Vite's envPrefix only exposes vars via import.meta.env, not process.env,
    // so explicitly define it for the client bundle.
    'process.env.NEXT_PUBLIC_BASE_DOMAIN': JSON.stringify(
      devEnv.NEXT_PUBLIC_BASE_DOMAIN ||
        process.env.NEXT_PUBLIC_BASE_DOMAIN ||
        'ship-fast.ai',
    ),
    // Release SHA (git commit) — inlined at build time so LogRocket.init can
    // tag sessions with the release that matches uploaded sourcemaps. The
    // build env sets RELEASE_SHA (or SOURCE_COMMIT); we expose it as
    // VITE_RELEASE_SHA for import.meta.env access in logrocket-init.ts.
    'import.meta.env.VITE_RELEASE_SHA': JSON.stringify(
      devEnv.VITE_RELEASE_SHA ||
        devEnv.RELEASE_SHA ||
        process.env.RELEASE_SHA ||
        process.env.SOURCE_COMMIT ||
        '',
    ),
  },
  envPrefix: [
    'VITE_',
    'NEXT_PUBLIC_',
    'MEDUSA_ADMIN_URL',
    'MEDUSA_STOREFRONT_',
    'MEDUSA_PUBLISHABLE_',
  ],
  resolve: { tsconfigPaths: true },
  ssr: {
    external: nitroServerExternalDependencies,
  },
  // The rolldown SSR build splits the router module into a cyclic chunk pair:
  // a facade chunk re-exports `router_exports` from the router chunk while the
  // router chunk imports shared helpers (incl. `__exportAll`) back from the
  // facade. The server entry dynamically imports the facade, so the router
  // chunk's body runs before the facade defines the hoisted helper and every
  // SSR request dies with "TypeError: __exportAll is not a function" (took
  // staging down on 2026-08-31). A server bundle gains nothing from
  // code-splitting — inline all dynamic imports into a single SSR chunk so no
  // cross-chunk cycle can exist. Client chunking is unaffected.
  environments: {
    ssr: {
      // NOTE: `process.env.SHARE_BONUS_MUTATION_SECRET` is deliberately NOT
      // defined here.
      //
      // It used to be inlined at build time with an `|| ''` fallback, on the
      // theory that baking it in meant the host did not need to set it. That
      // is wrong twice over:
      //
      // 1. CI deliberately builds with public keys only (see the `build.env`
      //    step in build-image.yml: "no CLERK_SECRET_KEY/Stripe/etc. which
      //    must never be baked"), so the dev/prod image was built WITHOUT the
      //    secret and the `|| ''` fallback baked an empty string into the
      //    bundle. Because a `define` is a textual replacement, the runtime
      //    container env was then never consulted: every secret-gated route
      //    answered 403 forever, with a correctly-set container env sitting
      //    right there. That silently disabled /api/video/trigger,
      //    /api/flywheel/screen and /api/clear-prompt-cache.
      // 2. It published a shared secret inside the shipped image.
      //
      // Leaving it undefined keeps it a runtime read -- `process.env.APP_BASE_URL`
      // is already built this way and resolves correctly at runtime -- and
      // Vite only inlines `envPrefix` vars into the client bundle, so there is
      // no browser-exposure risk either.
      define: {
        // Baked release identity for /api/health. The .output/release-sha file
        // fallback doesn't work in the Nitro bundle (node:fs is stubbed by
        // unenv, so readFileSync throws and resolveReleaseIdentifier reports
        // 'unknown'). CI passes RELEASE_SHA via nixpacks -e; Dokploy builds
        // leave it unset → '' → same fallback chain as before.
        'process.env.RELEASE_SHA': JSON.stringify(
          devEnv.RELEASE_SHA || process.env.RELEASE_SHA || '',
        ),
      },
      build: {
        rolldownOptions: {
          output: { codeSplitting: false },
        },
      },
    },
  },
  server: {
    allowedHosts: ['.ship-fast.ai', '.ship-fast.test'],
    hmr: {
      // AbortError from node:_http_server fires when the browser cancels
      // in-flight requests during HMR updates (typing → save → reload).
      // The overlay interrupts typing; errors still surface in the console.
      overlay: false,
    },
  },
  // esbuild pulls in fsevents (native macOS binary) which Vite's rolldown
  // optimizer cannot parse as UTF-8. Exclude from dep pre-bundling.
  // srvx/node is imported by nitro's #nitro/virtual/routing virtual module in
  // dev — include it so Vite's dep optimizer pre-bundles the subpath export
  // and the dev environment can resolve it.
  optimizeDeps: {
    exclude: ['esbuild', 'fsevents'],
    include: ['srvx/node'],
  },
  build: {
    // External .map files with NO sourceMappingURL comment in the served
    // chunks: nothing public references a map (no DevTools 404s, nothing
    // advertised), and the served files are exactly what Nitro's asset
    // manifest and precompressed copies describe. LogRocket needs the comment
    // to pair chunks with maps, so `bun run build` (scripts/sourcemap-stash.mjs)
    // moves the maps out of .output/public and keeps private chunk copies
    // carrying the comment; CI uploads those (scripts/upload-sourcemaps.mjs).
    sourcemap: 'hidden',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [],
        },
      },
    },
  },
  plugins: lazyPlugins(() => [
    clientSecretExposureGuard(),
    devtools(),
    pexelsDevApi(),
    logrocketDevProxy(),
    galleryImageRouteDevProxy(),
    subdomainRewriteDevMiddleware(),
    nitro({
      rollupConfig: {
        external: nitroServerExternalDependencies,
        plugins: [cjsDirnameShim()],
      },
      // Pre-compress every public asset at build time. Without this the node
      // server ships `/assets/*` raw: the client bundle was going out at 670KB
      // instead of 205KB gzip / 175KB brotli, and `styles.css` at 415KB
      // instead of 62KB (6.6x). On a normal connection that alone pushed
      // first-contentful-paint on `/generate/:id` to 13s. Pre-compressing at
      // build time (rather than per-request) costs zero runtime CPU and lets
      // brotli run at max quality.
      compressPublicAssets: { gzip: true, brotli: true },
      preset: 'nodeServer',
      serverDir: './server',
      // Nitro scans `server/**/*.{ts,tsx,...}` and imports every match as a
      // middleware/route handler. Co-located `*.test.*` files call `vi.mock()`
      // at module top level, which explodes outside a vitest runner
      // ("Vitest mocker was not initialized"). Exclude test files from the
      // scan so they never enter the app bundle.
      ignore: ['**/*.test.{ts,tsx,js,jsx}', '**/*.spec.{ts,tsx,js,jsx}'],
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ]),
})

export default config
