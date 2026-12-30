import { createServerOnlyFn } from '@tanstack/react-start'

/**
 * Route loaders call this on the server to start a page's `/api/site-doc`
 * read with the page request (see `site-document.ts`). The import lives
 * inside the server-only body, so the document builder and the Convex HTTP
 * client never reach the client bundle that ships the route loaders.
 */
export const prefetchSiteDocument = createServerOnlyFn(
  (lookup: string, page: string | null, reportHealth: boolean): void => {
    void Promise.all([
      import('./site-document'),
      import('./preview-recorder-request'),
      import('@tanstack/react-start/server'),
    ]).then(
      ([{ startSiteDocumentRead }, { previewRecorderForRequest }, start]) =>
        startSiteDocumentRead(
          lookup,
          page,
          reportHealth,
          // Same recorder the `/api/site-doc` request will ask for.
          reportHealth ? previewRecorderForRequest(start.getRequest()) : null,
        ),
      () => undefined,
    )
  },
)
