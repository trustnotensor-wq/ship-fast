/** undefined ignores the link; null selects home; a string selects a stored page. */
export const normalizePreviewPageHref = (
  href: unknown,
  origin: string,
): string | null | undefined => {
  if (typeof href !== 'string') return undefined
  const value = href.trim()
  if (!value || value.startsWith('#') || value.startsWith('?')) return undefined

  let base: URL
  let url: URL
  try {
    base = new URL(origin)
    url = new URL(value, `${base.origin}/`)
  } catch {
    return undefined
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.origin !== base.origin ||
    url.username ||
    url.password
  )
    return undefined

  // Query/fragment state does not change the persisted generated-module key.
  const path = url.pathname.replace(/^\/+|\/+$/g, '')
  if (!path || path === 'index.html') return null
  // Stored module keys are unrestricted strings; do not impose the planner's
  // narrower slug grammar or decode URL-encoded keys during navigation.
  return path
}

export const extractPreviewPageSlugFromPath = (
  pathname: string,
  previewSlug: string,
): string | null => {
  const prefix = `/preview/${previewSlug}/`
  if (!pathname.startsWith(prefix)) return null
  return (
    normalizePreviewPageHref(
      `/${pathname.slice(prefix.length)}`,
      'https://preview.invalid',
    ) ?? null
  )
}

export const extractSubdomainPageSlugFromPath = (
  pathname: string,
): string | null =>
  normalizePreviewPageHref(pathname, 'https://preview.invalid') ?? null

export const handlePreviewPageMessage = (
  event: MessageEvent<unknown>,
  origin: string,
  currentPage: string | null,
  navigateToPage: (page: string | null) => void,
): void => {
  const data = event.data
  if (!data || typeof data !== 'object' || !('type' in data)) return
  if (data.type !== 'ship-fast-nav' || !('href' in data)) return
  const page = normalizePreviewPageHref(data.href, origin)
  if (page === undefined || page === currentPage) return
  navigateToPage(page)
}
