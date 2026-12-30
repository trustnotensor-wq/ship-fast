import { useContext, useEffect, useState } from 'react'

import type { Id } from '../../../../convex/_generated/dataModel'
import { useClonePageNav } from '@/features/clone/hooks/useClonePageNav'
import { useGenerationView } from '@/features/session/hooks/useGenerationView'
import { resolveThemeStyles } from '@ship-fast/engine/theme-apply.js'
import { SessionGeneratedPreview } from '@/features/dashboard/components/SessionGeneratedPreview'
import { PreviewErrorPage } from '@/features/dashboard/components/PreviewErrorPage'
import { PreviewUnavailablePage } from '@/features/dashboard/components/PreviewUnavailablePage'
import { useSubpageSource } from '@/features/generation/hooks/useSubpageSource'
import {
  previewBridgeIdFor,
  siteDocumentUrl,
} from '@/features/generation/lib/preview-document-query'
import { initDwellBeacon } from '@/features/telemetry/client/dwell-beacon'
import { PreviewUrlBridgeContext } from '@/lib/preview-url-bridge'

export const PreviewLoadingPage = ({ label }: { label?: string }) => (
  <main className="fixed inset-0 flex items-center justify-center bg-zinc-950">
    <div className="flex flex-col items-center gap-4">
      <img
        src="/favicon-dark-256x256.png"
        alt="Ship Fast"
        className="h-12 w-12 animate-pulse"
        width="48"
        height="48"
        decoding="async"
      />
      {label ? (
        <div className="flex flex-col items-center gap-2">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
          <div className="font-mono text-xs uppercase tracking-wider text-white/50">
            {label}
          </div>
        </div>
      ) : (
        <div className="h-1 w-32 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-zinc-400" />
        </div>
      )}
    </div>
  </main>
)

type BrandLogoSelection = {
  name: string
  domain: string | null
  brandId: string | null
  icon: string | null
  logo: string | null
}

type SessionPreviewGenerationView = {
  homeModule?: {
    source: string
    status: string
    updatedAt: number
  }
  latestPreview?: {
    html?: string
    siteSpecJson?: string
    compositionSpecJson?: string
    version?: number
  }
  session: {
    sessionId: Id<'sessions'>
    status: string
    previewVersion?: number
    prompt: string
    preferredLanguage?: string
    themeOverride?: string | null
    themeMode?: 'light' | 'dark' | null
    selectedBrandLogo?: BrandLogoSelection | null
  }
  siteSpec?: {
    specJson?: string
  }
}

const readSiteThemeName = (specJson: string | undefined): string | null => {
  if (!specJson) return null
  try {
    const parsed = JSON.parse(specJson) as {
      theme?: unknown
      themeName?: unknown
    }
    const theme = parsed.themeName ?? parsed.theme
    return typeof theme === 'string' ? theme : null
  } catch {
    return null
  }
}

export const SessionPreviewPage = ({
  sessionId,
  serverDocument = false,
}: {
  /** Session id or deployment slug (the route's lookup). */
  sessionId: string
  /**
   * Show the page's server-served document (`/api/site-doc`) from the first
   * render instead of a loader: its frame is in the route's first HTML and
   * loads in parallel with the app, while the generation view arrives.
   */
  serverDocument?: boolean
}) => {
  const generationView = useGenerationView({
    lookup: sessionId,
  }) as SessionPreviewGenerationView | null | undefined
  const resolvedSessionId = generationView?.session.sessionId
  const activeSessionId = resolvedSessionId ?? sessionId
  const clonePageNav = useClonePageNav(activeSessionId)

  // The deployed subdomain provides a PreviewUrlBridgeContext so the URL
  // path (e.g. /about) determines which page to show. The dashboard's
  // /generate/<sessionId> route also provides it. When no bridge is active
  // (exported standalone HTML), pageFromUrl is null and we show the home.
  const urlBridge = useContext(PreviewUrlBridgeContext)
  const pageSlug = urlBridge?.pageFromUrl ?? null

  // Load the subpage from Convex when the URL points to a non-home page.
  // Mirrors the Dashboard's subpage loading pattern.
  const subpageModuleKey = pageSlug ?? ''
  const subpageQuery = useSubpageSource(resolvedSessionId, subpageModuleKey)
  const subpageHtml =
    subpageQuery !== undefined && subpageQuery !== null
      ? subpageQuery.source
      : null

  // A subpage that never shows up (dropped by best-effort validation,
  // never in the planner's union, or just slow) used to loop the
  // "Generating /route…" spinner forever. After a bounded wait, stop
  // waiting and fall through to the normal render path below, which
  // already renders the homepage when subpageHtml is null — a working
  // site beats a permanent dead end.
  const [subpageTimedOut, setSubpageTimedOut] = useState(false)
  useEffect(() => {
    if (pageSlug === null || subpageHtml !== null) {
      setSubpageTimedOut(false)
      return
    }
    const timer = setTimeout(() => setSubpageTimedOut(true), 25_000)
    return () => clearTimeout(timer)
  }, [pageSlug, subpageHtml])

  // Dwell-time telemetry beacon — fires on page hide/unload, sends anonymous
  // dwell duration to /api/telemetry/dwell. Feeds the auto-promote flywheel.
  useEffect(() => {
    if (!activeSessionId) return
    return initDwellBeacon(activeSessionId, { isOwner: false })
  }, [activeSessionId])
  const homeModule = generationView?.homeModule
  const hasRenderableClonePage = Boolean(
    clonePageNav.currentHtml || clonePageNav.currentUrl,
  )
  const hasRenderableHomeSource =
    (typeof homeModule?.source === 'string' &&
      homeModule.source.trim().length > 0) ||
    hasRenderableClonePage
  // Keyed on the route's lookup, not the resolved id, so the frame keeps the
  // same bridge id (and the server document matches it) from the first render.
  const bridgeId = previewBridgeIdFor(sessionId)
  const serverDocumentUrl = serverDocument
    ? siteDocumentUrl(sessionId, pageSlug)
    : null
  // The first revision the frame shows keeps the key the frame had before
  // the data arrived, so a server-document frame is adopted, not remounted;
  // later revisions remount it as before.
  const revision = generationView
    ? `${generationView.homeModule?.updatedAt ?? generationView.session.previewVersion}`
    : null
  const [firstRevision, setFirstRevision] = useState<string | null>(null)
  if (revision !== null && firstRevision === null) setFirstRevision(revision)
  const keyRevision =
    revision === null || revision === firstRevision ? 'first' : revision
  const isPreviewReady =
    generationView?.session.status === 'preview_ready' &&
    hasRenderableHomeSource
  const isPreviewRenderable =
    hasRenderableHomeSource &&
    (isPreviewReady || homeModule?.status === 'running')
  const cloneHomePage =
    clonePageNav.pages.find((page) => page.isHome) ?? clonePageNav.pages[0]
  const activePreviewPage = clonePageNav.isClone
    ? clonePageNav.currentPath || cloneHomePage?.pathname || '/'
    : pageSlug
      ? `/${pageSlug}`
      : '/'

  // Until the page's source is in the browser, show the server's document of
  // it (already loading from the route's first HTML) rather than a loader.
  // Any other outcome — private, in progress, failed, missing page — takes
  // over from the branches below once the data says so.
  const sourcePending =
    generationView === undefined ||
    (generationView !== null && pageSlug !== null && subpageQuery === undefined)
  if (serverDocumentUrl !== null && sourcePending) {
    return (
      <main className="fixed inset-0 overflow-hidden bg-background">
        <SessionGeneratedPreview
          key={`${keyRevision}:${JSON.stringify([sessionId, activePreviewPage, 'en'])}`}
          source=""
          sessionId={activeSessionId}
          bridgeId={bridgeId}
          serverDocumentUrl={serverDocumentUrl}
          deviceMode="desktop"
        />
      </main>
    )
  }

  if (generationView === undefined) {
    return <PreviewLoadingPage />
  }

  if (!generationView) {
    return <PreviewErrorPage />
  }

  if (!isPreviewRenderable) {
    // Not renderable yet is normal for every in-progress status (queued,
    // validating, streaming, homepage_ready, site_spec_ready) — only a
    // genuine 'failed' status is an actual error. Showing the error page
    // during a normal in-progress state read as a broken generation.
    if (generationView.session.status === 'failed') {
      return <PreviewErrorPage />
    }
    // Terminal: the run completed (preview_ready) but no paintable source ever
    // arrived. `preview_ready` is the final status, so this can never resolve
    // on its own — without this branch the page would show a spinner forever
    // (an "empty void", PRODUCT-SPEC "Preview Failure Surfacing": "never an
    // empty void"). This is the public-surface twin of the dashboard rail's
    // `PreviewUnavailableState`.
    if (generationView.session.status === 'preview_ready') {
      return <PreviewUnavailablePage lookup={sessionId} />
    }
    return <PreviewLoadingPage />
  }

  // When a subpage is requested but not yet available, show a generating
  // loader instead of the homepage. The subpage may still be generating in
  // the background (fire-and-forget from the generation runner) or the
  // Convex query may still be loading. Either way, showing the homepage
  // is confusing — the user clicked a specific nav link.
  if (pageSlug !== null && subpageHtml === null && !subpageTimedOut) {
    return <PreviewLoadingPage label={`Generating /${pageSlug}…`} />
  }

  const renderedPreviewSource =
    subpageHtml !== null
      ? subpageHtml
      : clonePageNav.isClone && clonePageNav.currentHtml
        ? clonePageNav.currentHtml
        : (homeModule?.source ?? '')
  const effectiveTheme =
    generationView.session.themeOverride ??
    readSiteThemeName(generationView.siteSpec?.specJson)
  const isDark = generationView.session.themeMode !== 'light'
  const renderedPreviewKey = `${keyRevision}:${JSON.stringify([
    sessionId,
    activePreviewPage,
    generationView.session.preferredLanguage?.trim().toLowerCase() || 'en',
  ])}`

  return (
    <main className="fixed inset-0 overflow-hidden bg-background">
      <SessionGeneratedPreview
        key={renderedPreviewKey}
        source={renderedPreviewSource}
        sourceUrl={clonePageNav.isClone ? clonePageNav.currentUrl : null}
        sessionId={activeSessionId}
        bridgeId={bridgeId}
        serverDocumentUrl={serverDocumentUrl}
        preferredLanguage={generationView.session.preferredLanguage}
        siteSpecJson={generationView.siteSpec?.specJson}
        prompt={generationView.session.prompt}
        selectedBrandLogo={generationView.session.selectedBrandLogo ?? null}
        isDark={isDark}
        themeStyles={resolveThemeStyles(effectiveTheme)}
        deviceMode="desktop"
      />
    </main>
  )
}
