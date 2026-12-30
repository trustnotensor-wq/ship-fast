/**
 * Stable Export Builder
 *
 * This is the main entry point for building exports from stable artifacts.
 * It replaces buildGeneratedArtifactFiles for the decoupled path.
 */

import {
  createLlmsTxt,
  createRobotsTxt,
  createSitemapXml,
  ensureLlmsDiscoveryLink,
  extractExportMetadata,
  normalizeSiteUrl,
} from './html-export-files'
import type { BuiltExport } from './export-types'
import { generateConvexBackend } from '@ship-fast/engine/genui/convex-codegen.js'
import type {
  LakebedDefinition,
  LakebedField,
} from '@ship-fast/engine/genui/types.js'
import { buildLakebedProjectFilesFromHtml } from './lakebed-html-project-builder'
import { buildStableHtmlExport } from './stable-html-export-builder'
import {
  artifactSitePages,
  HOME_ROUTE,
  pageHtmlFilePath,
  subpageRouteSegments,
} from './site-pages'
import { createZipBuffer } from './zip-builder'
import type {
  StableExportInput,
  StableSitePage,
} from './stable-artifact-contract'
import { validateStableArtifact } from './stable-artifact-contract'

/**
 * Build export files from a stable artifact
 * This is the decoupled version that doesn't depend on engine internals
 */
export async function buildExportFromStableArtifact(
  input: StableExportInput,
): Promise<{ files: Record<string, string>; download?: BuiltExport }> {
  // Validate the stable artifact
  const validation = validateStableArtifact(input.artifact)
  if (!validation.valid) {
    throw new Error(
      `Invalid stable artifact: ${validation.errors?.join(', ') ?? 'unknown error'}`,
    )
  }

  const { artifact, sessionId, target } = input

  if (target === 'html') {
    // buildStableHtmlExport produces each complete HTML document using
    // buildHtmlAppHtml — the same single source of truth as the dashboard
    // preview and gallery screenshot. Badge is already injected there.
    await input.onProgress?.('loading-generator')
    return await buildStaticHtmlSite(input)
  }

  await input.onProgress?.('loading-generator')
  if (target === 'lakebed') {
    return await buildLakebedProjectFilesFromHtml({
      html: artifact.html,
      ...(artifact.pages === undefined ? {} : { pages: artifact.pages }),
      sessionId,
      ...(artifact.siteSpecJson ? { siteSpecJson: artifact.siteSpecJson } : {}),
    })
  }

  if (target === 'convex') {
    const lakebed = parseLakebedDefinition(artifact.siteSpecJson)
    const generated = generateConvexBackend(
      lakebed,
      artifact.lakebedData?.seedData,
    )
    const projectName = artifact.siteSpec?.projectName ?? sessionId
    return {
      files: {
        ...generated,
        'site-spec.json': artifact.siteSpecJson ?? JSON.stringify({ lakebed }),
        'README.md': `# ${projectName}\n\nGenerated Convex backend for the Lakebed data contract.\n`,
      },
    }
  }

  return { files: buildStaticFrameworkFiles(input) }
}

/**
 * Static HTML site: `index.html` for home plus `<route>/index.html` for every
 * subpage, so the root-absolute in-site links (`/about`) resolve on any static
 * file server. A single-page site downloads as one `.html` file; a multi-page
 * site downloads as a zip of the whole directory.
 */
async function buildStaticHtmlSite(
  input: StableExportInput,
): Promise<{ files: Record<string, string>; download: BuiltExport }> {
  const { artifact } = input
  const pages = artifactSitePages(artifact)
  const files: Record<string, string> = {}
  let homeDownload: BuiltExport | undefined
  for (const page of pages) {
    const built = await buildStableHtmlExport({
      artifact: { ...artifact, html: page.html },
      sessionId: input.sessionId,
      theme: input.theme,
      includeBadge: input.includeBadge,
      prompt: input.prompt,
      formatCache: input.formatCache,
      target: 'html',
      selectedBrandLogo: input.selectedBrandLogo,
    })
    if (typeof built.body !== 'string' || !built.body.trim()) {
      throw new Error(
        `HTML export did not produce an HTML document for ${page.route}`,
      )
    }
    const html = ensureLlmsDiscoveryLink(built.body)
    files[pageHtmlFilePath(page.route)] = html
    if (page.route === HOME_ROUTE) homeDownload = { ...built, body: html }
  }
  if (homeDownload === undefined || typeof homeDownload.body !== 'string') {
    throw new Error('HTML export did not produce an HTML document')
  }

  // Auxiliary files (robots, sitemap, llms.txt) list every real page route.
  const publicRoutes = pages.map((page) => page.route)
  const siteUrl = normalizeSiteUrl(artifact.seo?.siteUrl)
  const metadataSiteUrl = siteUrl ?? 'https://example.com'
  const metadata = extractExportMetadata(homeDownload.body)
  const multiPage = pages.length > 1
  files['README.md'] = multiPage
    ? `# Static website

Serve this directory with any static file server (for example \`bunx serve .\`).
Each page lives at \`<route>/index.html\` and in-site links use root-absolute
routes, so open the site through the server rather than as a local file.
`
    : `# Static website

Open \`index.html\` in a browser or serve this directory with any static file server.
`
  files['robots.txt'] = createRobotsTxt(metadataSiteUrl)
  files['sitemap.xml'] = createSitemapXml(metadataSiteUrl, publicRoutes)
  files['llms.txt'] = createLlmsTxt(metadataSiteUrl, metadata, publicRoutes)

  if (!multiPage) return { files, download: homeDownload }
  return {
    files,
    download: {
      body: createZipBuffer(files),
      contentType: 'application/zip',
      filename: `${homeDownload.filename.replace(/\.html$/i, '')}-html.zip`,
      fileCount: Object.keys(files).length,
    },
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const parseLakebedDefinition = (
  json: string | undefined,
): LakebedDefinition => {
  if (!json?.trim()) return { tables: [], queries: [], mutations: [] }
  try {
    const parsed: unknown = JSON.parse(json)
    const lakebed = isRecord(parsed) ? parsed.lakebed : undefined
    if (!isRecord(lakebed)) return { tables: [], queries: [], mutations: [] }

    const tables = Array.isArray(lakebed.tables)
      ? lakebed.tables.flatMap(
          (table): Array<LakebedDefinition['tables'][number]> => {
            if (!isRecord(table) || typeof table.name !== 'string') return []
            const fields: Record<string, LakebedField> = {}
            if (isRecord(table.fields)) {
              for (const [name, value] of Object.entries(table.fields)) {
                if (!isRecord(value)) continue
                const type = value.type === 'number' ? 'number' : 'string'
                const defaultValue =
                  type === 'number'
                    ? typeof value.default === 'number'
                      ? value.default
                      : 0
                    : typeof value.default === 'string'
                      ? value.default
                      : ''
                fields[name] = {
                  type,
                  default: defaultValue,
                  seedFromProps: value.seedFromProps === true,
                }
              }
            }
            return [{ name: table.name, fields }]
          },
        )
      : []
    const operations = (key: 'queries' | 'mutations') =>
      Array.isArray(lakebed[key])
        ? lakebed[key].flatMap(
            (operation): Array<LakebedDefinition[typeof key][number]> => {
              if (
                !isRecord(operation) ||
                typeof operation.name !== 'string' ||
                typeof operation.table !== 'string'
              )
                return []
              return [
                {
                  name: operation.name,
                  table: operation.table,
                  body:
                    typeof operation.body === 'string' ? operation.body : '',
                },
              ]
            },
          )
        : []

    return {
      tables,
      queries: operations('queries'),
      mutations: operations('mutations'),
    }
  } catch {
    return { tables: [], queries: [], mutations: [] }
  }
}

function escapeForTemplate(value: string): string {
  return JSON.stringify(value).replaceAll('</script>', '<\\/script>')
}

/** postMessage type the in-frame bridge sends to the app shell. */
const NAVIGATE_MESSAGE = 'ship-fast:navigate'

/**
 * Framework exports render each page inside a sandboxed `srcDoc` iframe. A
 * root-absolute link there would load the whole app *inside* the frame, so
 * this bridge (injected into every page) turns in-site link clicks into a
 * message the app shell answers with a client-side route change, and keeps
 * same-page `#section` links scrolling inside the frame.
 */
function framePageNavigationBridge(route: string, routes: string[]): string {
  const script = `(function(){var routes=${JSON.stringify(routes)};var current=${JSON.stringify(route)};function scrollToHash(hash){var id=decodeURIComponent((hash||'').slice(1));var el=id&&document.getElementById(id);if(el)el.scrollIntoView({behavior:'smooth',block:'start'});else if(!id)window.scrollTo({top:0,behavior:'smooth'});}document.addEventListener('click',function(event){if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;var link=event.target&&event.target.closest?event.target.closest('a[href]'):null;if(!link||(link.target&&link.target!=='_self')||link.hasAttribute('download'))return;var href=link.getAttribute('href')||'';if(href.charAt(0)==='#'){event.preventDefault();scrollToHash(href);return;}if(href.charAt(0)!=='/'||href.charAt(1)==='/')return;var url=new URL(href,'https://site.invalid');var path=url.pathname.replace(/\\/+$/,'')||'/';if(routes.indexOf(path)<0)return;event.preventDefault();if(path===current){scrollToHash(url.hash);return;}parent.postMessage({type:${JSON.stringify(NAVIGATE_MESSAGE)},route:path,hash:url.hash},'*');});})();`
  return `<script data-ship-fast-frame-navigation>${script}</script>`
}

function withFrameNavigationBridge(
  html: string,
  route: string,
  routes: string[],
): string {
  const bridge = framePageNavigationBridge(route, routes)
  return /<\/body>/i.test(html)
    ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${bridge}</body>`)
    : `${html}${bridge}`
}

function buildStaticFrameworkFiles(
  input: StableExportInput,
): Record<string, string> {
  const projectName = input.artifact.siteSpec?.projectName ?? input.sessionId
  const pages = artifactSitePages(input.artifact)
  const routes = pages.map((page) => page.route)
  const frameTitle = JSON.stringify(projectName)
  const pageHtml = (page: StableSitePage) =>
    escapeForTemplate(withFrameNavigationBridge(page.html, page.route, routes))

  if (input.target === 'react') {
    const pageEntries = pages
      .map((page) => `  ${JSON.stringify(page.route)}: ${pageHtml(page)},`)
      .join('\n')
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            scripts: { dev: 'vite', build: 'vite build' },
            dependencies: {
              '@vitejs/plugin-react': '^4.3.1',
              vite: '^5.4.0',
              react: '^18.3.1',
              'react-dom': '^18.3.1',
            },
            devDependencies: {},
          },
          null,
          2,
        ) + '\n',
      'index.html':
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n',
      'src/main.tsx': `import { createRoot } from 'react-dom/client'\nimport { ArtifactPage } from './page'\n\ncreateRoot(document.getElementById('root')!).render(<ArtifactPage />)\n`,
      'src/pages.ts': `/** Every page of the site, keyed by route. */\nexport const ARTIFACT_PAGES: Record<string, string> = {\n${pageEntries}\n}\n`,
      'src/page.tsx': `import { useEffect, useRef, useState } from 'react'\nimport { ARTIFACT_PAGES } from './pages'\n\nconst normalizeRoute = (pathname: string) => pathname.replace(/\\/+$/, '') || '/'\nconst pageRoute = (pathname: string) => {\n  const route = normalizeRoute(pathname)\n  return route in ARTIFACT_PAGES ? route : '/'\n}\n\n/** Minimal router: one sandboxed frame per page, switched by pathname. */\nexport const ArtifactPage = () => {\n  const frame = useRef<HTMLIFrameElement>(null)\n  const [route, setRoute] = useState(() => pageRoute(window.location.pathname))\n  useEffect(() => {\n    const onPopState = () => setRoute(pageRoute(window.location.pathname))\n    const onMessage = (event: MessageEvent) => {\n      const data: unknown = event.data\n      if (event.source !== frame.current?.contentWindow || typeof data !== 'object' || data === null) return\n      const { type, route: next, hash } = data as { type?: unknown; route?: unknown; hash?: unknown }\n      if (type !== ${JSON.stringify(NAVIGATE_MESSAGE)} || typeof next !== 'string' || !(next in ARTIFACT_PAGES)) return\n      window.history.pushState(null, '', next + (typeof hash === 'string' ? hash : ''))\n      setRoute(next)\n      window.scrollTo(0, 0)\n    }\n    window.addEventListener('popstate', onPopState)\n    window.addEventListener('message', onMessage)\n    return () => {\n      window.removeEventListener('popstate', onPopState)\n      window.removeEventListener('message', onMessage)\n    }\n  }, [])\n  return <iframe key={route} ref={frame} title=${frameTitle} srcDoc={ARTIFACT_PAGES[route]} sandbox="allow-forms allow-popups allow-scripts" style={{ border: 0, height: '100vh', width: '100%' }} />\n}\n`,
      'README.md': `# ${projectName}\n\nFinal-HTML React export with ${pages.length} page${pages.length === 1 ? '' : 's'} (${routes.join(', ')}). Run \`bun install && bun run dev\`.\n`,
    }
  }

  const files: Record<string, string> = {
    'package.json':
      JSON.stringify(
        {
          name: projectName,
          private: true,
          scripts: {
            dev: 'next dev --turbopack',
            build: 'next build',
            start: 'next start',
          },
          dependencies: {
            next: '^15.0.0',
            react: '^19.0.0',
            'react-dom': '^19.0.0',
          },
        },
        null,
        2,
      ) + '\n',
    'app/layout.tsx': `import type { ReactNode } from 'react'\n\nexport default function Layout({ children }: { children: ReactNode }) { return <html><body>{children}</body></html> }\n`,
    'app/artifact-frame.tsx': `'use client'\n\nimport { useRouter } from 'next/navigation'\nimport { useEffect, useRef } from 'react'\n\nconst SITE_ROUTES: readonly string[] = ${JSON.stringify(routes)}\n\n/** Renders one page in a sandboxed frame; in-site link clicks inside it become route changes. */\nexport function ArtifactFrame({ html }: { html: string }) {\n  const frame = useRef<HTMLIFrameElement>(null)\n  const router = useRouter()\n  useEffect(() => {\n    const onMessage = (event: MessageEvent) => {\n      const data: unknown = event.data\n      if (event.source !== frame.current?.contentWindow || typeof data !== 'object' || data === null) return\n      const { type, route, hash } = data as { type?: unknown; route?: unknown; hash?: unknown }\n      if (type !== ${JSON.stringify(NAVIGATE_MESSAGE)} || typeof route !== 'string' || !SITE_ROUTES.includes(route)) return\n      router.push(route + (typeof hash === 'string' ? hash : ''))\n    }\n    window.addEventListener('message', onMessage)\n    return () => window.removeEventListener('message', onMessage)\n  }, [router])\n  return <iframe ref={frame} title=${frameTitle} srcDoc={html} sandbox="allow-forms allow-popups allow-scripts" style={{ border: 0, height: '100vh', width: '100%' }} />\n}\n`,
    'README.md': `# ${projectName}\n\nFinal-HTML Next.js export with ${pages.length} page${pages.length === 1 ? '' : 's'} (${routes.join(', ')}). Run \`bun install && bun run dev\`.\n`,
  }
  for (const page of pages) {
    const segments =
      page.route === HOME_ROUTE ? [] : subpageRouteSegments(page.route)
    const filePath = ['app', ...segments, 'page.tsx'].join('/')
    const frameImport = `${segments.length === 0 ? './' : '../'.repeat(segments.length)}artifact-frame`
    files[filePath] =
      `import { ArtifactFrame } from ${JSON.stringify(frameImport)}\n\nconst artifactHtml = ${pageHtml(page)}\n\nexport default function Page() { return <ArtifactFrame html={artifactHtml} /> }\n`
  }
  return files
}

/**
 * Build download response from artifact files
 */
export async function buildDownloadFromStableArtifact(
  input: StableExportInput,
  files: Record<string, string>,
  prebuiltDownload?: BuiltExport,
): Promise<BuiltExport> {
  if (prebuiltDownload !== undefined) return prebuiltDownload

  // A single-page HTML site downloads as its one document; a multi-page
  // HTML site falls through to the zip of every page.
  if (
    input.target === 'html' &&
    artifactSitePages(input.artifact).length === 1
  ) {
    // The HTML is already built from source via buildHtmlAppHtml
    // (same as gallery preview). Fall back to files['index.html'] only.
    return {
      body: files['index.html'] ?? '',
      contentType: 'text/html; charset=utf-8',
      filename: 'index.html',
      fileCount: 1,
    }
  }

  // For other targets, extract title from metadata
  const metadata = extractExportMetadata(input.artifact.html)
  const slugSource =
    input.target === 'lakebed' ? input.sessionId : metadata.title
  const slug =
    slugSource
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'website'

  return {
    body: createZipBuffer(files),
    contentType: 'application/zip',
    filename: `${slug}-${input.target}.zip`,
    fileCount: Object.keys(files).length,
  }
}
