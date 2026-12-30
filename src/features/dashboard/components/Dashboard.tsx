import { MissingSubpageState } from '@/features/dashboard/components/MissingSubpageState'
import { useSubpageSource } from '@/features/generation/hooks/useSubpageSource'
import { handlePreviewPageMessage } from '@/lib/preview-page-navigation'
import { useGenerationLaunchTiming } from '@/features/dashboard/hooks/useGenerationLaunchTiming'
import { recordGenerationLaunchPhase } from '@/features/session/services/generation-launch-timing'
import { useHydrated, useNavigate } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import type { CSSProperties, FocusEvent } from 'react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Crown,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  SlidersHorizontal,
  SquareMousePointer,
  Rocket,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import {
  useGenerationProgress,
  useGenerationView,
} from '@/features/session/hooks/useGenerationView'
import type { PreviewSelection } from '@/features/generation/components/genui/DirectPreview'
import {
  parseAccessProvenance,
  useAdminAccessAudit,
} from '@/features/infra/hooks/useAdminAccessAudit'
import { PaywallDialog } from '@/features/billing/components/PaywallDialog'
import { deriveConversionProjectName } from '@/features/conversion/conversion-journey'
import { DailyAllowanceLabel } from '@/features/conversion/components/DailyAllowanceLabel'
import { RefinementSuggestions } from '@/features/conversion/components/RefinementSuggestions'
import { OutcomeReceipt } from '@/features/conversion/components/OutcomeReceipt'
import { useProFeaturePaywall } from '@/features/billing/hooks/use-pro-feature-paywall'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'
import type { TextChange } from '@/features/editing/hooks/usePropResolver'
import { buildPropPatch } from '@/features/editing/hooks/usePropResolver'
import type { InspectorSelection } from '@/features/editing/element-path'
import { getSelectedElementContextLabel } from '@/features/editing/selected-element-context'
import {
  GENERATE_LOADER_BACKDROP,
  GenerateLoader,
} from '@/features/generation/components/genui/GenerateLoader'
import { getPreviewIdentityKey } from '@/features/dashboard/lib/preview-identity-key'
import { PreviewSurface } from '@/features/dashboard/components/PreviewSurface'
import { siteDocumentUrl } from '@/features/generation/lib/preview-document-query'
import { PreviewEditShimmer } from '@/features/dashboard/components/PreviewEditShimmer'
import {
  type PreviewPromptEditAccessCode,
  usePreviewPromptEdit,
} from '@/features/dashboard/hooks/usePreviewPromptEdit'
import { useDashboardPromptEditHandlers } from '@/features/dashboard/hooks/useDashboardPromptEditHandlers'
import type {
  PreviewEditContext,
  PreviewScrollPosition,
} from '@/features/generation/components/GeneratedModulePreview'
import { useClonePageNav } from '@/features/clone/hooks/useClonePageNav'
import { useGalleryThumbnailRegeneration } from '@/features/gallery/hooks/useGalleryThumbnailRegeneration'
import { getOwnedAnonymousClientId } from '@/features/gallery/hooks/useGalleryController'
import { createPendingDashboardSaves } from '@/features/dashboard/lib/pending-dashboard-saves'
import {
  hydrateAnonymousOwnerSecretsFromIndexedDb,
  readAnonymousOwnerSecret,
} from '@/features/session/services/anonymous-owner-secret'
import { extractGeneratedCommerceProducts } from '@/features/commerce/services/generated-commerce-products'
import {
  hasGenerationLaunchHandoff,
  takeGenerationLaunchHandoff,
} from '@/features/session/services/generation-launch-handoff'
import { useEditController } from '@/features/editing/hooks/useEditController'
import { useUndoRedo } from '@/features/editing/hooks/useUndoRedo'
import { useReorderElement } from '@/features/editing/hooks/useReorderElement'
import { firstImageSrc } from '@/lib/multi-image-src'
import { startViewTransition } from '@/lib/view-transition'
import {
  buildElementInsertCommand,
  buildImageReplaceCommand,
  buildLinkEditCommand,
  buildStyleApplyCommand,
  buildTextRewriteCommand,
} from '@/features/editing/lib/inline-edit-commands'
import type { InsertDirection } from '@/features/editing/lib/inline-edit-component-registry'
import { revertTextPreservingIcons } from '@/features/editing/hooks/useTextEdit'
// Lazy: the only importer of framer-motion and canvas-confetti, and it opens
// at most once per visit. Mounted on first open so neither library sits on
// the dashboard's critical path.
const NewsletterDialog = lazy(() =>
  import('@/features/dashboard/components/NewsletterDialog').then((module) => ({
    default: module.NewsletterDialog,
  })),
)
// The newsletter dialog waits for interest (Medium-style): it opens once the
// visitor has scrolled the generated site at least this many preview
// viewport heights. The scroll happens inside the sandboxed frame, so depth
// arrives over the preview bridge (`ship-fast-preview-scroll`).
const NEWSLETTER_SCROLL_DEPTH_VIEWPORTS = 0.4
const InlineEditToolbar = lazy(() =>
  import('@/features/editing/components/InlineEditToolbar').then((module) => ({
    default: module.InlineEditToolbar,
  })),
)
import { resolveThemeStyles } from '@ship-fast/engine/theme-apply.js'
import {
  moduleKeyToRoute,
  routeToModuleKey,
} from '@ship-fast/engine/site-model.js'
import { extractAiThemeFromSpecJson } from '@/shared/html-shell'
import { useSignInGate } from '@/shared/auth/SignInGate'
import { useIsAdmin, useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { useLiveQuery } from '@/shared/convex/use-live-query'
import {
  mirrorAnonymousClientIdCookie,
  mirrorOwnerSecretCookie,
} from '@/features/session/services/owner-cookies'
import type { DashboardServerData } from '@/features/dashboard/lib/dashboard-server-data'
import { captureLogRocketException } from '@/features/logrocket/client/logrocket-init'
import { cn } from '#/lib/utils'
import { isLocalOrStagingHost } from '@/lib/home/runtime-environment'
import { URLBar } from '@/features/dashboard/components/URLBar'
import { SlantedSeparator } from '@/features/dashboard/components/SlantedSeparator'
import { Separator } from '@/components/ui/separator'
import { DeployPopover } from '@/features/dashboard/components/DeployPopover'
import { DeployTutorial } from '@/features/dashboard/components/DeployTutorial'
import { EditPopover } from '@/features/dashboard/components/EditPopover'
import {
  GrowYourSitePanel,
  type GrowFeatureId,
} from '@/features/dashboard/components/GrowYourSitePanel'
import { SiteGrowthDialog } from '@/features/dashboard/components/SiteGrowthDialog'
import { DashboardShortcutsDialog } from '@/features/dashboard/components/DashboardShortcutsDialog'
import { RegenerateConfirmationDialog } from '@/features/dashboard/components/RegenerateConfirmationDialog'
import { DeleteSessionConfirmationDialog } from '@/features/dashboard/components/DeleteSessionConfirmationDialog'
import { FirstGenToast } from '@/features/dashboard/components/FirstGenToast'
import { ConversationPromptBox } from '@/features/dashboard/components/ConversationPromptBox'
import { SiderailFooter } from '@/features/dashboard/components/SiderailFooter'
import {
  useSiderailNewThreadController,
  type SiderailLaunchOutcome,
} from '@/features/dashboard/hooks/useSiderailNewThreadController'
import { useDeployTutorial } from '@/features/dashboard/hooks/useDeployTutorial'
import { useCompactViewport } from '@/features/dashboard/hooks/useCompactViewport'
import { getRandomPrompt } from '@/lib/home/random-prompts'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  editAppliesToLocale,
  formatThemeName,
  readSiteThemeName,
  themeButtonStyle,
} from './dashboard/helpers.ts'
import {
  GenerationFailureState,
  MissingProjectState,
  PreviewUnavailableState,
  railSectionLabelClass,
  VisibilityToggle,
} from './dashboard/rail.tsx'
import type {
  BrandLogoSelection,
  DashboardGenerationView,
  ImageChange,
  LinkEditPayload,
  PendingTextChange,
  PendingTextEdit,
  PendingTextEditResolution,
  StyleApplyPayload,
} from './dashboard/types.ts'

interface DashboardProps {
  sessionId: string
  /**
   * Server-rendered entry: show the session's server-served document
   * (`/api/site-doc/<sessionId>`) and the shell from the first render, while
   * the generation view loads in the browser. See `siteDocumentUrl`.
   */
  serverDocument?: boolean
  /**
   * This document was server-rendered with the dashboard in it: its frame
   * paints the server document before any script runs, so it is shown from
   * the HTML on. Otherwise (an in-app navigation) the frame is shown the
   * moment it reports paint — never as a blank document.
   */
  serverRendered?: boolean
  /**
   * Server-rendered entry: the anonymous identity the server rendered with
   * (from the browser's cookie mirrors), so the hydration render asks the
   * same owner/proof questions as the server did.
   */
  serverData?: DashboardServerData
  /**
   * The dashboard replaces the route's loader (it settled behind the
   * route's Suspense boundary): the cockpit opens out of the loader's frame
   * and the brand mark rides its top edge into the shell bar — on an in-app
   * navigation once its frame has painted (see `holdsLoaderForFrame`).
   * Otherwise the cockpit makes its direct entry (a short rise).
   */
  openedFromLoader?: boolean
  /**
   * When the route's loader first mounted (`performance.now()`), if it was
   * painted: the loader the dashboard holds continues its timeline.
   */
  loaderStartedAt?: number
}

export type { DashboardGenerationView }

// NOTE: React.memo was considered here — DashboardProps is just
// { sessionId: string } (a primitive, so shallow comparison is effective).
// However, the test suite relies on `rerender(<Dashboard sessionId="x" />)`
// with unchanged props to force re-renders that pick up updated mock Convex
// state. React.memo blocks those re-renders, breaking 21 tests. Since the
// test infrastructure cannot be changed in this scope, memo is skipped.
// In production, memo would be safe and beneficial — revisit when tests can
// be updated to drive re-renders via context/state instead of parent rerender.
export function Dashboard({
  sessionId,
  serverDocument = false,
  serverRendered = false,
  serverData,
  openedFromLoader = false,
  loaderStartedAt,
}: DashboardProps) {
  const [startedFromGenerationFlow, setStartedFromGenerationFlow] =
    useState(false)
  const generationLaunchSessionRef = useRef<string | null>(null)
  const [isDashboardExiting, setIsDashboardExiting] = useState(false)
  const [isDirectEntrySettled, setIsDirectEntrySettled] = useState(false)
  const [currentDevice, setCurrentDevice] = useState<
    'desktop' | 'tablet' | 'mobile'
  >('desktop')
  useLayoutEffect(() => {
    if (generationLaunchSessionRef.current === sessionId) return

    generationLaunchSessionRef.current = sessionId
    setIsDashboardExiting(false)
    setIsDirectEntrySettled(false)
    const hasLaunchHandoff = hasGenerationLaunchHandoff(
      window.sessionStorage,
      sessionId,
    )
    setStartedFromGenerationFlow(hasLaunchHandoff)

    if (!hasLaunchHandoff) {
      return
    }

    // Keep the marker through this first paint so the persistent shared logo
    // can read it too. Do not cancel this callback during a development
    // remount: StrictMode/HMR otherwise leaves the marker behind forever,
    // making a later direct visit replay the fresh loader and sound.
    window.requestAnimationFrame(() => {
      takeGenerationLaunchHandoff(window.sessionStorage, sessionId)
    })
  }, [sessionId])
  const [editMode, setEditMode] = useState(false)
  const temporaryEditModeRef = useRef(false)
  // Site tools rail: open by default for discovery; it can be explicitly
  // collapsed without moving the AI conversation out of the workspace.
  const [railMode, setRailMode] = useState<'collapsed' | 'expanded'>('expanded')
  // A phone — including one in "desktop site" mode, whose ~980px layout
  // width reads as a desktop to width media queries.
  const isCompactViewport = useCompactViewport()
  // On a phone the rail is a bottom drawer rather than a side column, so
  // opening it by default would bury half the generated site behind it. In
  // desktop-site mode it is a side column taking a third of a tiny screen.
  useEffect(() => {
    if (isCompactViewport) setRailMode('collapsed')
  }, [isCompactViewport])
  // The Edit-with-AI composer stays compact after generation and expands only
  // when the user opens or focuses it; it never auto-opens.
  const [isComposerOpen, setIsComposerOpen] = useState(false)
  // The unsent composer draft survives the composer collapsing.
  const [composerDraft, setComposerDraft] = useState('')
  const composerSectionRef = useRef<HTMLElement | null>(null)
  const [isRegenerateConfirmOpen, setIsRegenerateConfirmOpen] = useState(false)
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isDeletingSession, setIsDeletingSession] = useState(false)
  const [isNewsletterDialogOpen, setIsNewsletterDialogOpen] = useState(false)
  // Stays mounted after the first open so the close animation still plays.
  const hasOpenedNewsletterDialogRef = useRef(false)
  if (isNewsletterDialogOpen) hasOpenedNewsletterDialogRef.current = true
  const [hasScrolledPreviewForNewsletter, setHasScrolledPreviewForNewsletter] =
    useState(false)
  // Stable: PreviewSurface is memoized.
  const handlePreviewScroll = useCallback(
    ({ y, viewportHeight }: PreviewScrollPosition) => {
      if (viewportHeight <= 0) return
      if (y >= viewportHeight * NEWSLETTER_SCROLL_DEPTH_VIEWPORTS) {
        setHasScrolledPreviewForNewsletter(true)
      }
    },
    [],
  )
  const [growthFeature, setGrowthFeature] = useState<Exclude<
    GrowFeatureId,
    'brand-localization'
  > | null>(null)
  // Subpage navigation state for raw-HTML generations
  const [subpagePath, setSubpagePath] = useState<string | null>(null)
  const returnToPreviewHome = useCallback(() => setSubpagePath(null), [])
  const newThreadController = useSiderailNewThreadController()
  const railRef = useRef<HTMLElement | null>(null)
  const { requireSignIn: requireSignInForEdit, openSignIn } = useSignInGate()
  const pendingTextEditRef = useRef<PendingTextEdit | null>(null)
  const pendingTextChangesRef = useRef(
    new WeakMap<HTMLElement, PendingTextChange>(),
  )
  const [dashboardSaves] = useState(createPendingDashboardSaves)
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false)
  const trackDashboardSave = useCallback(
    <Result,>(save: Result | PromiseLike<Result>) => {
      const tracked = dashboardSaves.track(save)
      // Mark that there are unpublished changes once the save completes.
      void tracked.then(
        () => setHasUnpublishedChanges(true),
        () => undefined,
      )
      return tracked
    },
    [dashboardSaves],
  )
  const activeLinkEditsRef = useRef(0)
  // Capture the element's original style attribute when the toolbar opens
  // (before any live-preview modification) so handleStyleApply can revert
  // to the exact pre-edit state on failure. Capturing at apply-time is too
  // late — the toolbar has already applied the live preview by then.
  const originalStyleAttributeRef = useRef<string | null>(null)
  // Save scroll position of the preview container before a remount (caused
  // by an inline edit bumping the preview version) and restore it after the
  // new preview mounts. Without this, every successful edit resets scroll
  // to top because the key change forces a full remount of the scroll container.
  const savedPreviewScrollRef = useRef<number | null>(null)
  // After a section move (up/down), scroll the moved section into view in
  // its new position instead of leaving the preview at the top. Set to the
  // moved section's Generated var name (or id fallback) right before the
  // reorder mutation; consumed by the effect below once the preview remounts.
  const pendingScrollToSectionRef = useRef<string | null>(null)
  // Find the actual scrollable element inside the preview. The scroll
  // container may be .genui-preview itself or a descendant div depending
  // on the rendered layout. Memoized so the function identity is stable
  // across renders — the expensive querySelectorAll('*') only runs when
  // actually called from event handlers/effects, never during render.
  const getPreviewScrollEl = useCallback(() => {
    const root = document.querySelector('.genui-preview')
    if (!root) return null
    if (root.scrollHeight > root.clientHeight + 10) return root
    const scrollChild = Array.from(root.querySelectorAll('*')).find(
      (el) => el.scrollHeight > el.clientHeight + 10,
    )
    return scrollChild ?? null
  }, [])
  const [selectedTheme, setSelectedTheme] = useState<string | null>(null)
  const [selectedBrand, setSelectedBrand] = useState<BrandLogoSelection | null>(
    null,
  )
  // Pending theme/mode changes — applied to backend only on publish, not immediately.
  // This lets the user preview theme changes without persisting them until they hit Save.
  const pendingThemeOverrideRef = useRef<{
    themeOverride: string | null
    themeMode: 'dark' | 'light'
  } | null>(null)
  // Pending brand logo change — same deferred pattern.
  const pendingBrandLogoRef = useRef<BrandLogoSelection | null | undefined>(
    undefined,
  )
  // Pending language change — same deferred pattern.
  const pendingLanguageRef = useRef<
    { sessionId: string; locale: string } | undefined
  >(undefined)
  const [previewLanguageSelection, setPreviewLanguageSelection] = useState<{
    sessionId: string
    locale: string
  } | null>(null)
  const [toolbarState, setToolbarState] = useState({
    isOpen: false,
    anchorRect: null as DOMRect | null,
    activeElement: null as HTMLElement | null,
  })
  // Element selected by the devtools-style inspector (pencil mode). Drives
  // the InlineEditToolbar's section-level AI edit. null = no selection.
  const [inspectorSelection, setInspectorSelection] =
    useState<InspectorSelection | null>(null)
  const finishPendingTextEdit = useCallback(
    (resolution: PendingTextEditResolution) => {
      const pendingTextEdit = pendingTextEditRef.current
      // Clear ownership before invoking user code. Commit/cancel callbacks can
      // synchronously close the toolbar, so clearing first makes completion
      // one-shot even when multiple UI events finish the same draft.
      pendingTextEditRef.current = null
      pendingTextEdit?.[resolution]()
    },
    [],
  )
  const clearInspectorSelection = useCallback(() => {
    setInspectorSelection(null)
    document.dispatchEvent(new CustomEvent('ship-fast-inspector-clear'))
  }, [])
  const closeInlineEditingSurface = useCallback(
    (resolution: PendingTextEditResolution = 'cancel') => {
      finishPendingTextEdit(resolution)
      setToolbarState({
        isOpen: false,
        anchorRect: null,
        activeElement: null,
      })
      clearInspectorSelection()
    },
    [clearInspectorSelection, finishPendingTextEdit],
  )
  const handleCommitTextReady = useCallback(
    (commit: () => void, cancel: () => void) => {
      pendingTextEditRef.current = { commit, cancel }
    },
    [],
  )
  // Leaving inline edit mode must close any open toolbar so the floating
  // UI does not linger over a non-editable preview. It must also cancel
  // any pending text edit (so the unsaved buffer is discarded, not
  // silently committed) and clear the inspector selection.
  useEffect(() => {
    if (!editMode && (toolbarState.isOpen || inspectorSelection)) {
      closeInlineEditingSurface('cancel')
    }
  }, [
    closeInlineEditingSurface,
    editMode,
    inspectorSelection,
    toolbarState.isOpen,
  ])
  // Esc cleanly exits element-selection edit mode, including any active
  // selection or toolbar, so the preview immediately returns to browsing.
  useEffect(() => {
    if (!editMode) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeInlineEditingSurface('cancel')
      setEditMode(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [
    closeInlineEditingSurface,
    editMode,
    inspectorSelection,
    toolbarState.isOpen,
  ])
  useEffect(() => {
    const handleDashboardShortcut = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      const hasModifier = event.metaKey || event.ctrlKey
      if (event.isComposing || event.altKey) return

      if (hasModifier && key === 'b') {
        if (
          event.target instanceof HTMLElement &&
          event.target.closest('input, textarea, [contenteditable="true"]')
        ) {
          return
        }
        event.preventDefault()
        setRailMode((mode) => (mode === 'expanded' ? 'collapsed' : 'expanded'))
        return
      }

      if (hasModifier && key === 'k') {
        event.preventDefault()
        event.stopPropagation()
        setIsComposerOpen((prev) => !prev)
        return
      }

      if (event.defaultPrevented) return

      if (
        event.key === 'Escape' &&
        isComposerOpen &&
        !toolbarState.isOpen &&
        !inspectorSelection
      ) {
        setIsComposerOpen(false)
      }
    }

    // Capture phase ensures browser/embedded-preview handlers cannot consume
    // ⌘K before the workspace composer gets a chance to open.
    document.addEventListener('keydown', handleDashboardShortcut, true)
    return () =>
      document.removeEventListener('keydown', handleDashboardShortcut, true)
  }, [inspectorSelection, isComposerOpen, toolbarState.isOpen])
  const [isApplyingStyle, setIsApplyingStyle] = useState(false)
  const [isForkingSession] = useState(false)
  // The stored preference is browser-only: start from the server's value so
  // hydration matches, then apply it before the first paint after hydration.
  const [isDark, setIsDark] = useState(false)
  useLayoutEffect(() => {
    try {
      if (window.localStorage.getItem('lakebed:theme-dark') === '1') {
        setIsDark(true)
      }
    } catch {
      // ignore
    }
  }, [])
  const [isPreparingDeployment, setIsPreparingDeployment] = useState(false)
  const previewFlushInFlightRef = useRef(false)
  const [previewSaveError, setPreviewSaveError] = useState<string>()
  // Last-known-good streaming: track the last source that rendered without
  // crashing. When a new streaming chunk crashes, we fall back to this.
  const lastGoodSourceRef = useRef<string | null>(null)
  const [crashedSource, setCrashedSource] = useState<string | null>(null)
  const [previewReadyKey, setPreviewReadyKey] = useState<string | null>(null)
  // NOTE: The 6 useQuery calls below (getGenerationView, getCommerceConfig,
  // getDeploymentStatus, getEditingEntitlement, checkTranslationEntitlementQuery,
  // getLakebedDeploymentEntitlementByLookup) each hit a separate Convex endpoint
  // for the same session. Consolidating into a single combined query would reduce
  // round-trips, but that requires a new backend endpoint (out of scope here).
  // None return duplicate data — each covers a distinct concern — so no
  // client-side dedup is possible without backend changes.
  const fullGenerationView = useGenerationView({
    lookup: sessionId,
  }) as DashboardGenerationView | null | undefined
  // Server-rendered entry: the slim half (session, tasks, events) is read on
  // the server with the page, so the shell, rail and every session-dependent
  // control render from the first HTML. The page sources (the fat half) only
  // ever arrive in the browser; until then the frame shows the server's
  // document of the page (`serverDocumentUrl`).
  const generationProgress = useGenerationProgress(
    serverDocument ? { lookup: sessionId } : 'skip',
  )
  const awaitsPageSources =
    serverDocument &&
    fullGenerationView === undefined &&
    generationProgress != null
  const generationView: DashboardGenerationView | null | undefined =
    awaitsPageSources ? generationProgress : fullGenerationView
  const resolvedSessionId = generationView?.session.sessionId

  // Subpage loading from Convex — pages are pre-generated during orchestration
  // and persisted to generatedModules. No API call, no regeneration.
  const subpageModuleKey =
    subpagePath !== null ? routeToModuleKey(subpagePath) : ''
  const subpageQuery = useSubpageSource(resolvedSessionId, subpageModuleKey)
  const subpageHtml =
    subpageQuery !== undefined && subpageQuery !== null
      ? subpageQuery.source
      : null
  const subpageLoading = subpagePath !== null && subpageQuery === undefined

  const clonePageNav = useClonePageNav(resolvedSessionId ?? sessionId)
  const isMissingSession = generationView === null
  const hasGenerationFailure =
    !isMissingSession &&
    generationView != null &&
    generationView.session.status === 'failed'
  const homeModule = generationView?.homeModule
  const hasRenderableClonePage = Boolean(
    clonePageNav.currentHtml || clonePageNav.currentUrl,
  )
  const hasRenderableHomeSource =
    (typeof homeModule?.source === 'string' &&
      homeModule.source.trim().length > 0) ||
    hasRenderableClonePage ||
    // A finished session's page is already showing from the server document.
    (awaitsPageSources && generationView?.session.status === 'preview_ready')
  const isPreviewReady =
    !isMissingSession &&
    generationView?.session.status === 'preview_ready' &&
    hasRenderableHomeSource
  // Render as soon as any source is available — the PreviewErrorBoundary
  // catches render crashes and the last-known-good logic keeps the previous
  // frame if a streaming chunk breaks. No need to wait for preview_ready.
  const isPreviewRenderable = !isMissingSession && hasRenderableHomeSource
  // Terminal case: the run completed (preview_ready) but no paintable source
  // ever arrived. Without this branch the preview stage renders nothing while
  // the badge overlay still claims a successful build.
  const hasUnrenderableCompletedPreview =
    !isMissingSession &&
    !hasGenerationFailure &&
    generationView?.session.status === 'preview_ready' &&
    !isPreviewRenderable
  const galleryThumbnailRevision = isPreviewReady
    ? String(generationView?.session.updatedAt ?? '')
    : undefined
  useGalleryThumbnailRegeneration({
    isPreviewReady,
    revision: galleryThumbnailRevision,
    sessionId: resolvedSessionId,
  })
  const sidePanelQueryArgs =
    resolvedSessionId === undefined || !isPreviewReady
      ? 'skip'
      : { sessionId: resolvedSessionId }
  // Entitlement queries (getEditingEntitlement, checkTranslationEntitlementQuery)
  // use ownedSessionArgs, which accepts anonymousOwnerSecret. Required for
  // anonymous owners: isSessionOwner only returns true for an anon session when
  // the secret matches. Without it, an anonymous creator is misclassified as a
  // non-owner (auth_required) and the siderail is hidden. The hydration
  // re-render from setOwnerSecretHydrationVersion below refreshes these args
  // once IndexedDB→localStorage hydration lands.
  //
  // The secret lives in browser storage, so the server and the hydration
  // render use the one the server read from this session's cookie mirror
  // (`serverData`); after hydration the browser's own copy takes over once
  // its store (IndexedDB, async) has answered — until then the server's
  // stays, so the owner checks never drop to "not the owner" in between.
  const hasMounted = useHydrated()
  const serverOwnerSecret = serverData?.anonymousOwnerSecret
  const anonymousOwnerSecret =
    hasMounted && resolvedSessionId !== undefined
      ? (readAnonymousOwnerSecret(window.localStorage, resolvedSessionId) ??
        serverOwnerSecret)
      : serverOwnerSecret
  const ownedSidePanelQueryArgs =
    resolvedSessionId === undefined || !isPreviewReady
      ? 'skip'
      : anonymousOwnerSecret === undefined
        ? { sessionId: resolvedSessionId }
        : { sessionId: resolvedSessionId, anonymousOwnerSecret }
  // Drives the grace countdown. A lapsed customer's first signal must be a
  // warning, not an edit that silently stops working.
  const editingEntitlement = useLiveQuery(
    api.sessions.getEditingEntitlement,
    ownedSidePanelQueryArgs,
    { throwOnError: true },
  )
  // Errors read as "not confirmed" (no rail), as before.
  const sessionOwnership = useLiveQuery(
    api.sessions.getSessionOwnership,
    ownedSidePanelQueryArgs,
  )
  const commerceConfig = useLiveQuery(
    api.sessions.getCommerceConfig,
    sidePanelQueryArgs,
    { throwOnError: true },
  )
  const deploymentStatus = useLiveQuery(
    api.sessions.getDeploymentStatus,
    sidePanelQueryArgs,
    { throwOnError: true },
  )
  const proFeatureEntitlement = useLiveQuery(
    api.sessions.checkTranslationEntitlementQuery,
    ownedSidePanelQueryArgs,
    { throwOnError: true },
  )
  // Client-side auth/pro status — needed for immediate paywall without
  // waiting for the server entitlement query round-trip.
  const { getToken, isSignedIn } = useOptionalAuth()
  // Newsletter dialog flag — defaults to false (off) while loading or if
  // the flag row is missing. Only shows for anonymous visitors.
  const newsletterDialogEnabled = useLiveQuery(
    api.featureFlags.getNewsletterDialogEnabled,
    {},
    { throwOnError: true },
  )
  const isAdmin = useIsAdmin()
  const { hasPro, isLoading: isProStatusLoading } = useProStatus()
  const { interceptProFeatureClick, isPaywallOpen, setIsPaywallOpen } =
    useProFeaturePaywall({
      entitlement: proFeatureEntitlement,
      hasPro,
      isSignedIn,
      isAdmin,
    })
  const [paywallFeatureLabel, setPaywallFeatureLabel] = useState('Pro feature')
  const [isVisibilityToggling, setIsVisibilityToggling] = useState(false)

  /**
   * The shell's Random launcher lives in the root layout, not in the siderail,
   * so the controller's own error line never reaches the screen from here. A
   * refused launch — out of generations, sign-in required — therefore looked
   * exactly like a dead button. Route the refusal to the surface that can act
   * on it instead.
   */
  const surfaceShellLaunchRejection = useCallback(
    (outcome: Extract<SiderailLaunchOutcome, { ok: false }>) => {
      if (outcome.action === 'sign-in') {
        openSignIn()
        return
      }
      if (outcome.action === 'upgrade' || outcome.action === 'share') {
        setPaywallFeatureLabel('More generations')
        setIsPaywallOpen(true)
        return
      }
      if (outcome.message) toast.error(outcome.message)
    },
    [openSignIn, setIsPaywallOpen],
  )

  const handleShellRandomLaunch = useCallback(() => {
    if (newThreadController.isSubmitting) return
    const cancelBrandStage = () =>
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', {
          detail: 'cancel',
        }),
      )
    window.dispatchEvent(
      new CustomEvent('ship-fast:random-generation-state', {
        detail: 'busy',
      }),
    )
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'launch' }),
    )
    void newThreadController
      .submitPrompt({ prompt: getRandomPrompt() })
      .then((outcome) => {
        if (outcome.ok) return
        cancelBrandStage()
        surfaceShellLaunchRejection(outcome)
      })
      .catch(cancelBrandStage)
      .finally(() => {
        window.dispatchEvent(
          new CustomEvent('ship-fast:random-generation-state', {
            detail: 'idle',
          }),
        )
      })
  }, [newThreadController, surfaceShellLaunchRejection])

  useEffect(() => {
    window.addEventListener(
      'ship-fast:random-generation',
      handleShellRandomLaunch,
    )
    return () =>
      window.removeEventListener(
        'ship-fast:random-generation',
        handleShellRandomLaunch,
      )
  }, [handleShellRandomLaunch])

  // Siderail access gate. The rail is hidden by default and shown only once
  // permission is confirmed. An unpaid owner (payment_required) still gets
  // access — they own the generation, and per-row pro gating handles
  // paywalling individual tools. Non-owners (forbidden / auth_required) and
  // the loading state get no rail.
  const railAccessible =
    !isMissingSession &&
    !hasGenerationFailure &&
    editingEntitlement != null &&
    (editingEntitlement.allowed === true ||
      editingEntitlement.code === 'payment_required')
  const shipAccessible =
    !isMissingSession &&
    !hasGenerationFailure &&
    sessionOwnership?.allowed === true
  const deployTutorial = useDeployTutorial({
    isEligible: isPreviewReady && shipAccessible,
  })

  const handlePromptFocus = useCallback(() => {
    setIsComposerOpen(true)
  }, [])

  // Moving focus out of the composer with an empty prompt collapses it; a
  // typed draft keeps it open (and is kept even when it does collapse).
  // Only a known destination outside the composer counts: closing on every
  // blur unmounted the panel between the press and the click on a
  // suggestion card, so the card's click never ran (a dead control on
  // phones). A blur with no focus destination — a tap on the site or on a
  // non-focusable element — is left to the backdrop.
  const handlePromptBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      const next = event.relatedTarget
      if (!(next instanceof Node)) return
      if (composerSectionRef.current?.contains(next)) return
      if (composerDraft.trim() === '') setIsComposerOpen(false)
    },
    [composerDraft],
  )

  // Listen for paywall open events dispatched by RailPromptBox on quota
  // exhaustion — keeps the paywall trigger centralized.
  useEffect(() => {
    const handler = (event: Event) => {
      setIsPaywallOpen(true)
      const featureLabel = (event as CustomEvent<{ featureLabel?: string }>)
        .detail?.featureLabel
      if (featureLabel) {
        setPaywallFeatureLabel(featureLabel)
      }
    }
    window.addEventListener('ship-fast:open-paywall', handler)
    return () => window.removeEventListener('ship-fast:open-paywall', handler)
  }, [setIsPaywallOpen])
  // Same entitlement source as Lakebed deploy — returns requiresPayment: true
  // for anonymous, non-owner, and non-subscriber callers (safe default).
  // checkTranslationEntitlementQuery returns auth_required/forbidden (not
  // payment_required) for those cases, which would hide the crown.
  const exportEntitlement = useLiveQuery(
    api.sessions.getLakebedDeploymentEntitlementByLookup,
    resolvedSessionId === undefined ? 'skip' : { lookup: resolvedSessionId },
    { throwOnError: true },
  )
  const shipRequiresPayment = exportEntitlement?.requiresPayment === true
  const shipEntitlementCode = exportEntitlement?.entitlement
  // Ownership gate for inline editing. `editingEntitlement` returns
  // `forbidden` (non-owner signed in) or `auth_required` (anonymous) —
  // neither should be allowed to enter edit mode. Only the owner (or
  // admin / dev-bypass) gets `allowed: true`. Without this, any signed-in
  // user navigating to someone else's session from the gallery can enter
  // edit mode and modify the DOM (the backend rejects the save, but the
  // UX is broken — they see the toolbar, make changes, then get an error).
  // NOTE: must stay after ALL useQuery calls above — the production minifier
  // (rolldown/oxc) groups useQuery calls and can reorder them after this
  // const, creating a TDZ ("Cannot access 'Y' before initialization").
  // Treat the loading state (undefined) as "not allowed" so the editing rail
  // doesn't flash visible for non-owners before the entitlement resolves.
  // The owner sees a brief delay instead — preferable to a flash + layout jump.
  const canEditSession = editingEntitlement?.allowed === true
  // AI refinements (suggestion cards + Edit-with-AI prompt): every owner may
  // run them — Pro without limit, free users (anonymous or signed in) once
  // per generated site. The server enforces the allowance and answers
  // refinement_allowance_exhausted / auth_required when it will not; only
  // then does a prompt open.
  const canRunAiRefinement =
    canEditSession || sessionOwnership?.allowed === true
  const refinementAllowance = useLiveQuery(
    api.sessions.getRefinementAllowance,
    ownedSidePanelQueryArgs,
  )
  // Force-exit edit mode if the entitlement resolves to forbidden (non-owner
  // navigated to someone else's session while already in edit mode).
  useEffect(() => {
    if (editMode && editingEntitlement?.allowed === false) {
      setEditMode(false)
    }
  }, [editMode, editingEntitlement?.allowed])
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      target.closest('input, textarea, [contenteditable="true"]') !== null

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Alt' ||
        event.repeat ||
        event.defaultPrevented ||
        isTypingTarget(event.target) ||
        editMode ||
        !canEditSession
      ) {
        return
      }
      temporaryEditModeRef.current = true
      setEditMode(true)
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Alt' || !temporaryEditModeRef.current) return
      temporaryEditModeRef.current = false
      closeInlineEditingSurface('cancel')
      setEditMode(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [canEditSession, closeInlineEditingSurface, editMode])
  // auth_required/anonymous → Clerk sign-in modal; payment_required → paywall.
  const handleShipBlockedClick = () => {
    if (
      shipEntitlementCode === 'anonymous' ||
      shipEntitlementCode === 'auth_required'
    ) {
      openSignIn()
    } else {
      setIsPaywallOpen(true)
    }
  }
  // Editing/publish/regenerate are gated by `editingEntitlement`. The
  // `requireSignInForEdit()` guard already handles the auth_required /
  // anonymous case (opens Clerk sign-in). When that passes but
  // `canEditSession` is still false, the only remaining causes are
  // `payment_required` (owner without an active subscription) or
  // `forbidden` / `not_found` (non-owner). `payment_required` must open the
  // paywall — surfacing the export entitlement's Lakebed copy as a toast is
  // misleading and blocks the upgrade path.
  const handleEditingEntitlementBlocked = (featureLabel: string) => {
    if (editingEntitlement?.code === 'payment_required') {
      setPaywallFeatureLabel(featureLabel)
      setIsPaywallOpen(true)
      return
    }
    toast.error(editingEntitlement?.message ?? 'You do not own this session')
  }
  const handleToggleElementEdit = useCallback(() => {
    if (editMode) {
      setEditMode(false)
      return
    }
    if (!requireSignInForEdit()) return
    if (!canEditSession) {
      handleEditingEntitlementBlocked('Inline editing')
      return
    }
    setEditMode(true)
  }, [
    canEditSession,
    editMode,
    handleEditingEntitlementBlocked,
    requireSignInForEdit,
  ])
  const recordAdminAccess = useMutation(api.admin_audit.recordAccess)
  // Audits *privileged* reach only. The mutation writes nothing unless the
  // Clerk-signed identity is an admin, so this call is a no-op for owners and
  // ordinary visitors and the client is never the authority.
  useAdminAccessAudit(
    recordAdminAccess,
    resolvedSessionId
      ? {
          action: 'session.read',
          resourceType: 'session',
          resourceId: resolvedSessionId,
          ...(typeof window === 'undefined'
            ? {}
            : parseAccessProvenance(window.location.search)),
        }
      : null,
  )
  const regenerateSession = useMutation(api.sessions.regenerateSession)
  const setThemeOverrideMutation = useMutation(api.sessions.setThemeOverride)
  const setPreferredLanguageMutation = useMutation(
    api.sessions.setPreferredLanguage,
  )
  const setBrandLogoMutation = useMutation(api.sessions.setBrandLogo)
  const setSessionVisibilityMutation = useMutation(
    api.sessions.setSessionVisibility,
  )
  // Admin-only: hard-delete the current session. `deleteMine` bypasses
  // ownership for admins, so this works on any session on localhost/staging.
  const deleteSessionMutation = useMutation(api.sessions.deleteMine)
  // Lakebed merge mutation for module prop edits (inline text → structured data).
  const mergeLakebedData = useMutation(api.lakebed.mergeSessionData)
  const editController = useEditController(resolvedSessionId || sessionId)
  const undoRedo = useUndoRedo(editController)
  const reorder = useReorderElement({
    sessionId: resolvedSessionId,
    getSource: async () => {
      // Fetch the current generated source from the generation view
      return generationView?.homeModule?.source
    },
  })

  useEffect(() => {
    if (typeof window === 'undefined' || !isPreviewReady || !generationView) {
      return
    }

    const session = generationView.session
    if (!session?.prompt) return

    // NOTE: Do NOT persist the prompt to localStorage here. The home page's
    // unified prompt-session cache (ship-fast:prompt-session-cache) is cleared
    // when the user hits Generate. Re-writing the prompt here would undo
    // that clear, causing the old prompt to reappear when the user navigates
    // back to home. The cache is managed solely by usePromptHomeController.
  }, [generationView, isPreviewReady])

  // Listen for navigation messages from the generated HTML iframe.
  // When a user clicks a link, the navigation guard script sends a
  // 'ship-fast-nav' postMessage. The subpage is loaded from Convex
  // (pre-generated during orchestration) via the useQuery hook above.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handler = (event: MessageEvent<unknown>) =>
      handlePreviewPageMessage(
        event,
        window.location.origin,
        subpagePath?.replace(/^\/+/, '') ?? null,
        (page) => setSubpagePath(page === null ? null : `/${page}`),
      )
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [subpagePath])
  const visualProducts = useMemo(
    () =>
      extractGeneratedCommerceProducts({
        source:
          generationView?.latestPreview?.generatedSource ?? homeModule?.source,
        siteSpecJson:
          generationView?.siteSpec?.specJson ??
          generationView?.latestPreview?.siteSpecJson,
      }),
    [
      generationView?.latestPreview?.generatedSource,
      generationView?.latestPreview?.siteSpecJson,
      generationView?.siteSpec?.specJson,
      homeModule?.source,
    ],
  )
  const visualProductCount = visualProducts.length
  const persistedPreviewLocale =
    generationView?.session.preferredLanguage?.trim().toLowerCase() || 'en'
  const activePreviewLocale =
    previewLanguageSelection !== null &&
    previewLanguageSelection.sessionId === resolvedSessionId
      ? previewLanguageSelection.locale
      : persistedPreviewLocale
  useEffect(() => {
    if (!previewLanguageSelection) return
    if (
      previewLanguageSelection.sessionId !== resolvedSessionId ||
      previewLanguageSelection.locale === persistedPreviewLocale
    ) {
      setPreviewLanguageSelection(null)
    }
  }, [persistedPreviewLocale, previewLanguageSelection, resolvedSessionId])
  useEffect(() => {
    const pendingLanguage = pendingLanguageRef.current
    if (
      pendingLanguage !== undefined &&
      pendingLanguage.sessionId !== resolvedSessionId
    ) {
      pendingLanguageRef.current = undefined
    }
  }, [resolvedSessionId])
  const cloneHomePage =
    clonePageNav.pages.find((page) => page.isHome) ?? clonePageNav.pages[0]
  const activePreviewPage = clonePageNav.isClone
    ? clonePageNav.currentPath || cloneHomePage?.pathname || '/'
    : '/'
  // Generated sites show one page module at a time; the AI editor must know
  // which one (site-model contract: route <-> module key).
  const aiEditPage =
    !clonePageNav.isClone && subpagePath !== null
      ? moduleKeyToRoute(routeToModuleKey(subpagePath))
      : activePreviewPage
  const shouldApplyPersistedHomeEdits =
    !clonePageNav.isClone || activePreviewPage === cloneHomePage?.pathname

  const imageOverrides = useMemo(() => {
    const map: Record<string, string> = {}
    if (!shouldApplyPersistedHomeEdits) return map
    for (const edit of editController.edits ?? []) {
      if (
        edit.editType === 'image' &&
        typeof edit.beforeText === 'string' &&
        typeof edit.afterText === 'string' &&
        !(edit.beforeText in map)
      ) {
        // edits are newest-first, so the first seen alt wins (latest swap).
        map[edit.beforeText] = edit.afterText
      }
    }
    return map
  }, [editController.edits, shouldApplyPersistedHomeEdits])

  const styleOverrides = useMemo(() => {
    const seen = new Set<string>()
    const overrides: Array<{
      classAnchor: string
      occurrenceIndex: number
      style: string
    }> = []
    if (!shouldApplyPersistedHomeEdits) return overrides
    for (const edit of editController.edits ?? []) {
      if (
        edit.editType === 'style' &&
        typeof edit.beforeText === 'string' &&
        typeof edit.afterText === 'string'
      ) {
        const occurrenceIndex = edit.occurrenceIndex ?? 0
        const key = `${edit.beforeText}#${occurrenceIndex}`
        // edits are newest-first, so the first seen class+occurrence wins.
        if (seen.has(key)) continue
        seen.add(key)
        overrides.push({
          classAnchor: edit.beforeText,
          occurrenceIndex,
          style: edit.afterText,
        })
      }
    }
    return overrides
  }, [editController.edits, shouldApplyPersistedHomeEdits])

  const textOverrides = useMemo(() => {
    const overrides: Array<{
      beforeText: string
      afterText: string
      occurrenceIndex?: number
    }> = []
    if (!shouldApplyPersistedHomeEdits) return overrides
    for (const edit of editController.edits ?? []) {
      if (
        edit.editType === 'text' &&
        typeof edit.beforeText === 'string' &&
        typeof edit.afterText === 'string' &&
        editAppliesToLocale(edit, activePreviewLocale)
      ) {
        // edits are newest-first, so the first seen text wins (latest edit).
        overrides.push({
          beforeText: edit.beforeText,
          afterText: edit.afterText,
          occurrenceIndex: edit.occurrenceIndex,
        })
      }
    }
    return overrides
  }, [activePreviewLocale, editController.edits, shouldApplyPersistedHomeEdits])

  const aiThemeName = useMemo(
    () => readSiteThemeName(generationView?.siteSpec?.specJson),
    [generationView?.siteSpec?.specJson],
  )
  const aiCustomTheme = useMemo(
    () => extractAiThemeFromSpecJson(generationView?.siteSpec?.specJson),
    [generationView?.siteSpec?.specJson],
  )
  const serverThemeOverride = generationView?.session.themeOverride
  useEffect(() => {
    if (serverThemeOverride) {
      setSelectedTheme(serverThemeOverride)
    }
  }, [serverThemeOverride])
  const serverThemeMode = generationView?.session.themeMode
  useEffect(() => {
    if (serverThemeMode) {
      setIsDark(serverThemeMode === 'dark')
    }
  }, [serverThemeMode])
  // When selectedTheme is null (Default), use the AI's custom theme if available,
  // otherwise fall back to any named theme the AI picked.
  const effectiveTheme = selectedTheme ?? aiThemeName
  const themeStyles = useMemo(() => {
    // If user selected Default (null) and AI generated a custom theme, use it.
    // extractAiThemeFromSpecJson already handles empty dark variant fallback.
    if (!selectedTheme && aiCustomTheme) {
      return aiCustomTheme as unknown as ReturnType<typeof resolveThemeStyles>
    }
    return resolveThemeStyles(effectiveTheme)
  }, [selectedTheme, aiCustomTheme, effectiveTheme])
  const activeThemeLabel = useMemo(
    () => formatThemeName(effectiveTheme),
    [effectiveTheme],
  )
  const serverBrandLogo = generationView?.session.selectedBrandLogo ?? null
  useEffect(() => {
    // Convex can publish an unchanged session snapshot while the logo mutation
    // is in flight. Do not let that stale snapshot overwrite the optimistic
    // selection before the preview has a chance to render it.
    if (pendingBrandLogoRef.current !== undefined) return
    setSelectedBrand(serverBrandLogo)
  }, [serverBrandLogo])
  const activeBrand = selectedBrand ?? serverBrandLogo
  const activeBrandIcon = activeBrand?.logo ?? activeBrand?.icon ?? null
  const activeThemeButtonStyle = useMemo(
    () => themeButtonStyle(themeStyles, isDark),
    [themeStyles, isDark],
  )
  const previewDeviceWidth =
    currentDevice === 'desktop'
      ? '100%'
      : currentDevice === 'tablet'
        ? '820px'
        : '390px'
  const previewDeviceStyle: CSSProperties = {
    width: previewDeviceWidth,
    minWidth: 0,
    maxWidth: '100%',
    height: '100%',
    overflow: 'hidden',
  }

  const navigate = useNavigate()
  const handleBackClick = useCallback(() => {
    if (isDashboardExiting) return

    closeInlineEditingSurface('cancel')
    // Back always returns to the home page. Previously this used
    // router.history.back() when canGoBack was true, but that sent the user
    // to wherever they came from (gallery, my-sites) instead of the homepage
    // — which was unpredictable. Always navigating to '/' is consistent.
    setIsDashboardExiting(true)
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'home' }),
    )
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    window.setTimeout(
      () => {
        startViewTransition(() => {
          void navigate({ to: '/', resetScroll: true })
        })
      },
      reduceMotion ? 0 : 260,
    )
  }, [closeInlineEditingSurface, isDashboardExiting, navigate])

  useEffect(() => {
    const preventReloadDuringSave = (event: BeforeUnloadEvent) => {
      if (!dashboardSaves.hasPending()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', preventReloadDuringSave)
    return () => {
      window.removeEventListener('beforeunload', preventReloadDuringSave)
    }
  }, [dashboardSaves])

  const publishedUrl =
    deploymentStatus?.status === 'ready' ? deploymentStatus.url : undefined
  const deployedPreviewIsStale =
    typeof generationView?.session.previewVersion === 'number' &&
    typeof deploymentStatus?.previewVersion === 'number' &&
    generationView.session.previewVersion > deploymentStatus.previewVersion
  // The URL pill always shows the shipfast subdomain URL — never the lakebed
  // deploy URL, even when the latest deployment was to lakebed. The slug is
  // shared across providers, so the server derives the shipfast URL from it
  // via DEPLOYMENT_BASE_DOMAIN (the same env that produced the publish URL).
  const shipfastSubdomainUrl =
    deploymentStatus?.status === 'ready' && deploymentStatus.shipfastUrl
      ? deploymentStatus.shipfastUrl
      : undefined
  const activeSessionId = resolvedSessionId ?? sessionId
  const [, setOwnerSecretHydrationVersion] = useState(0)
  useEffect(() => {
    let active = true
    // Mirror the anonymous identity into cookies the server reads, so the
    // next server render of a dashboard shows this visitor's own rail and
    // free-build count (owner-cookies.ts; the IndexedDB hydration below
    // mirrors every stored owner secret).
    mirrorAnonymousClientIdCookie(getOwnedAnonymousClientId())
    void hydrateAnonymousOwnerSecretsFromIndexedDb().then(() => {
      if (!active) return
      const ownerSecret = readAnonymousOwnerSecret(
        window.localStorage,
        activeSessionId,
      )
      if (ownerSecret) mirrorOwnerSecretCookie(activeSessionId, ownerSecret)
      setOwnerSecretHydrationVersion((version) => version + 1)
    })
    return () => {
      active = false
    }
  }, [activeSessionId])
  // Host-dependent, so decided only after mount: the server cannot see the
  // host the browser uses, and a differing first render makes React discard
  // the whole server-rendered dashboard (hydration mismatch).
  const canDeleteSession =
    isAdmin && hasMounted && isLocalOrStagingHost(window.location.hostname)
  const accountTier = isAdmin
    ? 'admin'
    : isProStatusLoading
      ? 'checking'
      : hasPro
        ? 'pro'
        : 'free'
  // The Pro crown on Edit with AI only where AI refinement really needs Pro.
  const showsAiEditProCrown = accountTier === 'free' && !canRunAiRefinement
  // Every free owner gets the one-tap refinements ("Make it feel like
  // mine"); the free tier no longer has a one-refinement Proof 2 stage.
  const showRefinementSuggestions =
    !hasPro && sessionOwnership?.allowed === true
  const activeAnonymousOwnerSecret = hasMounted
    ? (readAnonymousOwnerSecret(window.localStorage, activeSessionId) ??
      serverOwnerSecret)
    : serverOwnerSecret
  const basePreviewUrl =
    shipfastSubdomainUrl ?? publishedUrl ?? `/generate/${sessionId}`
  const currentUrl = basePreviewUrl
  // Heal revisions patch homeModule.source in place without bumping
  // previewVersion. The iframe's src is a data: URL built from source, so a
  // live heal patch would silently reload the page mid-view — instead the
  // displayed source is pinned to the current previewVersion and the live
  // iframe gets a media-refresh message via mediaRevision (never a DOM morph:
  // see GeneratedModulePreview). Healed HTML is still served everywhere else
  // (preview-raw, exports, next mount).
  const previewVersionPin = generationView?.session.previewVersion
  const homeSourcePinRef = useRef<{
    version: number | undefined
    sessionId: string | undefined
    source: string
  }>({ version: undefined, sessionId: undefined, source: '' })
  // A server-rendered entry first renders from the slim half (no page
  // sources), so the first pin is empty; the sources arrive later under the
  // same previewVersion. An empty pin never painted anything, so it takes the
  // source when it arrives — otherwise a private site (no server document)
  // never got a frame on a direct load (staging, 2026-11-07).
  if (
    homeSourcePinRef.current.version !== previewVersionPin ||
    homeSourcePinRef.current.sessionId !== activeSessionId ||
    (homeSourcePinRef.current.source === '' && !!homeModule?.source)
  ) {
    homeSourcePinRef.current = {
      version: previewVersionPin,
      sessionId: activeSessionId,
      source: homeModule?.source ?? '',
    }
  }
  const renderedPreviewSource =
    subpageHtml !== null
      ? subpageHtml
      : clonePageNav.isClone && clonePageNav.currentHtml
        ? clonePageNav.currentHtml
        : homeSourcePinRef.current.source
  const activePreviewIdentity = JSON.stringify([
    activeSessionId,
    activePreviewLocale,
    activePreviewPage,
  ])
  const renderedPreviewRevision = `${generationView?.session.previewVersion ?? 0}`
  const renderedPreviewKey = `${renderedPreviewRevision}:${JSON.stringify([
    activeSessionId,
    activePreviewPage,
    activePreviewLocale,
  ])}`
  // Readiness and the mounted preview are keyed on the surface identity, NOT
  // the version: a version bump must not hide or remount the live iframe.
  const renderedPreviewIdentityKey = getPreviewIdentityKey(
    activeSessionId,
    activePreviewPage,
    activePreviewLocale,
  )
  const isPreviewLoaded = previewReadyKey === renderedPreviewIdentityKey
  // The reveal is over once the shell is up and the site has painted.
  // The page's loader is a Suspense fallback in the route
  // (`-generate-dashboard-route.tsx`): the dashboard only mounts once the
  // session's page exists (or the wait ended), so it shows itself as soon as
  // it runs in the browser — its cockpit opening out of the loader's frame
  // (`cockpit-direct-entry`). Fresh launches, reloads and finished sites all
  // take this one path.
  const isDashboardActive = hasMounted
  const isPreviewRevealComplete = isDashboardActive && isPreviewLoaded
  // `/api/site-doc` reads anonymously, so a private site only ever gets its
  // dark 404 placeholder there (an all-black frame, staging 2026-11-07): the
  // owner's browser builds that document itself, like any later source.
  const serverDocumentUrl =
    serverDocument && generationView?.session.isPrivate !== true
      ? siteDocumentUrl(sessionId, null)
      : null
  // Last-resort fallback ONLY: the authoritative readiness signal is the
  // preview iframe's own onLoad (+ double rAF), which fires on every render
  // path. If Convex says preview_ready and the frame somehow never reports
  // (unload crash before onLoad, rAF starved by a background tab), the worst
  // case is a short grace delay, not a dead screen. A forced reveal is
  // recorded in the launch trace so a degraded path stays visible.
  useEffect(() => {
    if (!isPreviewReady || isPreviewLoaded) return
    const watchdog = window.setTimeout(() => {
      recordGenerationLaunchPhase(
        resolvedSessionId ?? sessionId,
        'watchdog_forced_reveal',
      )
      setPreviewReadyKey(renderedPreviewIdentityKey)
    }, 2500)
    return () => window.clearTimeout(watchdog)
  }, [
    isPreviewReady,
    isPreviewLoaded,
    renderedPreviewIdentityKey,
    resolvedSessionId,
    sessionId,
  ])

  // Records the launch trace phases (dashboard_mounted → source_ready →
  // iframe_ready → presented) as the corresponding state flips. Iframe
  // readiness is derived from the same `isPreviewLoaded` state that gates
  // the reveal, so a lost bridge message can no longer strand the trace.
  useGenerationLaunchTiming({
    sessionId: resolvedSessionId ?? sessionId,
    previewKey: renderedPreviewIdentityKey,
    sourceReady: isPreviewRenderable,
    iframeReady: isPreviewLoaded,
    revealComplete: isPreviewRevealComplete,
    failed: isMissingSession || hasGenerationFailure,
  })

  // A finished session opened directly (share link, my-sites, reload) shows
  // its chrome as soon as Convex reports the terminal status, instead of
  // staying invisible until the preview iframe paints. The preview surface
  // keeps its own opacity gate on `isPreviewLoaded` and fades in on paint,
  // so the shell is never blocked on the slowest step of the waterfall.
  const isDirectEntryRevealable =
    generationView?.session.status === 'preview_ready'
  // Render-time twin of `isDashboardActive` for direct entry. The route loader
  // seeds the generation view during SSR, so a finished session's shell is
  // visible (and its CSS entry animation running) in the server HTML, before
  // any effect could flip `isDashboardActive`.
  // Server-rendered entry, before the generation view reaches the browser:
  // the frame already shows the session's server document, so show the
  // shell around it instead of an empty page. Only a finished session has a
  // server document: a session still building (its wait ended at the
  // generation deadline) gets no frame rather than the empty 404 document.
  // Anything but a finished session takes over from the usual branches once
  // the data arrives.
  const showsServerDocument =
    serverDocumentUrl !== null &&
    (generationView === undefined ||
      (awaitsPageSources && generationView?.session.status === 'preview_ready'))
  const isShellVisible =
    isDashboardActive || isDirectEntryRevealable || showsServerDocument
  // An in-app navigation keeps the loader on screen until the site's frame
  // has painted, then opens the cockpit out of it around the painted site —
  // never a shell around a blank, dark or white frame. (A server-rendered
  // document paints its frame before any script runs; the preview watchdog
  // bounds the wait.) The frame loads beneath the loader.
  const holdsLoaderForFrame =
    openedFromLoader &&
    !serverRendered &&
    !isPreviewLoaded &&
    !isMissingSession &&
    !hasGenerationFailure &&
    isPreviewRenderable
  // No loader was painted before this dashboard (its page was ready at
  // once): the held loader appears at rest — risen, without the sound.
  const [restingLoaderFrom] = useState(() =>
    typeof performance === 'undefined' ? 0 : performance.now() - 3_000,
  )
  const cockpitEntryAnimation = openedFromLoader
    ? 'cockpitFromLoader'
    : 'cockpitDirectEntry'
  // A server-streamed cockpit can finish opening before hydration attaches
  // `onAnimationEnd`: settle it if its animation is already over.
  useEffect(() => {
    if (!isShellVisible || isDirectEntrySettled || holdsLoaderForFrame) return
    const cockpit = document.getElementById('dashboard-cockpit')
    if (cockpit === null || typeof cockpit.getAnimations !== 'function') return
    const opening = cockpit
      .getAnimations()
      .some(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === cockpitEntryAnimation &&
          animation.playState === 'running',
      )
    if (!opening) setIsDirectEntrySettled(true)
  }, [
    isShellVisible,
    isDirectEntrySettled,
    cockpitEntryAnimation,
    holdsLoaderForFrame,
  ])
  // Fresh-launch brand handoff, as the old loader's grow did: while the
  // cockpit opens out of the loader frame, the persistent mark (centred over
  // the loader) rides the frame's top edge down into the shell bar, scaling
  // with it. Read from the opening's live clip each frame; it only moves the
  // mark in its `generation-shell` stage (see `data-frame-follow` in
  // styles.css), and ends when the cockpit settles.
  useLayoutEffect(() => {
    if (
      !openedFromLoader ||
      holdsLoaderForFrame ||
      !isShellVisible ||
      isDirectEntrySettled
    ) {
      return
    }
    const cockpit = document.getElementById('dashboard-cockpit')
    const logo = document.querySelector<HTMLElement>(
      '[data-brand-anchor="shared-brand-logo"]',
    )
    if (cockpit === null || logo === null) return
    let initialInset: number | undefined
    let frame = 0
    const follow = () => {
      const clip = /inset\(\s*([\d.]+)px/.exec(
        getComputedStyle(cockpit).clipPath,
      )
      const inset = clip === null ? 0 : Number(clip[1])
      initialInset ??= inset
      const progress = initialInset > 0 ? 1 - inset / initialInset : 1
      logo.dataset.frameFollow = 'true'
      logo.style.setProperty(
        '--sf-frame-follow-top',
        `${cockpit.getBoundingClientRect().top + inset + 28}px`,
      )
      logo.style.setProperty(
        '--sf-frame-follow-scale',
        `${1.6 + (0.22 - 1.6) * progress}`,
      )
      frame = window.requestAnimationFrame(follow)
    }
    frame = window.requestAnimationFrame(follow)
    return () => {
      window.cancelAnimationFrame(frame)
      delete logo.dataset.frameFollow
      logo.style.removeProperty('--sf-frame-follow-top')
      logo.style.removeProperty('--sf-frame-follow-scale')
    }
  }, [
    openedFromLoader,
    holdsLoaderForFrame,
    isShellVisible,
    isDirectEntrySettled,
  ])

  useEffect(() => {
    if (!isDashboardActive || !isDirectEntryRevealable) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!reduce && !isDirectEntrySettled) return

    // The persistent brand mark settles into the shell bar once the cockpit
    // has finished opening.
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', {
        detail: 'direct-shell-ready',
      }),
    )
  }, [isDashboardActive, isDirectEntryRevealable, isDirectEntrySettled])

  // Newsletter dialog trigger:
  // - Only after the visitor scrolls the generated site
  //   (NEWSLETTER_SCROLL_DEPTH_VIEWPORTS), for fresh generations and opened
  //   sessions alike; for fresh generations, never before the reveal completes
  // - Only for anonymous visitors (not signed in)
  // - Respects sessionStorage skip and localStorage submitted flags
  useEffect(() => {
    if (!newsletterDialogEnabled) return
    if (isSignedIn) return
    if (!hasScrolledPreviewForNewsletter) return
    if (typeof window === 'undefined') return

    const alreadySubmitted = localStorage.getItem(
      'ship-fast:newsletter:submitted',
    )
    if (alreadySubmitted) return

    const skippedThisSession = sessionStorage.getItem(
      'ship-fast:newsletter:skipped',
    )
    if (skippedThisSession) return

    if (startedFromGenerationFlow && !isPreviewRevealComplete) return

    setIsNewsletterDialogOpen(true)
  }, [
    newsletterDialogEnabled,
    isSignedIn,
    hasScrolledPreviewForNewsletter,
    startedFromGenerationFlow,
    isPreviewRevealComplete,
  ])

  // Last-known-good: if the current source crashed during render, fall back
  // to the last source that rendered successfully. This enables incremental
  // streaming — a broken chunk doesn't blank the preview.
  const effectivePreviewSource =
    crashedSource && lastGoodSourceRef.current
      ? lastGoodSourceRef.current
      : renderedPreviewSource
  const getPreviewEditAuthToken = useCallback(
    () => getToken({ template: 'convex' }).catch(() => null),
    [getToken],
  )
  const handleSelectedEditAccepted = useCallback(
    () => closeInlineEditingSurface('cancel'),
    [closeInlineEditingSurface],
  )
  // Sign-up / upgrade prompts open only on the server's explicit verdict for
  // an AI refinement — never pre-emptively on the client.
  const handlePreviewEditAccessBlocked = useCallback(
    (code: PreviewPromptEditAccessCode) => {
      if (code === 'auth_required') {
        openSignIn()
        return
      }
      setPaywallFeatureLabel(
        code === 'refinement_allowance_exhausted'
          ? 'Unlimited AI refinements'
          : 'AI edit',
      )
      setIsPaywallOpen(true)
    },
    [openSignIn, setIsPaywallOpen],
  )
  const getPreviewEditBaseSnapshot = useCallback(
    (context?: PreviewEditContext) => ({
      activeRoute: context?.activeRoute,
      commerceConfig,
      deviceMode: currentDevice,
      editMode,
      imageOverrides: { ...imageOverrides },
      isDark,
      key: renderedPreviewKey,
      locale: activePreviewLocale,
      previewVersion:
        generationView?.latestPreview?.version ??
        generationView?.session.previewVersion,
      prompt: generationView?.session.prompt ?? '',
      selectedBrandLogo: activeBrand,
      siteSpecJson: generationView?.siteSpec?.specJson,
      source: effectivePreviewSource,
      styleOverrides: [...styleOverrides],
      textOverrides: [...textOverrides],
      themeStyles,
    }),
    [
      activeBrand,
      activePreviewLocale,
      commerceConfig,
      currentDevice,
      editMode,
      effectivePreviewSource,
      generationView,
      imageOverrides,
      isDark,
      renderedPreviewKey,
      styleOverrides,
      textOverrides,
      themeStyles,
    ],
  )
  const currentPreviewVersion =
    generationView?.latestPreview?.version ??
    generationView?.session.previewVersion
  const {
    captureCandidateContext,
    capturePreviewContext,
    error: sectionEditError,
    isSubmitting: isSectionEditing,
    markPreviewCrashed,
    markPreviewReady,
    markRestoredPreviewCrashed,
    markRestoredPreviewReady,
    previewEditContext,
    requestBasePreviewVersion,
    submit: submitPreviewPromptEdit,
    transition: previewEditTransition,
  } = usePreviewPromptEdit({
    anonymousOwnerSecret: activeAnonymousOwnerSecret,
    currentPreviewVersion,
    getAuthToken: getPreviewEditAuthToken,
    getBaseSnapshot: getPreviewEditBaseSnapshot,
    onAccessBlocked: handlePreviewEditAccessBlocked,
    onSelectedEditAccepted: handleSelectedEditAccepted,
    rollbackPreviewVersion: editController.rollbackVersion,
    sessionId: resolvedSessionId,
    trackSave: trackDashboardSave,
  })
  // A refinement started from a suggestion card can fail after the composer
  // was closed; its error must still be seen, never a silent no-op. With the
  // composer open the error renders inside it instead.
  const toastedSectionEditErrorRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (sectionEditError === toastedSectionEditErrorRef.current) return
    toastedSectionEditErrorRef.current = sectionEditError
    if (sectionEditError && !isComposerOpen) toast.error(sectionEditError)
  }, [isComposerOpen, sectionEditError])
  const displayedPreviewSource =
    previewEditTransition?.snapshot.source ?? effectivePreviewSource
  const stagedPreviewCandidate =
    previewEditTransition !== null &&
    currentPreviewVersion !== undefined &&
    ((previewEditTransition.status === 'pending' &&
      currentPreviewVersion !==
        previewEditTransition.snapshot.previewVersion) ||
      (previewEditTransition.status === 'rejected' &&
        previewEditTransition.expectedPreviewVersion !== undefined &&
        currentPreviewVersion ===
          previewEditTransition.snapshot.previewVersion))
      ? {
          commerceConfig,
          deviceMode: currentDevice,
          imageOverrides,
          isDark,
          key: renderedPreviewKey,
          prompt: generationView?.session.prompt ?? '',
          selectedBrandLogo: activeBrand,
          siteSpecJson: generationView?.siteSpec?.specJson,
          source: renderedPreviewSource,
          styleOverrides,
          textOverrides,
          themeStyles,
          ...((
            previewEditTransition.status === 'rejected'
              ? previewEditTransition.snapshot.activeRoute
              : (previewEditTransition.preferredRoute ??
                previewEditTransition.snapshot.activeRoute)
          )
            ? {
                preferredRoute:
                  previewEditTransition.status === 'rejected'
                    ? previewEditTransition.snapshot.activeRoute
                    : (previewEditTransition.preferredRoute ??
                      previewEditTransition.snapshot.activeRoute),
              }
            : {}),
          onReady: () =>
            previewEditTransition.status === 'rejected'
              ? markRestoredPreviewReady(currentPreviewVersion)
              : markPreviewReady(currentPreviewVersion),
          onCrashed: () =>
            previewEditTransition.status === 'rejected'
              ? markRestoredPreviewCrashed()
              : markPreviewCrashed(currentPreviewVersion),
          onEditContextChange: captureCandidateContext,
        }
      : undefined
  const { handleAiEditSubmit, handleSectionEditSubmit } =
    useDashboardPromptEditHandlers({
      activePreviewPage: aiEditPage,
      basePreviewVersion: requestBasePreviewVersion ?? 0,
      getPreviewScrollElement: getPreviewScrollEl,
      inspectorSelection,
      previewEditContext,
      resolvedSessionId,
      savedPreviewScrollRef,
      submit: submitPreviewPromptEdit,
      toolbarActiveElement: toolbarState.activeElement,
    })
  // Reset crash state when a new source arrives (different from the crashed one)
  useEffect(() => {
    if (crashedSource !== null && renderedPreviewSource !== crashedSource) {
      setCrashedSource(null)
    }
  }, [crashedSource, renderedPreviewSource])
  // Track last good source after a successful render (no crash)
  useEffect(() => {
    if (
      effectivePreviewSource &&
      effectivePreviewSource.trim().length > 0 &&
      !crashedSource &&
      previewEditTransition === null
    ) {
      lastGoodSourceRef.current = effectivePreviewSource
    }
  }, [effectivePreviewSource, crashedSource, previewEditTransition])
  const activePreviewIdentityRef = useRef(activePreviewIdentity)
  activePreviewIdentityRef.current = activePreviewIdentity
  const previousPreviewIdentityRef = useRef(activePreviewIdentity)
  const previousRenderedPreviewStateRef = useRef({
    identity: activePreviewIdentity,
    revision: renderedPreviewRevision,
  })

  useEffect(() => {
    if (previousPreviewIdentityRef.current === activePreviewIdentity) return
    previousPreviewIdentityRef.current = activePreviewIdentity
    if (activeLinkEditsRef.current > 0) {
      // Link edits have no optimistic DOM mutation to roll back. Keep their
      // still-connected target anchored while the request completes, but
      // discard any unrelated text draft before accepting the new context.
      finishPendingTextEdit('cancel')
      return
    }
    closeInlineEditingSurface('cancel')
  }, [activePreviewIdentity, closeInlineEditingSurface, finishPendingTextEdit])

  useEffect(() => {
    const previous = previousRenderedPreviewStateRef.current
    const identityChanged = previous.identity !== activePreviewIdentity
    const revisionChanged = previous.revision !== renderedPreviewRevision
    previousRenderedPreviewStateRef.current = {
      identity: activePreviewIdentity,
      revision: renderedPreviewRevision,
    }
    if (!revisionChanged || identityChanged) return
    if (!toolbarState.isOpen && !inspectorSelection) return
    closeInlineEditingSurface('cancel')
  }, [
    activePreviewIdentity,
    closeInlineEditingSurface,
    inspectorSelection,
    renderedPreviewRevision,
    toolbarState.isOpen,
  ])

  const handleBrandSelect = useCallback(
    (brand: BrandLogoSelection) => {
      closeInlineEditingSurface('cancel')
      setSelectedBrand(brand)
      pendingBrandLogoRef.current = brand
      setHasUnpublishedChanges(true)
      if (resolvedSessionId === undefined) return
      void trackDashboardSave(
        setBrandLogoMutation({
          sessionId: resolvedSessionId,
          anonymousOwnerSecret: activeAnonymousOwnerSecret,
          brandLogo: brand,
        }),
      ).then(
        () => {
          if (pendingBrandLogoRef.current === brand) {
            pendingBrandLogoRef.current = undefined
          }
        },
        (error: unknown) => {
          setPreviewSaveError(
            error instanceof Error ? error.message : 'Failed to save brand',
          )
        },
      )
    },
    [
      activeAnonymousOwnerSecret,
      closeInlineEditingSurface,
      resolvedSessionId,
      setBrandLogoMutation,
      trackDashboardSave,
    ],
  )

  const handleThemeSelect = (theme: string) => {
    closeInlineEditingSurface('cancel')
    // Empty string = "Default (AI-generated)" — reset to null so aiTheme is used
    setSelectedTheme(theme || null)
    const pendingTheme = {
      themeOverride: theme || null,
      themeMode: isDark ? 'dark' : 'light',
    } as const
    pendingThemeOverrideRef.current = pendingTheme
    setHasUnpublishedChanges(true)
    if (resolvedSessionId === undefined) return
    void trackDashboardSave(
      setThemeOverrideMutation({
        sessionId: resolvedSessionId,
        anonymousOwnerSecret: activeAnonymousOwnerSecret,
        ...pendingTheme,
      }),
    ).then(
      () => {
        if (pendingThemeOverrideRef.current === pendingTheme) {
          pendingThemeOverrideRef.current = null
        }
      },
      (error: unknown) => {
        setPreviewSaveError(
          error instanceof Error ? error.message : 'Failed to save theme',
        )
      },
    )
  }

  const handleThemeModeToggle = () => {
    closeInlineEditingSurface('cancel')
    const nextMode = isDark ? 'light' : 'dark'
    setIsDark(!isDark)
    try {
      window.localStorage.setItem(
        'lakebed:theme-dark',
        nextMode === 'dark' ? '1' : '0',
      )
    } catch {
      // ignore
    }
    const pendingTheme = {
      themeOverride: selectedTheme,
      themeMode: nextMode,
    } as const
    pendingThemeOverrideRef.current = pendingTheme
    setHasUnpublishedChanges(true)
    if (resolvedSessionId === undefined) return
    void trackDashboardSave(
      setThemeOverrideMutation({
        sessionId: resolvedSessionId,
        anonymousOwnerSecret: activeAnonymousOwnerSecret,
        ...pendingTheme,
      }),
    ).then(
      () => {
        if (pendingThemeOverrideRef.current === pendingTheme) {
          pendingThemeOverrideRef.current = null
        }
      },
      (error: unknown) => {
        setPreviewSaveError(
          error instanceof Error ? error.message : 'Failed to save theme mode',
        )
      },
    )
  }

  const handleLanguageSelect = (language: string) => {
    closeInlineEditingSurface('cancel')
    if (!resolvedSessionId) return
    const locale = language.trim().toLowerCase() || 'en'
    const pendingLanguage = { sessionId: resolvedSessionId, locale }
    pendingLanguageRef.current = pendingLanguage
    setPreviewLanguageSelection({ sessionId: resolvedSessionId, locale })
    setHasUnpublishedChanges(true)
    void trackDashboardSave(
      setPreferredLanguageMutation({
        sessionId: resolvedSessionId,
        anonymousOwnerSecret: activeAnonymousOwnerSecret,
        preferredLanguage: locale,
      }),
    ).then(
      () => {
        if (pendingLanguageRef.current === pendingLanguage) {
          pendingLanguageRef.current = undefined
        }
      },
      (error: unknown) => {
        setPreviewSaveError(
          error instanceof Error ? error.message : 'Failed to save language',
        )
      },
    )
  }

  // Restore the preview scroll position after a remount caused by an inline
  // edit. The preview remounts when renderedPreviewKey changes (because a
  // successful edit bumps homeModule.updatedAt). The new generated source needs
  // to be compiled and rendered before the scroll container has its full
  // scrollHeight, so we retry over a few animation frames until the content
  // is tall enough to accept the saved scroll position.
  useEffect(() => {
    if (savedPreviewScrollRef.current === null) return
    const saved = savedPreviewScrollRef.current
    savedPreviewScrollRef.current = null
    let raf = 0
    let attempts = 0
    const tryRestore = () => {
      const scrollEl = getPreviewScrollEl()
      if (scrollEl && scrollEl.scrollHeight > saved) {
        scrollEl.scrollTop = saved
        return
      }
      // Content not ready yet — retry for up to ~3s (180 frames). Library
      // modules that render from Lakebed live queries (library boards,
      // tenders, …) reach full height only after their data arrives, which
      // can easily outlive a 500ms window; giving up early strands the
      // preview at the top.
      if (attempts++ < 180) {
        raf = requestAnimationFrame(tryRestore)
      }
    }
    raf = requestAnimationFrame(tryRestore)
    return () => cancelAnimationFrame(raf)
  }, [renderedPreviewKey])

  // After a section move, the preview remounts (renderedPreviewKey changes)
  // and the moved section lands in a new position. Scroll it into view so the
  // user sees the result of the move instead of being dumped at the top.
  useEffect(() => {
    if (pendingScrollToSectionRef.current === null) return
    const varName = pendingScrollToSectionRef.current
    pendingScrollToSectionRef.current = null
    let raf = 0
    let attempts = 0
    const tryScroll = () => {
      const root = document.querySelector('.genui-preview')
      const escaped =
        typeof CSS?.escape === 'function' ? CSS.escape(varName) : varName
      const el =
        root?.querySelector<HTMLElement>(`[data-element-var="${escaped}"]`) ??
        root?.querySelector<HTMLElement>(`#${escaped}`)
      if (el) {
        el.scrollIntoView({ block: 'center' })
        return
      }
      // Content not ready yet — retry for up to ~500ms (30 frames)
      if (attempts++ < 30) {
        raf = requestAnimationFrame(tryScroll)
      }
    }
    raf = requestAnimationFrame(tryScroll)
    return () => cancelAnimationFrame(raf)
  }, [renderedPreviewKey])

  const flushPendingPreviewChanges = async () => {
    if (resolvedSessionId === undefined || previewFlushInFlightRef.current)
      return

    previewFlushInFlightRef.current = true
    closeInlineEditingSurface('cancel')
    setPreviewSaveError(undefined)
    setIsPreparingDeployment(true)

    try {
      await dashboardSaves.drain()

      // Flush pending theme/mode changes before the selected provider publishes.
      const pendingTheme = pendingThemeOverrideRef.current
      if (pendingTheme) {
        await trackDashboardSave(
          setThemeOverrideMutation({
            sessionId: resolvedSessionId,
            anonymousOwnerSecret: activeAnonymousOwnerSecret,
            themeOverride: pendingTheme.themeOverride,
            themeMode: pendingTheme.themeMode,
          }),
        )
        pendingThemeOverrideRef.current = null
      }

      // Flush pending brand logo change.
      if (pendingBrandLogoRef.current !== undefined) {
        await trackDashboardSave(
          setBrandLogoMutation({
            sessionId: resolvedSessionId,
            anonymousOwnerSecret: activeAnonymousOwnerSecret,
            brandLogo: pendingBrandLogoRef.current,
          }),
        )
        pendingBrandLogoRef.current = undefined
      }

      // Flush pending language change.
      const pendingLanguage = pendingLanguageRef.current
      if (pendingLanguage?.sessionId === resolvedSessionId) {
        await trackDashboardSave(
          setPreferredLanguageMutation({
            sessionId: resolvedSessionId,
            anonymousOwnerSecret: activeAnonymousOwnerSecret,
            preferredLanguage: pendingLanguage.locale,
          }),
        )
      }
      if (pendingLanguageRef.current === pendingLanguage) {
        pendingLanguageRef.current = undefined
      }
    } catch (error) {
      setPreviewSaveError(
        error instanceof Error
          ? error.message
          : 'Failed to save preview changes',
      )
      throw error
    } finally {
      previewFlushInFlightRef.current = false
      setIsPreparingDeployment(false)
    }
  }

  const [isRegenerating, setIsRegenerating] = useState(false)
  const [regenerateError, setRegenerateError] = useState<string>()

  const handleRegenerate = async () => {
    if (resolvedSessionId === undefined || isRegenerating) return

    closeInlineEditingSurface('cancel')
    setRegenerateError(undefined)
    setIsRegenerating(true)

    try {
      const result = await regenerateSession({
        sessionId: resolvedSessionId,
      })

      if (typeof result.sessionId !== 'string' || !result.sessionId) {
        throw new Error('Regeneration failed to produce a new session.')
      }

      // Navigate to the new session's dashboard — wrapped in a view
      // transition for a smooth cross-fade between sessions.
      startViewTransition(() => {
        navigate({
          to: '/generate/$sessionId/$',
          params: { sessionId: result.sessionId },
        })
      })

      // Fire-and-forget: trigger VPS generation for the new session. The
      // Convex mutation only admits the session; the warm VPS engine must be
      // started via this route call.
      const token = await getToken({ template: 'convex' })
      void fetch(
        `/api/sessions/${encodeURIComponent(result.sessionId)}/start-generation`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        },
      ).catch((error) => {
        console.error('[regenerate] VPS generation trigger failed', {
          sessionId: result.sessionId,
          error: error instanceof Error ? error.message : String(error),
        })
        captureLogRocketException(
          error instanceof Error
            ? error
            : new Error('vps_regenerate_trigger_failed'),
          {
            tags: {
              surface: 'dashboard',
              stage: 'vps_regenerate_trigger',
              sessionId: result.sessionId,
            },
          },
        )
      })
    } catch (error) {
      setRegenerateError(
        error instanceof Error ? error.message : 'Regeneration failed',
      )
      captureLogRocketException(
        error instanceof Error ? error : new Error('regenerate_failed'),
        { tags: { surface: 'dashboard', stage: 'regenerate' } },
      )
    } finally {
      setIsRegenerating(false)
    }
  }

  const handlePreviewSelect = (_selection: PreviewSelection) => {
    // Selection no longer used with inline editing
  }

  const handleSectionSelect = (selection: InspectorSelection | null) => {
    setInspectorSelection(selection)
    if (selection) {
      // Unified: also open the InlineEditToolbar for the selected section element
      const root = document.querySelector('.genui-preview')
      const el = root?.querySelector<HTMLElement>(selection.elementPath)
      if (el) {
        const rect = el.getBoundingClientRect()
        originalStyleAttributeRef.current = el.getAttribute('style')
        setToolbarState({
          isOpen: true,
          anchorRect: rect,
          activeElement: el,
        })
      }
    } else {
      closeInlineEditingSurface('cancel')
    }
  }

  const resolveMoveVarName = () => {
    if (!inspectorSelection) return undefined
    if (inspectorSelection.elementVar) return inspectorSelection.elementVar
    const root = document.querySelector('.genui-preview')
    if (!root) return undefined
    const el = root.querySelector<HTMLElement>(inspectorSelection.elementPath)
    if (!el) return undefined
    return (
      el.getAttribute('data-element-var') ??
      el.closest('[data-element-var]')?.getAttribute('data-element-var') ??
      el.getAttribute('id') ??
      el.closest('[id]')?.getAttribute('id') ??
      undefined
    )
  }

  const handleSectionMoveUp = async () => {
    const varName = resolveMoveVarName()
    if (!varName) return
    pendingScrollToSectionRef.current = varName
    await trackDashboardSave(reorder.reorder(varName, 'up'))
  }

  const handleSectionMoveDown = async () => {
    const varName = resolveMoveVarName()
    if (!varName) return
    pendingScrollToSectionRef.current = varName
    await trackDashboardSave(reorder.reorder(varName, 'down'))
  }

  const handleElementInsert = async (input: {
    componentKey: string
    direction: InsertDirection
    componentProps: Record<string, string | number | boolean>
  }) => {
    if (!resolvedSessionId) return
    const activeElement = toolbarState.activeElement
    if (!activeElement) return
    // Save scroll position before the edit
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    setIsApplyingStyle(true)
    try {
      await trackDashboardSave(
        editController.applyCommand(
          buildElementInsertCommand(
            {
              componentKey: input.componentKey,
              direction: input.direction,
              componentProps: input.componentProps,
            },
            {
              sessionId: resolvedSessionId || sessionId,
              selectionHtml: activeElement.outerHTML,
              instruction: `Insert ${input.componentKey} ${input.direction}`,
            },
          ),
        ),
      )
      // Don't close the toolbar — user may want to insert more elements
    } finally {
      setIsApplyingStyle(false)
    }
  }

  const applyTextChange = async (change: TextChange) => {
    // ─── Module-aware path: route to Lakebed structured data ──────────────
    // When the edited text matches a module prop, persist via Lakebed merge
    // instead of the generic text-override path. This keeps the module's
    // structured data in sync with inline edits and re-renders in realtime.
    if (change.moduleProp) {
      const ctx = change.moduleProp
      try {
        // Fetch current module data to build a correct patch for collection items.
        // For scalars, we can patch directly. For collections, we need the current
        // items array to avoid clobbering siblings.
        const currentState = await mergeLakebedData({
          sessionId: (resolvedSessionId || sessionId) as Id<'sessions'>,
          module: ctx.lakebedKey ?? ctx.moduleName,
          ...(activeAnonymousOwnerSecret
            ? { anonymousOwnerSecret: activeAnonymousOwnerSecret }
            : {}),
          patch: {},
        })
        const currentData = (
          currentState &&
          typeof currentState === 'object' &&
          !Array.isArray(currentState)
            ? currentState
            : {}
        ) as Record<string, unknown>
        const patch = buildPropPatch(ctx, change.newText, currentData)
        await mergeLakebedData({
          sessionId: (resolvedSessionId || sessionId) as Id<'sessions'>,
          module: ctx.lakebedKey ?? ctx.moduleName,
          ...(activeAnonymousOwnerSecret
            ? { anonymousOwnerSecret: activeAnonymousOwnerSecret }
            : {}),
          patch,
        })
      } catch (error) {
        console.error('[Inline Edit] Lakebed module edit failed:', error)
        captureLogRocketException(
          error instanceof Error
            ? error
            : new Error('lakebed_module_edit_failed'),
          { tags: { surface: 'dashboard', stage: 'inline_edit_lakebed' } },
        )
        // Fall back to text override path
        await handleTextChangeFallback(change)
      }
      return
    }

    await handleTextChangeFallback(change)
  }

  const handleTextChange = (change: TextChange): Promise<void> => {
    const signature = JSON.stringify([
      activePreviewIdentity,
      change.oldText,
      change.newText,
      change.occurrenceIndex,
      change.moduleProp?.lakebedKey,
      change.moduleProp?.propKey,
    ])
    const existing = pendingTextChangesRef.current.get(change.element)
    if (existing?.signature === signature) return existing.promise

    const promise = trackDashboardSave(applyTextChange(change))
    const pending: PendingTextChange = { signature, promise }
    pending.promise = promise.finally(() => {
      if (pendingTextChangesRef.current.get(change.element) === pending) {
        pendingTextChangesRef.current.delete(change.element)
      }
    })
    pendingTextChangesRef.current.set(change.element, pending)
    return pending.promise
  }

  /** Original text-override path — persists via Convex createEdit. */
  const handleTextChangeFallback = async (change: TextChange) => {
    const editPreviewIdentity = activePreviewIdentity
    const tag = change.element.tagName.toLowerCase()
    const text = change.element.textContent?.slice(0, 20) || ''
    const label = `${tag.toUpperCase()}: ${text}…`
    // Save the preview scroll position before the edit. A successful edit
    // bumps the preview version, which changes renderedPreviewKey and
    // remounts the scroll container, resetting scrollTop to 0.
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    // Same source of truth as the AI's `textRewrite` tool.
    const result = await editController.applyCommand(
      buildTextRewriteCommand(
        {
          beforeText: change.oldText,
          afterText: change.newText,
          targetLabel: label,
          occurrenceIndex: change.occurrenceIndex,
        },
        {
          sessionId: resolvedSessionId || sessionId,
          instruction: 'inline edit',
        },
      ),
    )

    if (result !== true && 'error' in result) {
      // Revert the DOM change on error (includes FORBIDDEN — forking is
      // disabled, so the server error is surfaced as a toast).
      if (
        change.element.isConnected &&
        activePreviewIdentityRef.current === editPreviewIdentity
      ) {
        revertTextPreservingIcons(change.element, change.oldText)
      }
      console.error('[Inline Edit] Failed to save:', result.error)
      toast.error(result.error)
    }
  }

  const handleImageChange = (change: ImageChange) => {
    const editPreviewIdentity = activePreviewIdentity
    // Optimistic: show the new image immediately (reverted below on failure).
    // A multi-image payload previews its first URL — the carousel renders once
    // the persisted edit re-applies through imageOverrides.
    change.element.src = firstImageSrc(change.newSrc) ?? change.element.src
    // Anchor the swap on the image's `alt` (stable across renders), not its src:
    // the stored preview HTML and the live DOM resolve different /api/pexels
    // queries from the same alt, so src never matches. occurrenceIndex picks the
    // right image when several share an alt.
    const sameAlt = Array.from(
      change.element.ownerDocument.querySelectorAll('img'),
    ).filter((img) => (img as HTMLImageElement).alt === change.alt)
    const occurrenceIndex = Math.max(0, sameAlt.indexOf(change.element))
    // Save scroll position before the edit (see handleTextChange for rationale)
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    // Fire and forget - the page will reload after successful edit.
    // Same source of truth as the AI's `imageReplace` tool. `sourceAnchor: alt`
    // keeps the swap anchored on the image's stable `alt` (builder uses
    // sourceAnchor as beforeText), preserving the prior matching behaviour.
    void trackDashboardSave(
      editController
        .applyCommand(
          buildImageReplaceCommand(
            {
              src: change.newSrc,
              alt: change.alt,
              sourceAnchor: change.alt,
              occurrenceIndex,
            },
            {
              sessionId: resolvedSessionId || sessionId,
              selectedTag: 'img',
              instruction: 'inline image swap',
            },
          ),
        )
        .then(async (result) => {
          if (result !== true && 'error' in result) {
            // Revert the DOM change on error (includes FORBIDDEN — forking
            // is disabled, so the server error is surfaced as a toast).
            if (
              change.element.isConnected &&
              activePreviewIdentityRef.current === editPreviewIdentity
            ) {
              change.element.src = change.oldSrc
            }
            console.error('[Inline Edit] Failed to save image:', result.error)
            toast.error(result.error)
          }
        }),
    )
  }

  const handleImageTarget = (event: Event) => {
    const customEvent = event as CustomEvent<{
      element: HTMLImageElement
      src: string
      alt: string
    }>
    const { element } = customEvent.detail
    const rect = element.getBoundingClientRect()

    // Unified: open the InlineEditToolbar with the image element.
    // The toolbar detects <img> and shows the image swap panel.
    closeInlineEditingSurface('cancel')
    originalStyleAttributeRef.current = element.getAttribute('style')
    setToolbarState({
      isOpen: true,
      anchorRect: rect,
      activeElement: element,
    })
  }

  const handleImageSelect = (newSrc: string, originalSrc: string) => {
    const el = toolbarState.activeElement as HTMLImageElement | null
    if (el) {
      handleImageChange({
        oldSrc: originalSrc,
        newSrc,
        element: el,
        alt: el.alt ?? '',
      })
    }
  }

  const handleElementActivate = (element: HTMLElement, rect: DOMRect) => {
    if (element.tagName === 'IMG') {
      closeInlineEditingSurface('cancel')
    }
    originalStyleAttributeRef.current = element.getAttribute('style')
    setToolbarState({
      isOpen: true,
      anchorRect: rect,
      activeElement: element,
    })
  }

  // "Select parent" toolbar button — promote selection one DOM level up so the
  // user can reach gapless containers (e.g. the page root for the whole-app
  // background). Route through the inspector's select event so the cyan
  // overlay, inspectorSelection and toolbar all move together, exactly as a
  // real click on that element would.
  const handleSelectParent = (element: HTMLElement) => {
    document.dispatchEvent(
      new CustomEvent('ship-fast-inspector-select', { detail: { element } }),
    )
  }

  const handleLinkEdit = async (payload: LinkEditPayload) => {
    if (!resolvedSessionId) return
    const source = renderedPreviewSource
    if (!source) return
    // Save scroll position before the edit (see handleTextChange for rationale)
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    // Same source of truth as the AI's `linkEdit` tool — the builder performs
    // the `updateLinkInSource` patch itself, so we no longer duplicate it here.
    activeLinkEditsRef.current += 1
    try {
      const command = buildLinkEditCommand(
        {
          oldHref: payload.oldHref,
          href: payload.newHref,
          label: payload.newText,
          target: payload.target,
          rel: payload.rel,
          occurrenceIndex: payload.occurrenceIndex,
        },
        {
          sessionId: resolvedSessionId || sessionId,
          currentSource: source,
          selectedText: payload.oldText,
        },
      )
      const result = await trackDashboardSave(
        editController.applyCommand(command),
      )

      if (result !== true) {
        const errorMsg =
          typeof result === 'object' && result
            ? result.error
            : 'Failed to save link'
        console.error('[Inline Edit] Failed to save link:', errorMsg)
        toast.error(errorMsg)
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to save link'
      console.error('[Inline Edit] Failed to save link:', error)
      toast.error(errorMessage)
      captureLogRocketException(
        error instanceof Error
          ? error
          : new Error('inline_edit_link_save_failed'),
        { tags: { surface: 'dashboard', stage: 'inline_edit_link_save' } },
      )
    } finally {
      activeLinkEditsRef.current = Math.max(0, activeLinkEditsRef.current - 1)
    }
  }

  // Undo/redo restore a previous preview version, which bumps previewVersion
  // → renderedPreviewKey changes → scroll container remounts at scrollTop=0.
  // Save the scroll position before the restore so it can be restored after.
  const handleUndo = async () => {
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    await trackDashboardSave(undoRedo.undo())
  }

  const handleRedo = async () => {
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    await trackDashboardSave(undoRedo.redo())
  }

  const handleMoveUp = async () => {
    if (!toolbarState.activeElement) return
    const el = toolbarState.activeElement
    const varName =
      el.getAttribute('data-element-var') ??
      el.closest('[data-element-var]')?.getAttribute('data-element-var') ??
      el.getAttribute('id') ??
      el.closest('[id]')?.getAttribute('id') ??
      undefined
    if (varName) {
      pendingScrollToSectionRef.current = varName
      await trackDashboardSave(reorder.reorder(varName, 'up'))
    }
  }

  const handleMoveDown = async () => {
    if (!toolbarState.activeElement) return
    const el = toolbarState.activeElement
    const varName =
      el.getAttribute('data-element-var') ??
      el.closest('[data-element-var]')?.getAttribute('data-element-var') ??
      el.getAttribute('id') ??
      el.closest('[id]')?.getAttribute('id') ??
      undefined
    if (varName) {
      pendingScrollToSectionRef.current = varName
      await trackDashboardSave(reorder.reorder(varName, 'down'))
    }
  }

  const handleStyleApply = async (payload: StyleApplyPayload) => {
    // Use the original style captured when the toolbar opened (before any
    // live-preview modification). Capturing at apply-time is too late — the
    // toolbar has already applied the live preview by then.
    const activeElement = toolbarState.activeElement
    const originalStyleAttribute = originalStyleAttributeRef.current
    const editPreviewIdentity = activePreviewIdentity

    setIsApplyingStyle(true)
    const tag = toolbarState.activeElement?.tagName.toLowerCase() || 'DIV'
    const text = toolbarState.activeElement?.textContent?.slice(0, 20) || ''
    const label = `${tag.toUpperCase()}: ${text}…`
    // Save scroll position before the edit (see handleTextChange for rationale)
    const previewScrollEl = getPreviewScrollEl()
    if (previewScrollEl) {
      savedPreviewScrollRef.current = previewScrollEl.scrollTop
    }
    // Same source of truth as the AI's `styleApply` tool: build the command
    // through the shared semantic builder, then persist via the shared executor.
    const result = await trackDashboardSave(
      editController.applyCommand(
        buildStyleApplyCommand(
          {
            sourceAnchor: payload.sourceAnchor,
            style: payload.style,
            targetLabel: label,
            occurrenceIndex: payload.occurrenceIndex,
          },
          {
            sessionId: resolvedSessionId || sessionId,
            instruction: 'inline style',
          },
        ),
      ),
    )
    setIsApplyingStyle(false)

    if (result === true) {
      // Close toolbar and reload for style edits
      closeInlineEditingSurface('cancel')
    } else {
      // Revert the style changes on error (includes FORBIDDEN — forking
      // is disabled, so the server error is surfaced as a toast).
      if (
        activeElement?.isConnected &&
        activePreviewIdentityRef.current === editPreviewIdentity
      ) {
        if (originalStyleAttribute === null) {
          activeElement.removeAttribute('style')
        } else {
          activeElement.setAttribute('style', originalStyleAttribute)
        }
      }
      const styleErrorMsg =
        typeof result === 'object' && result
          ? result.error
          : 'Failed to save style'
      console.error('[Inline Edit] Failed to save style:', styleErrorMsg)
      toast.error(styleErrorMsg)
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleImageTargetEvent = (event: Event) => handleImageTarget(event)
    window.addEventListener('image-target', handleImageTargetEvent)

    return () => {
      window.removeEventListener('image-target', handleImageTargetEvent)
    }
  }, [])

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070913]"
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.026)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.026)_1px,transparent_1px)] bg-[size:64px_64px] opacity-70"></div>
        {openedFromLoader && !holdsLoaderForFrame ? (
          // The loader this dashboard replaced, fading out behind it.
          <div
            className={cn(
              'generate-loader-afterglow absolute inset-0',
              GENERATE_LOADER_BACKDROP,
            )}
          ></div>
        ) : null}
      </div>

      <DeployTutorial {...deployTutorial} />

      {holdsLoaderForFrame ? (
        <GenerateLoader
          sessionId={sessionId}
          continueFrom={loaderStartedAt ?? restingLoaderFrom}
        />
      ) : null}

      <div
        className={cn(
          'dashboard-shell relative z-[1] min-h-screen w-full overflow-hidden p-4 opacity-0 transition-opacity duration-[350ms] motion-reduce:duration-0 ease-[cubic-bezier(0.22,0.72,0.2,1)]',
          isShellVisible && 'opacity-100',
        )}
        id="dashboard-wrap"
      >
        <div
          className={cn(
            'mx-auto flex min-h-[calc(100vh-32px)] w-full max-w-[1680px] items-center justify-center',
            (isPreviewRenderable || isMissingSession || hasGenerationFailure) &&
              'items-stretch',
          )}
          id="right-panel"
        >
          <div
            id="dashboard-cockpit"
            className={cn(
              'flex h-[calc(100vh-32px)] w-full flex-col overflow-hidden rounded-3xl rounded-bl-none border border-white/10 bg-[#0b0d14] shadow-[0_18px_54px_rgba(0,0,0,0.36)]',
              (isPreviewRenderable ||
                isMissingSession ||
                hasGenerationFailure) &&
                'bg-[#080a10]/92',
              isShellVisible &&
                (isDirectEntrySettled
                  ? 'cockpit-direct-entry-settled'
                  : openedFromLoader
                    ? 'cockpit-from-loader'
                    : 'cockpit-direct-entry'),
              // Held at its start until the loader above gives way.
              holdsLoaderForFrame && 'is-held',
              isDashboardExiting && 'cockpit-exit',
            )}
            onAnimationEnd={(event) => {
              if (event.animationName === cockpitEntryAnimation) {
                setIsDirectEntrySettled(true)
              }
            }}
          >
            <div className="dashboard-topbar shipfast-shell-topbar flex h-14 shrink-0 items-center gap-0 px-0 border-b border-white/10">
              <button
                type="button"
                className="group flex h-full shrink-0 cursor-pointer items-center text-white/70 transition-colors hover:text-white"
                onClick={handleBackClick}
                data-tip="Back"
                aria-label="Back"
              >
                <svg
                  className="size-5 ml-2 mr-4 transition-transform duration-150 group-hover:scale-125"
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  aria-hidden="true"
                >
                  <path
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m15 18-6-6 6-6"
                  />
                </svg>
                <span className="flex h-full items-center pr-2">
                  <SlantedSeparator />
                </span>
              </button>
              <URLBar
                url={currentUrl}
                isReady={isPreviewReady}
                className="px-3"
              />
              {!hasPro &&
                isPreviewReady &&
                sessionOwnership?.allowed === true && (
                  <div className="mr-3 flex h-full shrink-0 items-center">
                    {/* The per-day allowance only on the viewer's own
                      generation — never on borrowed/other-user sessions. */}
                    <DailyAllowanceLabel />
                  </div>
                )}
              {shipAccessible ? (
                <div
                  className="dashboard-preview-tools flex h-full shrink-0 items-center gap-0 mr-3"
                  id="preview-frame-tools"
                  aria-label="Preview controls"
                >
                  <DeployPopover
                    disabled={!isPreviewReady}
                    isDeploying={isPreparingDeployment}
                    isPrivate={generationView?.session.isPrivate === true}
                    sessionId={resolvedSessionId}
                    anonymousOwnerSecret={activeAnonymousOwnerSecret}
                    hasUnsavedChanges={
                      hasUnpublishedChanges ||
                      dashboardSaves.hasPending() ||
                      deployedPreviewIsStale
                    }
                    onBeforeDeploy={flushPendingPreviewChanges}
                    onDeploymentSuccess={() => setHasUnpublishedChanges(false)}
                    requiresPayment={shipRequiresPayment}
                    onPaywallOpen={handleShipBlockedClick}
                  />
                  <div
                    className="hidden items-center gap-1 px-2 sm:flex"
                    role="group"
                    aria-label="Viewport size"
                  >
                    {(['desktop', 'tablet', 'mobile'] as const).map(
                      (device) => {
                        const isActive = currentDevice === device
                        return (
                          <button
                            key={device}
                            type="button"
                            className={cn(
                              'grid size-8 place-items-center text-white/52 transition-colors hover:text-white',
                              isActive && 'text-cyan-200',
                            )}
                            data-preview-device={device}
                            aria-label={
                              device === 'desktop'
                                ? 'Desktop viewport'
                                : device === 'tablet'
                                  ? 'Tablet viewport'
                                  : 'Mobile viewport'
                            }
                            aria-pressed={isActive}
                            onClick={() => setCurrentDevice(device)}
                          >
                            {device === 'desktop' ? (
                              <svg
                                className="size-4"
                                viewBox="0 0 24 24"
                                width="16"
                                height="16"
                                aria-hidden="true"
                              >
                                <rect
                                  x="3"
                                  y="4"
                                  width="18"
                                  height="12"
                                  rx="2"
                                  fill={isActive ? 'currentColor' : 'none'}
                                  stroke="currentColor"
                                  strokeWidth="2"
                                />
                                <path
                                  d="M8 20h8M12 16v4"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                />
                              </svg>
                            ) : device === 'tablet' ? (
                              <svg
                                className="size-4"
                                viewBox="0 0 24 24"
                                width="16"
                                height="16"
                                aria-hidden="true"
                              >
                                <rect
                                  x="6"
                                  y="3"
                                  width="12"
                                  height="18"
                                  rx="2"
                                  fill={isActive ? 'currentColor' : 'none'}
                                  stroke="currentColor"
                                  strokeWidth="2"
                                />
                                <path
                                  d="M11 18h2"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                />
                              </svg>
                            ) : (
                              <svg
                                className="size-4"
                                viewBox="0 0 24 24"
                                width="16"
                                height="16"
                                aria-hidden="true"
                              >
                                <rect
                                  x="8"
                                  y="2.5"
                                  width="8"
                                  height="19"
                                  rx="2"
                                  fill={isActive ? 'currentColor' : 'none'}
                                  stroke="currentColor"
                                  strokeWidth="2"
                                />
                                <path
                                  d="M11 18h2"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                />
                              </svg>
                            )}
                          </button>
                        )
                      },
                    )}
                  </div>
                </div>
              ) : null}
            </div>
            <div
              id="preview-workspace"
              className={cn(
                'relative grid min-h-0 flex-1',
                isMissingSession ||
                  hasGenerationFailure ||
                  hasUnrenderableCompletedPreview
                  ? 'grid-cols-1'
                  : 'grid-cols-[minmax(0,1fr)_auto]',
              )}
            >
              {previewSaveError && (
                <div className="absolute right-6 top-6 z-20 max-w-sm rounded-xl border border-rose-500/30 bg-rose-500/12 p-3 text-sm text-rose-100 shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
                  {previewSaveError}
                </div>
              )}
              {regenerateError && (
                <div className="absolute right-6 top-6 z-20 max-w-sm rounded-xl border border-rose-500/30 bg-rose-500/12 p-3 text-sm text-rose-100 shadow-[0_18px_60px_rgba(0,0,0,0.35)]">
                  {regenerateError}
                </div>
              )}
              <div className="relative min-h-0 overflow-hidden bg-[#05070c]">
                {subpageLoading && (
                  <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#05070c]/80 backdrop-blur-sm">
                    <div className="flex flex-col items-center gap-3">
                      <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
                      <div className="font-mono text-xs uppercase tracking-wider text-white/50">
                        Generating {subpagePath}…
                      </div>
                    </div>
                  </div>
                )}
                <div
                  className="h-full min-h-0 flex items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_0%,rgba(38,231,255,0.04),transparent_34%),linear-gradient(180deg,#0b0d14_0%,#05070c_100%)]"
                  id="preview-stage"
                  data-generation-state={
                    isMissingSession
                      ? 'missing'
                      : hasGenerationFailure
                        ? 'failed'
                        : hasUnrenderableCompletedPreview
                          ? 'unavailable'
                          : isPreviewReady
                            ? 'ready'
                            : 'pending'
                  }
                >
                  {isMissingSession ? (
                    <MissingProjectState />
                  ) : hasGenerationFailure ? (
                    <GenerationFailureState
                      errorMessage={
                        generationView?.session.errorMessage ??
                        generationView?.session.errorCode ??
                        'Generation failed unexpectedly.'
                      }
                      sessionId={resolvedSessionId ?? sessionId}
                      errorCode={generationView?.session.errorCode}
                    />
                  ) : subpagePath !== null && subpageQuery === null ? (
                    <MissingSubpageState
                      pagePath={subpagePath}
                      onReturnHome={returnToPreviewHome}
                    />
                  ) : hasUnrenderableCompletedPreview ? (
                    <PreviewUnavailableState
                      sessionId={resolvedSessionId ?? sessionId}
                      onRegenerate={() => void handleRegenerate()}
                      isRegenerating={isRegenerating}
                    />
                  ) : (
                    <div
                      id="preview-device-frame"
                      data-preview-device={currentDevice}
                      style={previewDeviceStyle}
                    >
                      <div
                        className="relative h-full min-h-[480px] overflow-hidden shadow-[0_18px_70px_rgba(0,0,0,0.38)] transition-all duration-300"
                        id="preview-device-shell"
                        aria-busy={previewEditTransition?.status === 'pending'}
                        data-preview-device={currentDevice}
                        data-preview-container="true"
                        style={{
                          width: '100%',
                          minWidth: 0,
                          maxWidth: '100%',
                          height: '100%',
                        }}
                      >
                        {previewEditTransition?.status === 'pending' ? (
                          <PreviewEditShimmer />
                        ) : null}
                        {(isPreviewRenderable &&
                          (homeModule?.source || clonePageNav.currentUrl) &&
                          generationView) ||
                        showsServerDocument ? (
                          <div
                            className={cn(
                              // The site shows the moment its frame has
                              // painted (no fade: a painted site is never
                              // held back); an unpainted frame is never
                              // shown. A server-rendered document's frame is
                              // visible from the HTML on: it paints the
                              // finished site before any script runs.
                              'h-full min-h-0',
                              isPreviewLoaded ||
                                (serverRendered && serverDocumentUrl !== null)
                                ? 'opacity-100'
                                : 'opacity-0',
                            )}
                          >
                            <PreviewSurface
                              effectivePreviewSource={displayedPreviewSource}
                              previewIdentityKey={renderedPreviewIdentityKey}
                              homeModule={homeModule}
                              clonePageNav={clonePageNav}
                              commerceConfig={
                                previewEditTransition
                                  ? previewEditTransition.snapshot
                                      .commerceConfig
                                  : commerceConfig
                              }
                              siteSpecJson={
                                previewEditTransition
                                  ? previewEditTransition.snapshot.siteSpecJson
                                  : generationView?.siteSpec?.specJson
                              }
                              prompt={
                                previewEditTransition?.snapshot.prompt ??
                                generationView?.session.prompt ??
                                ''
                              }
                              selectedBrandLogo={
                                previewEditTransition
                                  ? previewEditTransition.snapshot
                                      .selectedBrandLogo
                                  : activeBrand
                              }
                              imageOverrides={
                                previewEditTransition?.snapshot
                                  .imageOverrides ?? imageOverrides
                              }
                              styleOverrides={
                                previewEditTransition?.snapshot
                                  .styleOverrides ?? styleOverrides
                              }
                              textOverrides={
                                previewEditTransition?.snapshot.textOverrides ??
                                textOverrides
                              }
                              isDark={
                                previewEditTransition?.snapshot.isDark ?? isDark
                              }
                              themeStyles={
                                previewEditTransition
                                  ? previewEditTransition.snapshot.themeStyles
                                  : themeStyles
                              }
                              deviceMode={
                                previewEditTransition?.snapshot.deviceMode ??
                                currentDevice
                              }
                              editMode={
                                previewEditTransition?.snapshot.editMode ??
                                editMode
                              }
                              sessionId={sessionId}
                              preferredLanguage={activePreviewLocale}
                              activeSessionId={activeSessionId}
                              resolvedSessionId={resolvedSessionId}
                              onPreviewSelect={handlePreviewSelect}
                              onTextChange={handleTextChange}
                              onImageChange={handleImageChange}
                              onElementActivate={handleElementActivate}
                              onCommitText={handleCommitTextReady}
                              onSectionSelect={handleSectionSelect}
                              onPreviewReady={() => {
                                // The frame reported paint. Mark the
                                // displayed key loaded unconditionally — a
                                // stale key must never dead-end readiness,
                                // because the reveal only compares this flag
                                // against the key rendered right now.
                                setPreviewReadyKey(renderedPreviewIdentityKey)
                              }}
                              onEditContextChange={capturePreviewContext}
                              onPreviewScroll={handlePreviewScroll}
                              preferredRoute={
                                previewEditTransition?.snapshot.activeRoute ??
                                previewEditContext?.activeRoute
                              }
                              mediaRevision={homeModule?.updatedAt}
                              isPreviewRenderable={isPreviewRenderable}
                              serverDocumentUrl={serverDocumentUrl}
                              onCrashedSourceSet={setCrashedSource}
                              stagedCandidate={stagedPreviewCandidate}
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                  {railAccessible &&
                  isPreviewRenderable &&
                  isComposerOpen &&
                  !editMode ? (
                    // Tap-outside close. Taps on the site land inside the
                    // preview iframe and never reach a document listener, so
                    // a real element must sit over the preview. Skipped in
                    // element-selection mode, where the visitor picks the
                    // element to edit on the site while the composer is open.
                    <div
                      aria-hidden="true"
                      data-testid="composer-backdrop"
                      onClick={() => setIsComposerOpen(false)}
                      className="absolute inset-0 z-30 bg-black/20 sm:bg-transparent"
                    />
                  ) : null}
                  {railAccessible && isPreviewRenderable ? (
                    <div
                      className={cn(
                        // Phones: full-width row with a small gutter. The old
                        // fixed width plus side padding left ~310px for ~460px
                        // of pills, clipping Edit with AI and Ship at both edges.
                        'pointer-events-none absolute inset-x-0 z-40 flex justify-center px-6 max-sm:px-2 sm:px-12',
                        currentDevice === 'mobile'
                          ? 'bottom-16 max-sm:mx-auto max-sm:w-[calc(100vw-32px)] max-sm:px-0 xl:bottom-5 xl:left-5 xl:right-auto xl:w-[200px] xl:justify-start xl:px-0'
                          : // Phones: lifted above the preview's "Built with Ship
                            // Fast" badge band (badge: bottom 16px, ~32px tall)
                            // so the badge never covers Select or Ship.
                            'bottom-5 max-sm:bottom-16 sm:bottom-7',
                      )}
                    >
                      {isComposerOpen ? (
                        <section
                          aria-label="AI site editor"
                          ref={composerSectionRef}
                          className={cn(
                            'sf-composer-enter pointer-events-auto flex w-[min(560px,calc(100vw-96px))] min-h-[190px] flex-col rounded-[1.5rem] border border-cyan-200/20 bg-[#07111e]/92 p-3 shadow-[0_28px_100px_rgba(0,0,0,0.54)] backdrop-blur-xl max-sm:w-[calc(100vw-32px)]',
                            // The refinement grid needs ~2x the height of the
                            // prompt-only composer; let the panel grow to fit it
                            // instead of clipping the second row of cards.
                            // On phones it stays under ~45% of the screen so
                            // the site remains the larger part of the view.
                            showRefinementSuggestions
                              ? 'h-auto max-h-[min(640px,calc(100vh-120px))] overflow-y-auto max-sm:h-auto max-sm:max-h-[min(45dvh,420px)]'
                              : 'h-[min(240px,calc(100vh-220px))] max-sm:h-[min(38vh,240px)]',
                          )}
                        >
                          <div className="mb-2 flex shrink-0 items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-cyan-100/82">
                              <MessageSquare
                                className="size-3.5 text-cyan-200"
                                strokeWidth={2.2}
                              />
                              Edit with AI
                            </div>
                            <div className="flex items-center gap-1">
                              {isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!canEditSession) {
                                      handleEditingEntitlementBlocked(
                                        'Regenerate session',
                                      )
                                      return
                                    }
                                    setIsRegenerateConfirmOpen(true)
                                  }}
                                  disabled={isRegenerating}
                                  className="grid size-8 place-items-center rounded-lg text-white/48 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                                  aria-label="Regenerate site"
                                >
                                  <RefreshCw
                                    className={cn(
                                      'size-4',
                                      isRegenerating && 'animate-spin',
                                    )}
                                    strokeWidth={2}
                                  />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setIsComposerOpen(false)}
                                className="grid size-8 place-items-center rounded-lg text-white/48 transition-colors hover:bg-white/[0.08] hover:text-white"
                                aria-label="Close AI editor"
                              >
                                <X className="size-4" strokeWidth={2} />
                              </button>
                            </div>
                          </div>
                          {showRefinementSuggestions ? (
                            <RefinementSuggestions
                              allowance={refinementAllowance ?? undefined}
                              onSelect={(suggestion) => {
                                if (!canRunAiRefinement) {
                                  handleEditingEntitlementBlocked('AI edit')
                                  return
                                }
                                // Element-edit mode is Pro editing; an anonymous refinement runs
                                // without it.
                                if (!editMode && canEditSession)
                                  setEditMode(true)
                                void handleAiEditSubmit({ text: suggestion })
                              }}
                            />
                          ) : null}
                          <ConversationPromptBox
                            onEditSubmit={(message) => {
                              if (!canRunAiRefinement) {
                                handleEditingEntitlementBlocked('AI edit')
                                return
                              }
                              // Element-edit mode is Pro editing; an anonymous refinement runs
                              // without it.
                              if (!editMode && canEditSession) setEditMode(true)
                              void handleAiEditSubmit(message)
                            }}
                            isProcessing={
                              isPreparingDeployment || isSectionEditing
                            }
                            isEditing={editMode}
                            elementContextLabel={
                              inspectorSelection
                                ? getSelectedElementContextLabel(
                                    inspectorSelection,
                                  )
                                : undefined
                            }
                            errorMessage={
                              inspectorSelection ? undefined : sectionEditError
                            }
                            disabled={!canRunAiRefinement}
                            onPromptFocus={handlePromptFocus}
                            onPromptBlur={handlePromptBlur}
                            verticalAlignment="top"
                            autoFocus={isComposerOpen}
                            draft={composerDraft}
                            onDraftChange={setComposerDraft}
                          />
                        </section>
                      ) : (
                        <div
                          className={cn(
                            // Wraps instead of clipping if a phone is too
                            // narrow even for the compact pills.
                            'pointer-events-auto inline-flex max-w-full flex-wrap items-center justify-center gap-2 max-sm:gap-1.5',
                            currentDevice === 'mobile' &&
                              'xl:flex-col xl:items-stretch',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setIsComposerOpen(true)}
                            className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-cyan-200/25 bg-[#081423]/88 px-4 text-sm font-semibold text-cyan-50 max-sm:gap-1.5 max-sm:px-3 shadow-[0_14px_40px_rgba(0,0,0,0.4)] backdrop-blur-xl transition-[background,transform] hover:-translate-y-0.5 hover:bg-cyan-200/12"
                          >
                            <MessageSquare
                              className="size-4 text-cyan-200"
                              strokeWidth={2}
                            />
                            Edit with AI
                            {/* Crown is always mounted and only fades, so the
                                async Pro-status resolution never shifts the
                                pill's layout. */}
                            <Crown
                              className={cn(
                                'size-3.5 shrink-0 text-[#f5d0a8] transition-opacity',
                                showsAiEditProCrown
                                  ? 'opacity-100'
                                  : 'opacity-0',
                              )}
                              strokeWidth={2.2}
                              aria-hidden={!showsAiEditProCrown}
                              aria-label={
                                showsAiEditProCrown
                                  ? 'Pro only - upgrade to unlock'
                                  : undefined
                              }
                            />
                            {/* No keyboard shortcut on a phone. */}
                            <kbd className="shrink-0 whitespace-nowrap rounded-md border border-white/12 bg-white/[0.05] px-2 py-1 font-mono text-[10px] leading-none text-white/48 max-sm:hidden">
                              ⌘ K
                            </kbd>
                          </button>
                          <button
                            type="button"
                            disabled={
                              !railAccessible || accountTier === 'checking'
                            }
                            onClick={(event) => {
                              if (accountTier === 'free') {
                                interceptProFeatureClick(event)
                                return
                              }
                              handleToggleElementEdit()
                            }}
                            data-rail-action="select-element"
                            aria-pressed={editMode}
                            aria-label={
                              editMode
                                ? 'Exit element selection mode'
                                : 'Select an element to edit'
                            }
                            className={cn(
                              'inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 text-sm font-semibold max-sm:gap-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.4)] backdrop-blur-xl transition-[background,transform] hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45',
                              editMode
                                ? 'border-cyan-200/45 bg-cyan-200/[0.18] text-cyan-50 hover:bg-cyan-200/[0.22]'
                                : 'border-white/12 bg-[#081423]/88 text-white/76 hover:border-white/25 hover:bg-[#0d1b2e]/95 hover:text-white',
                            )}
                          >
                            <SquareMousePointer
                              className="size-4"
                              strokeWidth={2}
                            />
                            <span>
                              Select
                              <span className="max-sm:hidden"> element</span>
                            </span>
                            {accountTier === 'free' ? (
                              <Crown
                                className="size-3.5 text-[#f5d0a8]"
                                strokeWidth={2.2}
                                aria-label="Pro only - upgrade to unlock"
                              />
                            ) : (
                              <kbd
                                className={cn(
                                  'shrink-0 whitespace-nowrap rounded-md border border-white/12 bg-white/[0.05] px-2 py-1 font-mono text-[10px] leading-none text-white/48',
                                  !editMode && 'max-sm:hidden',
                                )}
                              >
                                {editMode ? 'ON' : '⌥'}
                              </kbd>
                            )}
                          </button>
                          {isPreviewReady && startedFromGenerationFlow ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (!requireSignInForEdit()) return
                                document
                                  .getElementById('deploy-rocket-btn')
                                  ?.click()
                              }}
                              className="sf-ship-cta inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 px-5 text-sm font-bold max-sm:gap-1.5 max-sm:px-4 text-[#03201a] shadow-[0_10px_30px_rgba(52,211,153,0.35)] transition-all hover:-translate-y-0.5 hover:shadow-[0_14px_40px_rgba(52,211,153,0.5)]"
                            >
                              <Rocket className="size-4" strokeWidth={2.4} />
                              Ship
                              <span className="max-sm:hidden"> site</span>
                            </button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
              <aside
                ref={railRef}
                className={cn(
                  'relative z-[200] flex min-h-0 flex-col overflow-hidden border-l border-white/10 bg-[#0c1018]/92',
                  !railAccessible && 'hidden',
                  // Width by mode — animated
                  'transition-[width] duration-200 ease-out',
                  railMode === 'collapsed' &&
                    'sf-mobile-rail-collapsed w-[52px] shrink-0',
                  railMode === 'expanded' &&
                    'sf-mobile-rail-expanded w-[300px] shrink-0',
                )}
                id="preview-site-rail"
                aria-label="Site tools"
              >
                <TooltipProvider delayDuration={300}>
                  {/* Collapsed state — minimal width, mirrors expanded layout */}
                  {railMode === 'collapsed' && (
                    <>
                      <div className="sf-mobile-rail-controls flex flex-col items-center justify-center gap-1 py-2">
                        <SiderailFooter
                          sessionId={sessionId}
                          isPreviewReady={isPreviewReady}
                          placement="header"
                          showPlanBadge={false}
                        />
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              onClick={() => setRailMode('expanded')}
                              className="grid size-8 place-items-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white"
                              aria-label="Open site tools"
                            >
                              <PanelRightOpen
                                className="size-4"
                                strokeWidth={1.8}
                              />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="left">
                            Open site tools · ⌘B
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      <Separator className="sf-mobile-rail-separator bg-white/10" />
                      {/* Prompt hint — fills remaining height */}
                      <button
                        type="button"
                        onClick={() => setRailMode('expanded')}
                        className="sf-mobile-rail-expand flex min-h-0 flex-1 w-full items-center justify-center text-white/40 transition-colors hover:bg-white/[0.04] hover:text-white/70"
                        aria-label="Expand prompt"
                      />
                      {/* Separator */}
                      <Separator className="sf-mobile-rail-separator bg-white/10" />
                      {/* Edit icon */}
                      <div className="flex justify-center py-1">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              onClick={() => setRailMode('expanded')}
                              className="grid size-8 shrink-0 place-items-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white"
                              aria-label="Expand edit tools"
                            >
                              <SlidersHorizontal
                                className="size-4"
                                strokeWidth={1.8}
                              />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="left">
                            Inline edit
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      {/* Separator */}
                      <Separator className="sf-mobile-rail-separator bg-white/10" />
                      {/* Upgrade CTA for free users — keeps the conversion
                          surface visible even when the rail is collapsed. */}
                      {accountTier === 'free' && isPreviewReady ? (
                        <div className="flex justify-center py-1">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => {
                                  setPaywallFeatureLabel('Professional launch')
                                  setIsPaywallOpen(true)
                                }}
                                className="grid size-8 shrink-0 place-items-center rounded-lg bg-cyan-300/10 text-cyan-200 transition-colors hover:bg-cyan-300/20 hover:text-cyan-100"
                                aria-label="Unlock Pro"
                              >
                                <Crown className="size-4" strokeWidth={2.2} />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent side="left">
                              Unlock Pro · ₹999/month
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      ) : null}
                    </>
                  )}
                  {/* Expanded state — full content */}
                  {railMode !== 'collapsed' && (
                    <>
                      {/* Header — account and workspace controls stay at the top. */}
                      <div className="flex shrink-0 items-center justify-end px-3 pt-3">
                        <div className="flex items-center gap-1">
                          <SiderailFooter
                            sessionId={sessionId}
                            isPreviewReady={isPreviewReady}
                            placement="header"
                          />
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span>
                                <DashboardShortcutsDialog />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="left">
                              Keyboard shortcuts
                            </TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => setRailMode('collapsed')}
                                className="grid size-8 place-items-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white"
                                aria-label="Collapse site tools"
                              >
                                <PanelRightClose
                                  className="size-4"
                                  strokeWidth={1.8}
                                />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent side="left">
                              Collapse site tools · ⌘B
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                      {/* Rail body — a single column stacked from the top.
                          `flex-1` lives on this scroller, never on an
                          individual card, so nothing floats in a vertical void;
                          scrolling keeps the upgrade call to action reachable on
                          short viewports instead of being clipped by the rail's
                          `overflow-hidden`. */}
                      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-3">
                        {/* Edit — the two ways to change the site. */}
                        <section className="grid gap-2">
                          <p className={railSectionLabelClass}>Edit</p>
                          <button
                            type="button"
                            onClick={() => setIsComposerOpen(true)}
                            className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-cyan-200/16 bg-cyan-200/[0.06] px-4 text-left transition-colors hover:bg-cyan-200/[0.1]"
                          >
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-cyan-200/10 text-cyan-200">
                              <MessageSquare
                                className="size-4"
                                strokeWidth={2}
                              />
                            </span>
                            <span>
                              <span className="block text-sm font-semibold text-white/90">
                                Edit with AI
                              </span>
                              <span className="mt-0.5 block text-xs text-white/48">
                                Open the focused workspace composer
                              </span>
                            </span>
                            <span className="ml-auto flex items-center gap-2.5">
                              <Crown
                                className={cn(
                                  'size-3.5 shrink-0 text-[#f5d0a8] transition-opacity',
                                  showsAiEditProCrown
                                    ? 'opacity-100'
                                    : 'opacity-0',
                                )}
                                strokeWidth={2.2}
                                aria-hidden={!showsAiEditProCrown}
                                aria-label={
                                  showsAiEditProCrown
                                    ? 'Pro only - upgrade to unlock'
                                    : undefined
                                }
                              />
                              <kbd className="shrink-0 whitespace-nowrap rounded-md border border-white/12 bg-white/[0.05] px-2 py-1 font-mono text-[10px] leading-none text-white/48">
                                ⌘ K
                              </kbd>
                            </span>
                          </button>
                          {/* "Design" keeps its own trigger styling; the wrapper
                              only gives it the same card surface as the rows
                              above and below it. */}
                          <div className="rounded-xl border border-white/8 bg-white/[0.04] transition-colors hover:border-white/15 hover:bg-white/[0.075]">
                            <EditPopover
                              effectiveTheme={effectiveTheme ?? ''}
                              isDark={isDark}
                              activeThemeLabel={activeThemeLabel}
                              activeThemeButtonStyle={activeThemeButtonStyle}
                              onThemeSelect={handleThemeSelect}
                              onThemeModeToggle={handleThemeModeToggle}
                              resolvedSessionId={resolvedSessionId}
                              sessionId={sessionId}
                              generationView={generationView ?? null}
                              activePreviewLocale={activePreviewLocale}
                              activeBrandIcon={activeBrandIcon}
                              onBrandSelect={handleBrandSelect}
                              onLanguageSelect={handleLanguageSelect}
                              interceptProFeatureClick={
                                interceptProFeatureClick
                              }
                              showUpgradeCues={accountTier === 'free'}
                              disabled={!railAccessible}
                            />
                          </div>
                        </section>
                        {generationView && !isMissingSession ? (
                          <section className="grid gap-2">
                            <p className={railSectionLabelClass}>Publish</p>
                            <button
                              type="button"
                              onClick={() =>
                                document
                                  .getElementById('deploy-rocket-btn')
                                  ?.click()
                              }
                              className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-cyan-200/15 bg-cyan-200/[0.06] px-3 text-left transition-colors hover:bg-cyan-200/[0.1]"
                            >
                              <Rocket
                                className="size-4 shrink-0 text-cyan-200"
                                strokeWidth={2}
                              />
                              <span>
                                <span className="block text-sm font-medium text-white/90">
                                  Deploy your site
                                </span>
                                <span className="block text-xs text-white/45">
                                  Publish a shareable link
                                </span>
                              </span>
                            </button>
                            <VisibilityToggle
                              isPrivate={
                                generationView.session.isPrivate === true
                              }
                              isPro={hasPro}
                              isAdmin={isAdmin}
                              disabled={isVisibilityToggling}
                              onToggle={async (nextPrivate) => {
                                if (!resolvedSessionId) return
                                if (nextPrivate && !hasPro && !isAdmin) {
                                  setPaywallFeatureLabel('Private generation')
                                  setIsPaywallOpen(true)
                                  return
                                }
                                setIsVisibilityToggling(true)
                                try {
                                  await setSessionVisibilityMutation({
                                    sessionId: resolvedSessionId,
                                    isPrivate: nextPrivate,
                                    anonymousOwnerSecret:
                                      activeAnonymousOwnerSecret,
                                  })
                                  toast.success(
                                    nextPrivate
                                      ? 'Generation is now private'
                                      : 'Generation is now public',
                                  )
                                } catch (error) {
                                  toast.error(
                                    error instanceof Error
                                      ? error.message
                                      : 'Could not change visibility',
                                  )
                                } finally {
                                  setIsVisibilityToggling(false)
                                }
                              }}
                            />
                            {canDeleteSession ? (
                              <button
                                type="button"
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-rose-300/15 bg-rose-300/[0.06] px-3 text-left transition-colors hover:bg-rose-300/[0.12]"
                                onClick={() => setIsDeleteConfirmOpen(true)}
                              >
                                <Trash2
                                  className="size-4 shrink-0 text-rose-200"
                                  strokeWidth={2}
                                />
                                <span>
                                  <span className="block text-sm font-medium text-white/90">
                                    Delete generation
                                  </span>
                                  <span className="block text-xs text-white/45">
                                    Remove this site from local data
                                  </span>
                                </span>
                              </button>
                            ) : null}
                          </section>
                        ) : null}
                        {/* Pro capabilities — the crowned tiles and the upgrade
                            call to action are the conversion surface, so they
                            close the rail rather than sitting below a fold. */}
                        {isPreviewReady ? (
                          <GrowYourSitePanel
                            tier={accountTier}
                            onOpenFeature={({ id, label, outcome }) => {
                              if (accountTier === 'checking') return
                              if (accountTier !== 'free') {
                                if (id === 'brand-localization') {
                                  document
                                    .querySelector<HTMLButtonElement>(
                                      '[data-rail-action="edit-popover"]',
                                    )
                                    ?.click()
                                } else setGrowthFeature(id)
                                return
                              }
                              setPaywallFeatureLabel(`${label} — ${outcome}`)
                              setIsPaywallOpen(true)
                            }}
                            onUpgrade={() => {
                              setPaywallFeatureLabel('Professional launch')
                              setIsPaywallOpen(true)
                            }}
                          />
                        ) : null}
                        {hasPro && isPreviewReady && (
                          <OutcomeReceipt
                            projectName={deriveConversionProjectName(
                              generationView?.session.prompt,
                            )}
                            outcomes={
                              deploymentStatus?.status === 'ready'
                                ? [
                                    {
                                      label: 'Site published',
                                      value: deploymentStatus.url
                                        ? 'Live'
                                        : '1',
                                    },
                                  ]
                                : []
                            }
                          />
                        )}
                      </div>
                    </>
                  )}
                </TooltipProvider>
              </aside>
            </div>
          </div>
        </div>
      </div>
      <RegenerateConfirmationDialog
        open={isRegenerateConfirmOpen}
        isRegenerating={isRegenerating}
        onOpenChange={setIsRegenerateConfirmOpen}
        onConfirm={() => {
          setIsRegenerateConfirmOpen(false)
          void handleRegenerate()
        }}
      />
      <DeleteSessionConfirmationDialog
        open={isDeleteConfirmOpen}
        isDeleting={isDeletingSession}
        onOpenChange={setIsDeleteConfirmOpen}
        onConfirm={() => {
          setIsDeleteConfirmOpen(false)
          const targetSessionId = resolvedSessionId
          if (!targetSessionId) return
          setIsDeletingSession(true)
          void deleteSessionMutation({ sessionId: targetSessionId })
            .then((result) => {
              if (result.deleted <= 0) {
                toast.error('Could not delete generation')
                return
              }
              toast.success('Generation deleted')
              startViewTransition(() => {
                void navigate({ to: '/', resetScroll: true })
              })
            })
            .catch((error: unknown) => {
              toast.error(
                error instanceof Error && error.message.trim()
                  ? error.message
                  : 'Could not delete generation',
              )
            })
            .finally(() => {
              setIsDeletingSession(false)
            })
        }}
      />
      <PaywallDialog
        open={isPaywallOpen}
        onOpenChange={setIsPaywallOpen}
        sessionId={sessionId}
        featureLabel={paywallFeatureLabel}
        projectName={deriveConversionProjectName(
          generationView?.session.prompt,
        )}
      />
      <SiteGrowthDialog
        feature={growthFeature}
        onOpenChange={(open) => {
          if (!open) setGrowthFeature(null)
        }}
        sessionId={resolvedSessionId ?? sessionId}
        visualProductCount={visualProductCount}
        visualProducts={visualProducts}
        requiresPayment={shipRequiresPayment}
        onPaywallOpen={handleShipBlockedClick}
      />
      {toolbarState.isOpen ? (
        <Suspense fallback={null}>
          <InlineEditToolbar
            isOpen={toolbarState.isOpen}
            onClose={() => closeInlineEditingSurface('cancel')}
            anchorRect={toolbarState.anchorRect}
            activeElement={toolbarState.activeElement}
            onStyleApply={handleStyleApply}
            onCommitText={() => finishPendingTextEdit('commit')}
            onPendingSave={trackDashboardSave}
            isApplying={isApplyingStyle}
            isForking={isForkingSession}
            canUndo={undoRedo.canUndo}
            canRedo={undoRedo.canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onLinkEdit={handleLinkEdit}
            onMoveUp={inspectorSelection ? handleSectionMoveUp : handleMoveUp}
            onMoveDown={
              inspectorSelection ? handleSectionMoveDown : handleMoveDown
            }
            canMoveUp={true}
            canMoveDown={true}
            onImageSelect={handleImageSelect}
            onSelectParent={handleSelectParent}
            sessionId={sessionId}
            anonymousOwnerSecret={activeAnonymousOwnerSecret}
            onSectionEdit={handleSectionEditSubmit}
            isSectionSubmitting={isSectionEditing}
            sectionError={sectionEditError}
            onElementInsert={handleElementInsert}
          />
        </Suspense>
      ) : null}

      <FirstGenToast
        visible={
          startedFromGenerationFlow &&
          isPreviewRevealComplete &&
          isDashboardActive
        }
        deployReady={deploymentStatus?.status === 'ready'}
        // Server-backed: a fresh generation is preview version 1; every saved
        // refinement or edit publishes a newer version.
        siteEdited={
          currentPreviewVersion !== undefined && currentPreviewVersion > 1
        }
        publicUrl={shipfastSubdomainUrl ?? publishedUrl}
        suppressed={
          isComposerOpen ||
          isPaywallOpen ||
          isNewsletterDialogOpen ||
          growthFeature !== null
        }
      />
      {hasOpenedNewsletterDialogRef.current ? (
        <Suspense fallback={null}>
          <NewsletterDialog
            open={isNewsletterDialogOpen}
            onOpenChange={setIsNewsletterDialogOpen}
          />
        </Suspense>
      ) : null}
    </>
  )
}
