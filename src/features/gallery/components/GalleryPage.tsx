import { useRouterState } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { MarketingShell } from '@/routes/pricing/-MarketingShell'

import { GalleryGrid, GalleryPagination } from './PublicGallery'
import {
  getOwnedAnonymousClientId,
  useGalleryController,
  useOwnedGalleryController,
} from '../hooks/useGalleryController'
import { api } from '../../../../convex/_generated/api'
import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'

const PAGE_SIZE = 12

const getGalleryTransitionSessionId = (state: unknown): string | undefined => {
  if (typeof state !== 'object' || state === null) return undefined
  const sessionId = (state as Record<string, unknown>)
    .galleryTransitionSessionId
  return typeof sessionId === 'string' ? sessionId : undefined
}

export const GalleryPage = ({
  scope = 'public',
}: {
  scope?: 'public' | 'owned'
}) => {
  const [page, setPage] = useState(1)
  const [showArchived, setShowArchived] = useState(false)
  const locationState = useRouterState({
    select: (state) => state.location.state,
  })
  const sharedTransitionSessionId = getGalleryTransitionSessionId(locationState)
  const [anonymousClientId, setAnonymousClientId] = useState<string>()
  const publicGallery = useGalleryController({
    limit: PAGE_SIZE,
    page,
  })
  const ownedGallery = useOwnedGalleryController({
    anonymousClientId,
    includeArchived: showArchived,
    limit: PAGE_SIZE,
    page,
  })
  const gallery =
    scope === 'owned' ? ownedGallery.gallery : publicGallery.gallery
  useEffect(() => {
    setAnonymousClientId(getOwnedAnonymousClientId())
  }, [])

  const setSessionArchived = useMutation(api.sessions.setSessionArchived)

  const handleArchive = (sessionId: string, isArchived: boolean) => {
    const anonymousOwnerSecret = anonymousClientId
      ? readAnonymousOwnerSecret(window.localStorage, sessionId)
      : undefined
    setSessionArchived({
      sessionId: sessionId as never,
      isArchived: !isArchived,
      anonymousOwnerSecret,
    })
      .then(() => {
        toast.success(isArchived ? 'Site restored' : 'Site archived')
      })
      .catch(() => {
        toast.error('Could not update archive status')
      })
  }

  return (
    <MarketingShell footer footerAtViewportBottom>
      <main className="relative z-[1] flex min-h-0 flex-1 flex-col w-full px-6 pb-24 pt-[112px] font-sans text-slate-100">
        <section className="flex min-h-0 flex-1 flex-col gap-5">
          <header className="relative flex min-h-[78px] items-end justify-center border-b border-white/10 pb-5 text-center max-sm:flex-col max-sm:items-center max-sm:gap-2 max-sm:py-5">
            <h1 className="font-['Fraunces',Georgia,serif] text-[clamp(1.75rem,4vw,2.25rem)] tracking-[-0.03em] text-white">
              {scope === 'owned' ? 'Your sites' : 'Gallery'}
            </h1>
            {gallery === undefined ? (
              <span className="absolute bottom-6 right-0 h-4 w-24 animate-pulse rounded-full bg-white/10 max-sm:static" />
            ) : (
              <p className="absolute bottom-5 right-0 text-sm text-white/45 max-sm:static">
                {gallery.total} previews
              </p>
            )}
            {scope === 'owned' ? (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="absolute bottom-5 left-0 min-h-11 text-sm text-white/45 transition-colors hover:text-white/80 max-sm:static"
              >
                {showArchived ? 'Hide archived' : 'Show archived'}
              </button>
            ) : null}
          </header>

          <GalleryGrid
            emptyStateVariant={scope === 'owned' ? 'filtered' : 'gallery'}
            gallery={gallery}
            onArchive={scope === 'owned' ? handleArchive : undefined}
            sharedTransitionSessionId={
              scope === 'public' ? sharedTransitionSessionId : undefined
            }
            skeletonCount={PAGE_SIZE}
          />

          {gallery !== undefined ? (
            <div className="mt-auto pt-5">
              <GalleryPagination
                hasNext={gallery.hasNext}
                hasPrev={gallery.hasPrev}
                onNext={() =>
                  setPage((currentPage) =>
                    Math.min(currentPage + 1, gallery.totalPages),
                  )
                }
                onPrev={() =>
                  setPage((currentPage) => Math.max(currentPage - 1, 1))
                }
                onSelectPage={(nextPage) =>
                  setPage(() =>
                    Math.min(Math.max(nextPage, 1), gallery.totalPages),
                  )
                }
                page={gallery.page}
                totalPages={gallery.totalPages}
              />
            </div>
          ) : null}
        </section>
      </main>
    </MarketingShell>
  )
}
