import { Link } from '@tanstack/react-router'
import { CreditCard, LayoutGrid, RefreshCw } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { SignUpButton, UserAvatar } from '@clerk/tanstack-react-start'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  GalleryGrid,
  GalleryPagination,
  type GalleryCategory,
  GalleryCategoryTabs,
} from '@/features/gallery/components/PublicGallery'
import {
  getOwnedAnonymousClientId,
  useOwnedGalleryController,
} from '@/features/gallery/hooks/useGalleryController'
import { clerkFrostedGlassAppearance } from '@/app/providers/clerk-appearance'
import { isClerkClientEnabled } from '@/shared/auth/clerk-runtime'
import {
  useIsAdmin,
  useOptionalAuth,
  useOptionalClerk,
} from '@/shared/auth/use-optional-auth'
import { ProAdminBadge } from '@/features/billing/components/ProAdminBadge'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'
import { isAdminSystemRole } from '@/shared/auth/ssr-auth'
import { SsrAuthDetailsBoundary } from '@/shared/auth/SsrAuthDetailsBoundary'
import type { BillingPanelHandle } from '@/features/billing/components/BillingPanel'
import { Button } from '#/components/ui/button'

const BillingPanel = lazy(() =>
  import('@/features/billing/components/BillingPanel').then((module) => ({
    default: module.BillingPanel,
  })),
)

const PAGE_SIZE = 6

type AccountMenuProps = {
  sessionId: string
  menuSide?: 'top' | 'bottom'
  showPlanBadge?: boolean
}

type AccountDialogKind = 'billing' | 'mine' | null

function MineDialogBody() {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<GalleryCategory>('all')
  const [page, setPage] = useState(1)
  const [anonymousClientId, setAnonymousClientId] = useState<string>()

  useEffect(() => {
    setAnonymousClientId(getOwnedAnonymousClientId())
  }, [])

  const { gallery } = useOwnedGalleryController({
    category: category === 'all' ? '' : category,
    limit: PAGE_SIZE,
    page,
    search,
    anonymousClientId,
  })

  return (
    <div className="grid gap-4">
      <input
        type="search"
        placeholder="Search your sessions..."
        value={search}
        onChange={(event) => {
          setSearch(event.currentTarget.value)
          setPage(1)
        }}
        className="h-9 w-full rounded-lg border border-white/10 bg-white/[0.05] px-3 text-sm text-white placeholder:text-white/35 focus:border-cyan-200/40 focus:outline-none"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <GalleryCategoryTabs
          category={category}
          categories={gallery?.availableCategories}
          onChange={(next) => {
            setCategory(next)
            setPage(1)
          }}
        />
        {gallery === undefined ? (
          <span className="h-4 w-24 animate-pulse rounded-full bg-white/10" />
        ) : (
          <p className="text-xs text-white/45">{gallery.total} previews</p>
        )}
      </div>
      <GalleryGrid gallery={gallery} skeletonCount={PAGE_SIZE} />
      {gallery !== undefined && gallery.items.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.045] p-6 text-center">
          <p className="text-sm text-white/56">
            You haven&apos;t generated anything yet. Start a new website from
            the home page.
          </p>
          <Link
            className="mt-4 inline-flex h-9 items-center justify-center rounded-full bg-cyan-300 px-4 text-sm font-bold text-slate-950 transition-transform hover:-translate-y-px"
            to="/"
          >
            Start generating
          </Link>
        </div>
      ) : null}
      {gallery !== undefined ? (
        <GalleryPagination
          hasNext={gallery.hasNext}
          hasPrev={gallery.hasPrev}
          onNext={() =>
            setPage((current) => Math.min(current + 1, gallery.totalPages))
          }
          onPrev={() => setPage((current) => Math.max(current - 1, 1))}
          onSelectPage={(nextPage) =>
            setPage(() => Math.min(Math.max(nextPage, 1), gallery.totalPages))
          }
          page={gallery.page}
          totalPages={gallery.totalPages}
        />
      ) : null}
    </div>
  )
}

const scaledAvatarAppearance = {
  ...clerkFrostedGlassAppearance,
  elements: {
    ...clerkFrostedGlassAppearance.elements,
    avatarBox: {
      width: '1.5rem',
      height: '1.5rem',
    },
  },
}

const avatarPlaceholder = <span className="size-6 rounded-full bg-white/10" />

/**
 * Compact account control anchored to the dashboard status bar.
 *
 * Trigger: Clerk's `<UserAvatar>` scaled to 24px — just the avatar, nothing else.
 * Signed out: Clerk's `<SignUpButton>`.
 * Menu: plain dropdown — Billing and My Sites, no animation, no chrome.
 */
export function AccountMenu({
  sessionId,
  menuSide = 'top',
  showPlanBadge = true,
}: AccountMenuProps) {
  const clerkConfigured = isClerkClientEnabled()
  const { isSignedIn } = useOptionalAuth()
  const { user } = useOptionalClerk()
  const isAdmin = useIsAdmin()
  const { hasPro, isLoading: isProLoading } = useProStatus({
    enabled: isSignedIn,
  })
  const [dialogKind, setDialogKind] = useState<AccountDialogKind>(null)
  const [isBillingLoading, setIsBillingLoading] = useState(false)
  const billingPanelRef = useRef<BillingPanelHandle>(null)

  const closeDialog = () => {
    setDialogKind(null)
  }

  return (
    <>
      {clerkConfigured && isSignedIn ? (
        <span className="relative grid size-6 place-items-center">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Account"
                className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-full transition-transform duration-100 hover:scale-105"
              >
                <UserAvatar
                  appearance={scaledAvatarAppearance}
                  fallback={
                    // Server-streamed picture (SsrAuthDetailsBoundary) until
                    // clerk-js mounts the real avatar.
                    <SsrAuthDetailsBoundary fallback={avatarPlaceholder}>
                      {(details) => {
                        const imageUrl =
                          user?.imageUrl ?? details?.profile?.imageUrl ?? null
                        return imageUrl ? (
                          <img
                            src={imageUrl}
                            alt=""
                            className="size-6 rounded-full object-cover"
                          />
                        ) : (
                          avatarPlaceholder
                        )
                      }}
                    </SsrAuthDetailsBoundary>
                  }
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side={menuSide}
              sideOffset={6}
              className="min-w-0 w-28 p-1"
            >
              <DropdownMenuItem onClick={() => setDialogKind('billing')}>
                <CreditCard
                  className="size-3.5 text-cyan-200"
                  strokeWidth={1.9}
                />
                Billing
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDialogKind('mine')}>
                <LayoutGrid
                  className="size-3.5 text-fuchsia-200"
                  strokeWidth={1.9}
                />
                My Sites
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {showPlanBadge ? (
            <SsrAuthDetailsBoundary
              fallback={<ProAdminBadge isAdmin={isAdmin} hasPro={false} />}
            >
              {(details) => (
                <ProAdminBadge
                  isAdmin={
                    isAdmin || isAdminSystemRole(details?.profile?.systemRole)
                  }
                  hasPro={isProLoading ? details?.hasPro === true : hasPro}
                />
              )}
            </SsrAuthDetailsBoundary>
          ) : null}
        </span>
      ) : clerkConfigured ? (
        <SignUpButton
          mode="modal"
          forceRedirectUrl={
            typeof window !== 'undefined' ? window.location.href : undefined
          }
          appearance={clerkFrostedGlassAppearance}
        >
          <Button
            type="button"
            size="xs"
            aria-label="Sign up"
            className="grid shrink-0 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/72 transition-colors duration-100 hover:border-cyan-200/45 hover:bg-white/[0.1] hover:text-white"
          >
            Sign up
          </Button>
        </SignUpButton>
      ) : (
        <button
          type="button"
          aria-label="Account"
          onClick={() => setDialogKind('billing')}
          className="grid size-6 shrink-0 place-items-center rounded-full border border-white/12 bg-white/[0.06] text-white/72 transition-colors duration-100 hover:border-cyan-200/45 hover:bg-white/[0.1] hover:text-white"
        >
          <LayoutGrid className="size-3" strokeWidth={1.9} />
        </button>
      )}

      <Dialog
        open={dialogKind === 'billing'}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto border-white/10 bg-[#0d111b]/96 p-5 text-white shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 text-sm font-semibold uppercase tracking-[0.1em] text-white">
              <span className="flex items-center gap-2">
                <CreditCard className="size-4 text-cyan-200" />
                Billing
              </span>
              <button
                aria-label="Refresh billing"
                className="grid size-8 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-white/62 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                disabled={isBillingLoading}
                onClick={() => billingPanelRef.current?.reload()}
                type="button"
              >
                <RefreshCw className="size-3.5" />
              </button>
            </DialogTitle>
            <DialogDescription className="text-xs text-white/48">
              Subscription and export credits for this account.
            </DialogDescription>
          </DialogHeader>
          <Suspense
            fallback={
              <div className="grid place-items-center py-12 text-white/42">
                <RefreshCw className="size-5 animate-spin" />
              </div>
            }
          >
            <BillingPanel
              ref={billingPanelRef}
              sessionId={sessionId}
              onLoadingChange={setIsBillingLoading}
            />
          </Suspense>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogKind === 'mine'}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto border-white/10 bg-[#0d111b]/96 p-5 text-white shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.1em] text-white">
              <LayoutGrid className="size-4 text-fuchsia-200" />
              My Sites
            </DialogTitle>
            <DialogDescription className="text-xs text-white/48">
              Your generated sessions, including private ones.
            </DialogDescription>
          </DialogHeader>
          <MineDialogBody />
        </DialogContent>
      </Dialog>
    </>
  )
}
