import { Link } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Timer,
  Wand2,
} from 'lucide-react'
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { captureLogRocketException } from '@/features/logrocket/client/logrocket-init'
import { PreviewErrorBoundary } from '@/features/dashboard/components/PreviewErrorBoundary'
import { useHomeGalleryRetry } from '@/features/gallery/hooks/useHomeGalleryRetry'
import { isLocalOrStagingHost } from '@/lib/home/runtime-environment'
import { marketingHomeDepartureState } from '@/lib/marketing-home-transition'
import { api } from '../../../../convex/_generated/api'

type DeleteMineFn = (args: {
  anonymousClientId: string
  sessionId: Id<'sessions'>
}) => Promise<{ deleted: number }>

class SilentErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Delete functionality is optional, but we still report the error so
    // we know about it rather than swallowing it silently.
    console.error('[SilentErrorBoundary] Caught error:', error, info)
    captureLogRocketException(error, {
      tags: {
        boundary: 'SilentErrorBoundary',
        componentStack: info.componentStack ?? '',
      },
    })
  }

  render() {
    if (this.state.hasError) return null
    return this.props.children
  }
}

function DeleteMineProvider({
  mutationRef,
}: {
  mutationRef: RefObject<DeleteMineFn | null>
}) {
  const deleteMine = useMutation(api.sessions.deleteMine)
  mutationRef.current = deleteMine as DeleteMineFn
  return null
}

import { Button } from '@/components/ui/button'
import { createAnonymousClientId } from '@/features/session/services/session-create-payload'
import { cn } from '@/lib/utils'
import type { Id } from '../../../../convex/_generated/dataModel'
import { GalleryArchitectureFallback } from './GalleryArchitectureFallback'

import { useGalleryController } from '../hooks/useGalleryController'

export const REMIX_PROMPT_STORAGE_KEY = 'ship-fast:remix-prompt'

export type GalleryCategory = string

export type GalleryCategoryOption = {
  count: number
  label: string
  value: string
}

/**
 * Minimal metadata returned by the gallery LIST endpoints.
 *
 * Only what the card chrome needs: sessionId (for link + preview fetch),
 * prompt (title), categories (tags), elapsed (generation time), and
 * ready (status badge).  The generated site itself is NOT carried in this
 * payload — `GalleryCardPreview` shows the per-session stored screenshot
 * (`/api/images/:id`), so a page of cards stays small.
 * `updatedAt` is the cache-busting version for that image.
 */
export type GallerySession = {
  sessionId: string
  prompt?: string
  categories?: string[]
  elapsed?: number | null
  ready?: boolean | null
  updatedAt?: number | null
  isArchived?: boolean
  isPrivate?: boolean
}

export type GalleryPayload = {
  items: GallerySession[]
  page: number
  limit: number
  total: number
  totalPages: number
  hasNext: boolean
  hasPrev: boolean
  availableCategories?: GalleryCategoryOption[]
}

function getPromptTitle(prompt?: string) {
  const cleaned = prompt?.trim()
  if (cleaned === undefined || cleaned.length === 0) return 'Generated website'

  return cleaned
}

/** True only on localhost/staging; read defensively so test stubs of
 * `window.location` (which can throw on `hostname`) stay safe. */
function isDevHost(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return isLocalOrStagingHost(window.location.hostname)
  } catch {
    return false
  }
}

function isEditableElement(element: Element | null): boolean {
  return (
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLInputElement ||
    (element as HTMLElement | null)?.isContentEditable === true
  )
}

function formatGenerationTime(elapsed?: number | null) {
  if (typeof elapsed !== 'number' || !Number.isFinite(elapsed) || elapsed < 0)
    return undefined

  const seconds = elapsed / 1000
  if (seconds < 1) return '<1s'
  if (seconds < 10) return `${seconds.toFixed(1)}s`

  const roundedSeconds = Math.round(seconds)
  if (roundedSeconds < 60) return `${roundedSeconds}s`

  if (roundedSeconds >= 3600) {
    const hours = Math.floor(roundedSeconds / 3600)
    const minutes = Math.floor((roundedSeconds % 3600) / 60)
    return `${hours}h ${minutes}m`
  }

  const minutes = Math.floor(roundedSeconds / 60)
  const remainingSeconds = roundedSeconds % 60
  if (remainingSeconds === 0) return `${minutes}m`

  return `${minutes}m ${remainingSeconds}s`
}

function getGalleryCardAriaLabel(session: GallerySession): string {
  const title = getPromptTitle(session.prompt)
  const generationTime = formatGenerationTime(session.elapsed)
  return generationTime
    ? `${title}, generated in ${generationTime}`
    : `Open ${title}`
}

/**
 * Card previews are the session's stored screenshot — `/api/images/:id?v=` —
 * never the live site. That image is the thumbnail of the one settled
 * capture per site version (`captureSiteScreens`: loader gone, fonts and
 * photos in), the same picture Slack posts and the vision judge scores.
 *
 * A versioned image URL is immutable (`Cache-Control: immutable`), so the
 * browser caches it like any image, and a card costs one small PNG instead
 * of a full HTML app with its scripts, fonts and full-size photos.
 *
 * Private sessions return null: the image endpoint serves public sessions
 * only (`assertPublicSession`, convex/gallery_preview_images.ts), and
 * private sessions legitimately reach this grid via "My generations"
 * (`listOwnedGallerySessions`) and the admin gallery path, so their cards
 * render the fallback instead of firing a request that always fails.
 */
function getGalleryPreviewImageSrc(session: GallerySession): string | null {
  if (session.isPrivate === true) return null

  const base = `/api/images/${encodeURIComponent(session.sessionId)}`
  if (
    typeof session.updatedAt !== 'number' ||
    !Number.isFinite(session.updatedAt)
  ) {
    return base
  }

  return `${base}?v=${encodeURIComponent(String(session.updatedAt))}`
}

function GalleryCardPreview({
  forceFallback = false,
  session,
}: {
  forceFallback?: boolean
  session: GallerySession
}) {
  const imageSrc = getGalleryPreviewImageSrc(session)
  const [retryCount, setRetryCount] = useState(0)
  const [hasImageError, setHasImageError] = useState(false)

  // Retry with exponential backoff: 1s, 2s, 4s, 8s (max 4 retries). The
  // endpoint captures on a miss and answers 503 while it cannot, so a card
  // whose image is still being made retries instead of giving up.
  useEffect(() => {
    if (!hasImageError) return
    if (retryCount >= 4) return
    const delayMs = Math.min(1000 * 2 ** retryCount, 8000)
    const timer = setTimeout(() => {
      setHasImageError(false)
      setRetryCount((c) => c + 1)
    }, delayMs)
    return () => clearTimeout(timer)
  }, [hasImageError, retryCount])

  // Reset retry state when the session version changes (new edit → new image)
  useEffect(() => {
    setHasImageError(false)
    setRetryCount(0)
  }, [imageSrc])

  const showFallback = forceFallback || hasImageError || imageSrc === null

  return (
    <div
      className="relative aspect-[16/10] overflow-hidden border-b border-white/10 bg-[#050816]"
      aria-hidden="true"
    >
      {showFallback ? (
        <GalleryArchitectureFallback />
      ) : (
        <img
          key={`${imageSrc}#${retryCount}`}
          src={imageSrc}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          className="absolute inset-0 h-full w-full select-none object-cover object-top"
          onDragStart={(event) => event.preventDefault()}
          onError={() => setHasImageError(true)}
        />
      )}
      <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/8" />
    </div>
  )
}

export function GalleryCategoryTabs({
  category,
  categories,
  onChange,
}: {
  category: GalleryCategory
  categories?: GalleryCategoryOption[]
  onChange: (category: GalleryCategory) => void
}) {
  if (categories === undefined) {
    return (
      <div
        className="flex min-w-0 flex-wrap items-center gap-2"
        aria-label="Gallery categories"
      >
        {Array.from({ length: 5 }, (_, index) => (
          <span
            key={index}
            className={cn(
              'h-9 animate-pulse rounded-full border border-white/10 bg-white/[0.055]',
              index === 0 ? 'w-16' : 'w-24',
            )}
          />
        ))}
      </div>
    )
  }

  const tabs = [{ label: 'All', value: 'all', count: 0 }, ...categories]

  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-2"
      aria-label="Gallery categories"
    >
      {tabs.map((item) => (
        <button
          key={item.value}
          type="button"
          className={cn(
            'min-h-11 rounded-full border px-3 text-xs font-semibold text-white/58 transition-colors hover:border-cyan-200/45 hover:text-white',
            category === item.value
              ? 'border-cyan-200/55 bg-cyan-300/12 text-cyan-100'
              : 'border-white/10 bg-white/[0.045]',
          )}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

function GalleryCard({
  destination = 'generation',
  footerClassName,
  onArchive,
  onHoverEnd,
  onHoverStart,
  session,
  sharedTransitionTarget = false,
}: {
  destination?: 'gallery' | 'generation'
  footerClassName?: string
  onArchive?: (sessionId: string, isArchived: boolean) => void
  onHoverEnd: (sessionId: string) => void
  onHoverStart: (sessionId: string) => void
  session: GallerySession
  sharedTransitionTarget?: boolean
}) {
  const generationTime = formatGenerationTime(session.elapsed)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | undefined>(undefined)

  // Dev convenience: on localhost/staging, the prompt label doubles as a
  // copy-to-clipboard control. Production keeps it a plain read-only label.
  const canCopyPrompt = (session.prompt?.trim().length ?? 0) > 0 && isDevHost()

  useEffect(
    () => () => {
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current)
      }
    },
    [],
  )

  const copyPromptToClipboard = () => {
    const text = session.prompt?.trim() ?? ''
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        if (copyTimerRef.current !== undefined) {
          window.clearTimeout(copyTimerRef.current)
        }
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => undefined)
  }

  const handlePromptLabelClick = (event: ReactMouseEvent) => {
    if (!canCopyPrompt) return
    event.preventDefault()
    event.stopPropagation()
    copyPromptToClipboard()
  }

  const handlePromptLabelKeyDown = (event: ReactKeyboardEvent) => {
    if (!canCopyPrompt) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    copyPromptToClipboard()
  }

  const handleRemix = (event: ReactMouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const prompt = session.prompt ?? ''
    try {
      sessionStorage.setItem(REMIX_PROMPT_STORAGE_KEY, prompt)
    } catch {
      // SSR or private mode — fall through to URL param only
    }
    const encoded = encodeURIComponent(prompt)
    window.location.assign(`/?prompt=${encoded}`)
  }

  const remixLabel = `Remix ${getPromptTitle(session.prompt)}`
  const sharedCardProps = sharedTransitionTarget
    ? {
        'data-gallery-shared-card': 'true',
        style: { viewTransitionName: 'gallery-card' },
      }
    : undefined

  const handleGalleryCardClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
  ) => {
    event.currentTarget.dataset.gallerySharedCard = 'true'
    event.currentTarget.style.setProperty(
      'view-transition-name',
      'gallery-card',
    )
  }

  const cardContent = (
    <>
      <div className="relative">
        <GalleryCardPreview session={session} />
        {session.isPrivate === true ? (
          <div
            aria-label="Private session"
            className="pointer-events-none absolute right-0 top-0 z-20 overflow-hidden"
          >
            <div className="rotate-45 translate-x-[30%] -translate-y-[10%] bg-amber-500/90 px-8 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black shadow-lg">
              Private
            </div>
          </div>
        ) : null}
        <button
          type="button"
          onClick={handleRemix}
          aria-label={remixLabel}
          data-testid="gallery-remix-button"
          className="absolute bottom-3 right-3 z-10 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-cyan-300/30 bg-[#0b0d14]/85 px-3 py-1.5 text-[11px] font-bold text-cyan-100 opacity-100 backdrop-blur-sm transition-all duration-200 hover:bg-cyan-300/20 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
        >
          <Wand2 className="size-3.5" strokeWidth={2.2} />
          Remix
        </button>
        {onArchive ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onArchive(session.sessionId, session.isArchived === true)
            }}
            aria-label={session.isArchived ? 'Unarchive site' : 'Archive site'}
            data-testid="gallery-archive-button"
            className="absolute left-3 top-3 z-10 grid size-11 place-items-center rounded-full border border-white/15 bg-[#0b0d14]/85 text-white/60 opacity-100 backdrop-blur-sm transition-all duration-200 hover:bg-white/10 hover:text-white sm:size-8 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            {session.isArchived ? (
              <ArchiveRestore className="size-3.5" strokeWidth={2.2} />
            ) : (
              <Archive className="size-3.5" strokeWidth={2.2} />
            )}
          </button>
        ) : null}
      </div>
      <div className={cn('sf-gallery-card-body p-4', footerClassName)}>
        <p
          className={cn(
            'mb-3 line-clamp-2 min-h-10 text-sm leading-5 text-slate-100',
            canCopyPrompt && 'cursor-pointer',
          )}
          title={canCopyPrompt ? 'Copy prompt to clipboard' : undefined}
          onClick={canCopyPrompt ? handlePromptLabelClick : undefined}
          role={canCopyPrompt ? 'button' : undefined}
          tabIndex={canCopyPrompt ? 0 : undefined}
          onKeyDown={canCopyPrompt ? handlePromptLabelKeyDown : undefined}
          data-testid="gallery-card-prompt"
        >
          {getPromptTitle(session.prompt)}
          {copied ? (
            <span className="ml-1.5 inline-flex items-center gap-1 align-middle text-cyan-200">
              <Check className="size-3.5" aria-hidden="true" />
              <span className="text-[11px] font-semibold">Copied</span>
            </span>
          ) : null}
        </p>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {(session.categories?.length
              ? session.categories
              : ['website']
            ).map((category) => (
              <span
                key={category}
                className="rounded-full border border-white/10 bg-white/[0.045] px-2 py-0.5 text-[11px] capitalize text-white/48"
              >
                {category}
              </span>
            ))}
          </div>
          {generationTime !== undefined ? (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-cyan-200/15 bg-cyan-300/[0.055] px-2 py-0.5 text-[11px] font-medium text-cyan-100/72"
              aria-label={`Generated in ${generationTime}`}
            >
              <Timer className="size-3" aria-hidden="true" />
              {generationTime}
            </span>
          ) : null}
        </div>
      </div>
    </>
  )

  if (destination === 'gallery') {
    return (
      <Link
        className="group block overflow-hidden rounded-[8px] border border-white/10 bg-white/[0.055] shadow-[0_24px_80px_rgba(0,0,0,0.28)] transition-all hover:-translate-y-0.5 hover:border-cyan-200/50 hover:bg-white/[0.075] hover:shadow-[0_28px_90px_rgba(0,0,0,0.32)]"
        to="/gallery"
        preload="intent"
        viewTransition
        state={{
          ...marketingHomeDepartureState,
          galleryTransitionSessionId: session.sessionId,
        }}
        aria-label={getGalleryCardAriaLabel(session)}
        data-gallery-session-id={session.sessionId}
        onClick={handleGalleryCardClick}
        onPointerEnter={() => onHoverStart(session.sessionId)}
        onPointerLeave={() => onHoverEnd(session.sessionId)}
      >
        {cardContent}
      </Link>
    )
  }

  return (
    <Link
      className="group block overflow-hidden rounded-[8px] border border-white/10 bg-white/[0.055] shadow-[0_24px_80px_rgba(0,0,0,0.28)] transition-all hover:-translate-y-0.5 hover:border-cyan-200/50 hover:bg-white/[0.075] hover:shadow-[0_28px_90px_rgba(0,0,0,0.32)]"
      to="/generate/$sessionId/$"
      params={{ sessionId: session.sessionId }}
      preload="intent"
      viewTransition
      aria-label={getGalleryCardAriaLabel(session)}
      data-gallery-session-id={session.sessionId}
      {...sharedCardProps}
      onPointerEnter={() => onHoverStart(session.sessionId)}
      onPointerLeave={() => onHoverEnd(session.sessionId)}
    >
      {cardContent}
    </Link>
  )
}

function GallerySkeletonCard({
  footerClassName,
  index,
  matchGalleryCardGeometry = false,
}: {
  footerClassName?: string
  index: number
  matchGalleryCardGeometry?: boolean
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-[8px] border border-white/10 bg-white/[0.055] shadow-[0_24px_80px_rgba(0,0,0,0.22)]',
        index % 3 === 1 && 'opacity-90',
        index % 3 === 2 && 'opacity-80',
      )}
    >
      <div className="relative aspect-[16/10] overflow-hidden border-b border-white/10 bg-[#050816]">
        <GalleryArchitectureFallback />
      </div>
      <div className={cn('sf-gallery-card-body p-4', footerClassName)}>
        <div className="mb-3 min-h-10 text-sm leading-5">
          <div className="h-4 w-full animate-pulse rounded bg-white/10" />
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1.5">
            <span
              className={cn(
                'w-14 animate-pulse rounded-full bg-white/10',
                matchGalleryCardGeometry ? 'h-[22.5px]' : 'h-5',
              )}
            />
            <span
              className={cn(
                'w-16 animate-pulse rounded-full bg-white/10',
                matchGalleryCardGeometry ? 'h-[22.5px]' : 'h-5',
              )}
            />
          </div>
          <span
            className={cn(
              'w-12 animate-pulse rounded-full bg-white/10',
              matchGalleryCardGeometry ? 'h-[22.5px]' : 'h-5',
            )}
          />
        </div>
      </div>
    </div>
  )
}

type GalleryEmptyStateVariant = 'filtered' | 'gallery' | 'home'
type GalleryFooterSurface = 'gallery' | 'home'

const galleryFooterSurfaceClasses: Record<GalleryFooterSurface, string> = {
  gallery: '',
  home: '',
}

function GalleryEmptyState({
  variant = 'gallery',
}: {
  variant?: GalleryEmptyStateVariant
}) {
  const isFilteredVariant = variant === 'filtered'
  const isHomeVariant = variant === 'home'

  return (
    <div className="sf-gallery-empty col-span-full grid min-h-[360px] place-items-center rounded-[8px] border border-white/10 bg-[radial-gradient(circle_at_50%_0%,rgba(34,211,238,0.08),transparent_28rem),linear-gradient(135deg,rgba(255,255,255,0.045),rgba(255,255,255,0.018))] px-6 py-14 text-center shadow-[0_24px_80px_rgba(0,0,0,0.2)]">
      <div className="max-w-md">
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-200/70">
          No previews yet
        </p>
        <h2 className="mt-3 text-2xl font-bold tracking-normal text-white">
          {isFilteredVariant
            ? 'No matching previews'
            : isHomeVariant
              ? 'Fresh launches will appear here'
              : 'Generate a site to fill this wall'}
        </h2>
        <p className="mt-3 text-sm leading-6 text-white/52">
          {isFilteredVariant
            ? 'Try a different search or category, or start a fresh generation from the homepage.'
            : isHomeVariant
              ? 'The first public previews will land in this gallery as soon as a website is ready.'
              : 'Public previews appear here after a website is ready. Start a new generation from the homepage and come back when it lands.'}
        </p>
        {isHomeVariant ? null : (
          <Link
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-full border border-cyan-200/20 bg-cyan-300/12 px-4 text-sm font-semibold text-cyan-50 transition-colors hover:border-cyan-100/45 hover:bg-cyan-300/18"
            to="/"
          >
            Start from home
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  )
}

export function GalleryGrid({
  cardDestination = 'generation',
  className,
  emptyStateVariant = 'gallery',
  footerSurface = 'gallery',
  gallery,
  onArchive,
  skeletonCount = 6,
  sharedTransitionSessionId,
}: {
  className?: string
  emptyStateVariant?: GalleryEmptyStateVariant
  footerSurface?: GalleryFooterSurface
  cardDestination?: 'gallery' | 'generation'
  gallery?: GalleryPayload
  onArchive?: (sessionId: string, isArchived: boolean) => void
  skeletonCount?: number
  sharedTransitionSessionId?: string
}) {
  const deleteMineRef = useRef<DeleteMineFn | null>(null)

  return (
    <>
      <SilentErrorBoundary>
        <DeleteMineProvider mutationRef={deleteMineRef} />
      </SilentErrorBoundary>
      <GalleryGridInner
        className={className}
        cardDestination={cardDestination}
        emptyStateVariant={emptyStateVariant}
        footerSurface={footerSurface}
        gallery={gallery}
        onArchive={onArchive}
        skeletonCount={skeletonCount}
        sharedTransitionSessionId={sharedTransitionSessionId}
        deleteMineRef={deleteMineRef}
      />
    </>
  )
}

function GalleryGridInner({
  cardDestination,
  className,
  emptyStateVariant = 'gallery',
  footerSurface,
  gallery,
  onArchive,
  skeletonCount = 6,
  sharedTransitionSessionId,
  deleteMineRef,
}: {
  className?: string
  cardDestination: 'gallery' | 'generation'
  emptyStateVariant?: GalleryEmptyStateVariant
  footerSurface: GalleryFooterSurface
  gallery?: GalleryPayload
  onArchive?: (sessionId: string, isArchived: boolean) => void
  skeletonCount?: number
  sharedTransitionSessionId?: string
  deleteMineRef: RefObject<DeleteMineFn | null>
}) {
  const footerClassName = galleryFooterSurfaceClasses[footerSurface]
  const hoveredSessionIdRef = useRef<string | null>(null)
  const [hoveredSessionId, setHoveredSessionId] = useState<string>()
  const deletionInFlightRef = useRef(new Set<string>())
  const [deleteError, setDeleteError] = useState<string>()
  const [deletedSessionIds, setDeletedSessionIds] = useState<Set<string>>(
    () => new Set(),
  )
  // Link intent preloads route code. Fetch the generation view as well, so
  // opening a hovered card can render its already-generated HTML immediately.
  useQuery(
    api.sessions.getGenerationArtifacts,
    hoveredSessionId === undefined ? 'skip' : { lookup: hoveredSessionId },
  )

  const handleCardHoverStart = useCallback((sessionId: string) => {
    hoveredSessionIdRef.current = sessionId
    setHoveredSessionId(sessionId)
  }, [])

  const handleCardHoverEnd = useCallback((sessionId: string) => {
    if (hoveredSessionIdRef.current === sessionId) {
      hoveredSessionIdRef.current = null
      setHoveredSessionId(undefined)
    }
  }, [])

  const deleteHoveredSession = useCallback(
    (sessionId: string) => {
      if (deletionInFlightRef.current.has(sessionId)) return
      const deleteMine = deleteMineRef.current
      if (!deleteMine) {
        setDeleteError('Delete unavailable')
        return
      }

      deletionInFlightRef.current.add(sessionId)
      setDeleteError(undefined)
      const anonymousClientId = createAnonymousClientId(window.localStorage)
      void deleteMine({
        anonymousClientId,
        sessionId: sessionId as Id<'sessions'>,
      })
        .then((result) => {
          if (result.deleted <= 0) return
          if (hoveredSessionIdRef.current === sessionId) {
            hoveredSessionIdRef.current = null
          }
          setDeletedSessionIds((current) => {
            const next = new Set(current)
            next.add(sessionId)
            return next
          })
        })
        .catch((error: unknown) => {
          setDeleteError(
            error instanceof Error && error.message.trim()
              ? error.message
              : 'Delete unavailable',
          )
        })
        .finally(() => {
          deletionInFlightRef.current.delete(sessionId)
        })
    },
    [deleteMineRef],
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'd' ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.repeat ||
        isEditableElement(document.activeElement)
      ) {
        return
      }

      const hoveredSessionId = hoveredSessionIdRef.current
      if (hoveredSessionId === null) return

      event.preventDefault()
      event.stopImmediatePropagation()
      deleteHoveredSession(hoveredSessionId)
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () =>
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [deleteHoveredSession])

  if (gallery === undefined) {
    return (
      <div
        className={cn(
          'sf-gallery-grid grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3',
          className,
        )}
      >
        {Array.from({ length: skeletonCount }, (_, index) => (
          <GallerySkeletonCard
            key={index}
            footerClassName={footerClassName}
            index={index}
            matchGalleryCardGeometry={footerSurface === 'gallery'}
          />
        ))}
      </div>
    )
  }

  const rawItems = Array.isArray(gallery?.items) ? gallery.items : []
  // Ignore malformed gallery rows (null entries, non-object shapes, or rows
  // missing a sessionId) instead of crashing the preview grid.
  const validItems = rawItems.filter(
    (session): session is GallerySession =>
      session !== null &&
      typeof session === 'object' &&
      typeof session.sessionId === 'string' &&
      session.sessionId !== '',
  )
  const items = validItems.filter(
    (session) => !deletedSessionIds.has(session.sessionId),
  )
  const isEmpty = items.length === 0

  return (
    <>
      {deleteError ? (
        <p
          className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200"
          role="alert"
        >
          {deleteError}
        </p>
      ) : null}
      <div
        className={cn(
          'sf-gallery-grid grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3',
          className,
        )}
      >
        {isEmpty ? (
          <GalleryEmptyState variant={emptyStateVariant} />
        ) : (
          items.map((session) => (
            <GalleryCard
              footerClassName={footerClassName}
              destination={cardDestination}
              key={session.sessionId}
              onArchive={onArchive}
              session={session}
              sharedTransitionTarget={
                session.sessionId === sharedTransitionSessionId
              }
              onHoverEnd={handleCardHoverEnd}
              onHoverStart={handleCardHoverStart}
            />
          ))
        )}
      </div>
    </>
  )
}
const GALLERY_PAGE_WINDOW = 10

export function GalleryPagination({
  hasNext,
  hasPrev,
  onNext,
  onPrev,
  onSelectPage,
  page,
  totalPages,
}: {
  hasNext: boolean
  hasPrev: boolean
  onNext: () => void
  onPrev: () => void
  onSelectPage: (page: number) => void
  page: number
  totalPages: number
}) {
  if (totalPages <= 1) return null
  // Decade-aligned window: pages 1–10, 11–20, … so clicking the last visible
  // number advances the window — a ±10 jump is always one click away.
  const windowStart =
    Math.floor((page - 1) / GALLERY_PAGE_WINDOW) * GALLERY_PAGE_WINDOW + 1
  const pageNumbers = Array.from(
    {
      length: Math.min(GALLERY_PAGE_WINDOW, totalPages - windowStart + 1),
    },
    (_, index) => windowStart + index,
  )
  const canJumpBack = windowStart > 1
  const canJumpForward = windowStart + GALLERY_PAGE_WINDOW <= totalPages
  return (
    <nav
      className="flex flex-wrap items-center justify-center gap-3"
      aria-label="Gallery pages"
    >
      <p className="text-sm text-white/48">
        Page {page} of {totalPages}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="border-white/10 bg-white/[0.04] text-white hover:bg-white/[0.08]"
          disabled={!hasPrev}
          onClick={onPrev}
        >
          <ChevronLeft className="size-4" />
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Jump back 10 pages"
          title="Jump back 10 pages"
          className="border-white/10 bg-white/[0.04] text-white hover:bg-white/[0.08]"
          disabled={!canJumpBack}
          onClick={() =>
            onSelectPage(Math.max(1, windowStart - GALLERY_PAGE_WINDOW))
          }
        >
          <ChevronsLeft className="size-4" />
        </Button>
        {pageNumbers.map((pageNumber) => {
          const isCurrent = pageNumber === page
          return (
            <Button
              key={pageNumber}
              type="button"
              variant="outline"
              size="icon-sm"
              aria-current={isCurrent ? 'page' : undefined}
              aria-label={`Page ${pageNumber}`}
              className={
                isCurrent
                  ? 'border-cyan-200/50 bg-cyan-300/15 text-white'
                  : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/[0.08] hover:text-white'
              }
              disabled={isCurrent}
              onClick={() => onSelectPage(pageNumber)}
            >
              {pageNumber}
            </Button>
          )
        })}
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Jump forward 10 pages"
          title="Jump forward 10 pages"
          className="border-white/10 bg-white/[0.04] text-white hover:bg-white/[0.08]"
          disabled={!canJumpForward}
          onClick={() =>
            onSelectPage(
              Math.min(totalPages, windowStart + GALLERY_PAGE_WINDOW),
            )
          }
        >
          <ChevronsRight className="size-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          className="border-white/10 bg-white/[0.04] text-white hover:bg-white/[0.08]"
          disabled={!hasNext}
          onClick={onNext}
        >
          Next
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </nav>
  )
}

const HomeGalleryContent = () => {
  const { gallery } = useGalleryController({ limit: 12 })

  return (
    <section
      className="sf-home-gallery-section mb-16 mt-12 rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 shadow-[var(--glass-shadow),0_0_60px_rgba(100,80,200,0.04)] backdrop-blur-[20px] md:p-6"
      aria-live="polite"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-normal text-white">
            See what other speedsters generated
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="inline-flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm font-semibold text-white/80 transition-colors hover:border-cyan-200/45 hover:text-white"
            to="/gallery"
            viewTransition
            state={marketingHomeDepartureState}
          >
            View all
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>
      <GalleryGrid
        cardDestination="generation"
        emptyStateVariant="home"
        footerSurface="home"
        gallery={gallery}
        skeletonCount={12}
        className="lg:grid-cols-4"
      />
    </section>
  )
}

export const HomeGallerySection = () => {
  const { sourceKey, retry } = useHomeGalleryRetry()

  return (
    <PreviewErrorBoundary
      sourceKey={sourceKey}
      onError={(error, info) =>
        captureLogRocketException(error, {
          tags: {
            boundary: 'HomeGallerySection',
            componentStack: info.componentStack ?? '',
          },
        })
      }
      fallback={
        <section
          className="sf-home-gallery-section mb-16 mt-12 rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 md:p-6"
          aria-label="Recent generations"
          role="status"
        >
          <h2 className="text-2xl font-bold text-white">Recent generations</h2>
          <p className="mt-3 text-white">Gallery temporarily unavailable.</p>
          <p className="mt-2 text-sm text-white/60">
            You can still describe and generate your website above.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-4 min-h-11 min-w-11"
            onClick={retry}
          >
            Retry gallery
          </Button>
        </section>
      }
    >
      <HomeGalleryContent />
    </PreviewErrorBoundary>
  )
}
