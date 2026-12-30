import type { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { toPublicErrorMessage } from '@/shared/errors/public-error-message'
import { runTargetedEdits } from './targeted-edit-pass'
import { createLogger } from '@/lib/logger'

// Server-side clone job: crawl a public site with agent-browser, stream a verbatim,
// self-contained multi-page clone into a Convex session (home first so the preview
// paints instantly), then apply prompt-driven targeted text edits to the home page.
//
// Generic by design: no per-site/slug logic. Network egress is SSRF-guarded
// (assertPublicUrl in the crawler, capture, and self-containment layers).

const CRAWL_MAX_DEPTH = 3
const CRAWL_MAX_PAGES = 20
const CRAWL_CONCURRENCY = 2
const CAPTURE_CONCURRENCY = 2
// Overall wall-clock budget so a slow/hostile site can never pin a worker forever.
const JOB_TIMEOUT_MS = 180_000
// Use a longer Convex HTTP timeout than the 5s default — clone page docs can be
// near the byte cap and the mutation writes a sizeable html blob.
const CONVEX_HTTP_TIMEOUT_MS = 30_000

type CloneConvexClient = Pick<ConvexHttpClient, 'mutation'> &
  Partial<Pick<ConvexHttpClient, 'setAuth'>>

type ClonePageRecord = {
  pathname: string
  title?: string
  html: string
  isHome: boolean
  failed: boolean
  order: number
  byteLength: number
  truncated?: boolean
  storageId?: Id<'_storage'>
}

interface CloneEngine {
  assertPublicUrl: typeof import('@ship-fast/engine/clone/security.ts').assertPublicUrl
  crawlSite: typeof import('@ship-fast/engine/clone/crawler.ts').crawlSite
  normalizeUrl: typeof import('@ship-fast/engine/clone/crawler.ts').normalizeUrl
  capturePage: typeof import('@ship-fast/engine/clone/capture.ts').capturePage
  selfContainPage: typeof import('@ship-fast/engine/clone/verbatim.ts').selfContainPage
}

// Dynamic import keeps the engine (agent-browser, provider SDKs) out of the route's
// static module graph.
async function loadCloneEngine(): Promise<CloneEngine> {
  const [
    { assertPublicUrl },
    { crawlSite, normalizeUrl },
    { capturePage },
    { selfContainPage },
  ] = await Promise.all([
    import('@ship-fast/engine/clone/security.ts'),
    import('@ship-fast/engine/clone/crawler.ts'),
    import('@ship-fast/engine/clone/capture.ts'),
    import('@ship-fast/engine/clone/verbatim.ts'),
  ])
  return {
    assertPublicUrl,
    crawlSite,
    normalizeUrl,
    capturePage,
    selfContainPage,
  }
}

// Order crawled pages with HOME (normalized seed) FIRST, then the rest in crawl
// (insertion) order. The crawler keys state.pages by FINAL normalized url; the home
// may have redirected (http->https, www), so fall back to the first page if the
// normalized seed isn't a literal key.
function orderPages(
  pages: Map<string, { html: string; depth: number }>,
  homeNormalized: string,
): string[] {
  const keys = Array.from(pages.keys())
  if (keys.length === 0) return []
  const homeIdx = keys.indexOf(homeNormalized)
  const home = homeIdx >= 0 ? keys[homeIdx] : keys[0]
  const rest = keys.filter((k) => k !== home)
  return [home, ...rest]
}

export async function runCloneJob(input: {
  sessionId: string
  anonymousOwnerSecret?: string
  bearer?: string
  seedUrl: string
  brief: string
}): Promise<void> {
  const { sessionId, anonymousOwnerSecret, bearer, seedUrl, brief } = input
  const log = createLogger('clone', { sessionId })
  const sensitiveValues = [anonymousOwnerSecret, bearer].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  )

  const engine = await loadCloneEngine()

  // SSRF / scheme guard — throws on private/loopback/blocked hosts. Caller handles.
  await engine.assertPublicUrl(seedUrl)

  const client: CloneConvexClient = createRuntimeConvexHttpClient(
    CONVEX_HTTP_TIMEOUT_MS,
  )
  if (bearer) client.setAuth?.(bearer)

  const sid = sessionId as Id<'sessions'>
  const writePage = (
    args: Omit<ClonePageRecord, 'sessionId' | 'html'> & { html?: string },
  ) =>
    client.mutation(api.sessions.writeClonePageDoc, {
      sessionId: sid,
      anonymousOwnerSecret,
      ...args,
    })

  // A self-contained verbatim clone doc can exceed Convex's 1 MiB per-document
  // limit. Above this threshold we upload the html to Convex file storage and
  // store only a storageId on the row; at/under it we keep the inline html field
  // + iframe srcDoc path so the common case is unchanged.
  const STORAGE_THRESHOLD_BYTES = 900_000

  // Persist one self-contained page: inline html when small, else file storage.
  const persistPage = async (page: ClonePageRecord) => {
    if (page.byteLength > STORAGE_THRESHOLD_BYTES) {
      const uploadUrl = await client.mutation(
        api.sessions.generateCloneUploadUrl,
        { sessionId: sid, anonymousOwnerSecret },
      )
      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/html' },
        body: page.html,
      })
      const { storageId } = (await res.json()) as { storageId: Id<'_storage'> }
      const { html: _omit, ...rest } = page
      await writePage({ ...rest, storageId })
      return
    }
    await writePage(page)
  }

  const controller = new AbortController()
  const jobTimer = setTimeout(() => controller.abort(), JOB_TIMEOUT_MS)

  try {
    let homeHtml = ''
    let finalized = false

    // 1. Crawl: ordered list of same-domain page urls, HOME first.
    const homeNormalized = engine.normalizeUrl(seedUrl)
    const { pages } = await engine.crawlSite(seedUrl, {
      maxDepth: CRAWL_MAX_DEPTH,
      maxPages: CRAWL_MAX_PAGES,
      concurrency: CRAWL_CONCURRENCY,
      signal: controller.signal,
    })

    let orderedKeys = orderPages(pages, homeNormalized)
    // If the crawl produced nothing (fetch blocked, etc.), still attempt the seed
    // directly so we at least try to clone the home page.
    if (orderedKeys.length === 0) orderedKeys = [homeNormalized]

    // The url we hand to capturePage must be a real, absolute url. crawlSite keys by
    // normalized url which IS absolute; for the seed-fallback use the raw seed.
    const urlFor = (key: string, isHome: boolean) =>
      isHome && !pages.has(key) ? seedUrl : key

    // 2. Capture HOME FIRST (sequential), self-contain, write, finalize — so the
    //    preview paints the moment home lands, before the rest stream in.
    const homeKey = orderedKeys[0]
    try {
      const captured = await engine.capturePage(urlFor(homeKey, true), {
        signal: controller.signal,
      })
      if (captured) {
        const contained = await engine.selfContainPage(captured, {
          finalUrl: captured.url,
        })
        homeHtml = contained.html
        await persistPage({
          pathname: contained.pathname,
          title: contained.title,
          html: contained.html,
          isHome: true,
          failed: false,
          order: 0,
          byteLength: contained.byteLength,
          truncated: contained.truncated,
        })
      } else {
        await writePage({
          pathname: '/',
          html: '',
          isHome: true,
          failed: true,
          order: 0,
          byteLength: 0,
        })
      }
    } catch (err) {
      log.warn('home_capture_failed', {
        error: toPublicErrorMessage(err, sensitiveValues),
      })
      await writePage({
        pathname: '/',
        html: '',
        isHome: true,
        failed: true,
        order: 0,
        byteLength: 0,
      }).catch(() => undefined)
    }

    // The MOMENT the home doc is written, finalize so the preview paints instantly.
    try {
      await client.mutation(api.sessions.finalizeClonePreview, {
        sessionId: sid,
        anonymousOwnerSecret,
      })
      finalized = true
    } catch (err) {
      log.warn('finalize_clone_preview_failed', {
        error: toPublicErrorMessage(err, sensitiveValues),
      })
    }

    // 3. Capture the REST in a bounded pool of CAPTURE_CONCURRENCY. To STREAM
    //    each page the moment it completes we drive capturePage directly here.
    //    Write each page as soon as it self-contains; a single capture failure
    //    writes a failed doc and never aborts the batch.
    const restKeys = orderedKeys.slice(1)
    let cursor = 0
    const captureRest = async () => {
      while (!controller.signal.aborted) {
        const i = cursor++
        if (i >= restKeys.length) return
        const key = restKeys[i]
        const order = i + 1 // home was order 0
        try {
          const captured = await engine.capturePage(urlFor(key, false), {
            signal: controller.signal,
          })
          if (captured) {
            const contained = await engine.selfContainPage(captured, {
              finalUrl: captured.url,
            })
            await persistPage({
              pathname: contained.pathname,
              title: contained.title,
              html: contained.html,
              isHome: false,
              failed: false,
              order,
              byteLength: contained.byteLength,
              truncated: contained.truncated,
            })
          } else {
            await writePage({
              pathname: key,
              html: '',
              isHome: false,
              failed: true,
              order,
              byteLength: 0,
            })
          }
        } catch (err) {
          log.warn('page_capture_failed', {
            key,
            error: toPublicErrorMessage(err, sensitiveValues),
          })
          await writePage({
            pathname: key,
            html: '',
            isHome: false,
            failed: true,
            order,
            byteLength: 0,
          }).catch(() => undefined)
        }
      }
    }

    const workers = Array.from(
      { length: Math.min(CAPTURE_CONCURRENCY, restKeys.length) },
      () => captureRest(),
    )
    await Promise.all(workers)

    // 4. After the home doc is finalized AND we have home html AND brief is
    //    non-empty → run prompt-driven targeted text edits.
    if (finalized && homeHtml && brief.trim()) {
      try {
        await runTargetedEdits({
          client,
          sessionId,
          anonymousOwnerSecret,
          homeHtml,
          brief,
        })
      } catch (err) {
        log.warn('targeted_edits_failed', {
          error: toPublicErrorMessage(err, sensitiveValues),
        })
      }
    }
  } finally {
    clearTimeout(jobTimer)
  }
}
