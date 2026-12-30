import {
  lazy,
  Suspense,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  type CSSProperties,
  type RefObject,
  type MouseEventHandler,
  type KeyboardEvent as ReactKeyboardEvent,
  Fragment,
} from 'react'
import {
  ArrowLeft,
  Box,
  Building2,
  Crown,
  Languages,
  Palette,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { CommandInput } from '@/components/ui/command'
import { Separator } from '@/components/ui/separator'
import { ThemePickerContent } from '@/features/generation/genui/components/ThemePicker'
import { LanguagePickerContent } from '@/features/generation/genui/components/LanguagePicker'
import { cn } from '@/lib/utils'
import type { BrandLogoSelection } from '@/features/brand/components/BrandMediaPanel'

const BrandMediaPanel = lazy(() =>
  import('@/features/brand/components/BrandMediaPanel').then((module) => ({
    default: module.BrandMediaPanel,
  })),
)

type EditTab = 'theme' | 'brand' | 'localization' | '3d'

type TabDef = {
  id: EditTab
  label: string
  icon: LucideIcon
  soon?: boolean
  /** Pro-gated feature — shows a crown badge and intercepts clicks for paywall. */
  pro?: boolean
}

const crownIcon = (
  <Crown className="size-3" strokeWidth={2.2} aria-hidden="true" />
)

const premiumBadgeClass =
  'grid size-5 shrink-0 place-items-center rounded-md bg-[linear-gradient(135deg,#f5d0a8_0%,#e8b86d_100%)] text-[#0a0a0b]'

const TABS: TabDef[] = [
  { id: 'theme', label: 'Theme', icon: Palette },
  { id: 'brand', label: 'Brand', icon: Building2, pro: true },
  { id: 'localization', label: 'Localization', icon: Languages, pro: true },
  { id: '3d', label: '3D', icon: Box, soon: true },
]

export type EditPopoverProps = {
  effectiveTheme: string
  isDark: boolean
  activeThemeLabel: string
  activeThemeButtonStyle: CSSProperties | undefined
  onThemeSelect: (theme: string) => void
  onThemeModeToggle: () => void
  resolvedSessionId: string | undefined
  sessionId: string
  generationView: {
    session: {
      prompt?: string
      cloneUrl?: string
      designReferenceUrls?: string[]
      designReferenceNotes?: string
      preferredLanguage?: string
    }
  } | null
  activePreviewLocale: string
  activeBrandIcon: string | null
  onBrandSelect: (brand: BrandLogoSelection) => void
  onLanguageSelect: (language: string) => void
  interceptProFeatureClick: MouseEventHandler<HTMLElement>
  showUpgradeCues: boolean
  disabled?: boolean
}

function Fallback() {
  return (
    <div className="flex h-32 items-center justify-center text-xs text-white/40">
      Loading...
    </div>
  )
}

/**
 * "Design" popover button — sits in the siderail below direct element editing.
 * Opens a dropdown list of site design tools. Clicking a tool shows its panel
 * with a back button to return to the list.
 */
export function EditPopover({
  effectiveTheme,
  isDark,
  activeThemeLabel,
  activeThemeButtonStyle,
  onThemeSelect,
  onThemeModeToggle,
  resolvedSessionId,
  sessionId,
  generationView,
  activePreviewLocale,
  activeBrandIcon: _activeBrandIcon,
  onBrandSelect,
  onLanguageSelect,
  interceptProFeatureClick,
  showUpgradeCues,
  disabled = false,
}: EditPopoverProps) {
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<EditTab | null>(null)
  const themeSearchRef = useRef<HTMLDivElement | null>(null)
  const brandSearchRef = useRef<HTMLDivElement | null>(null)
  const languageSearchRef = useRef<HTMLDivElement | null>(null)

  // Autofocus the search input when a picker tab opens.
  useEffect(() => {
    if (
      activeTab !== 'theme' &&
      activeTab !== 'brand' &&
      activeTab !== 'localization'
    )
      return
    const ref =
      activeTab === 'theme'
        ? themeSearchRef
        : activeTab === 'brand'
          ? brandSearchRef
          : languageSearchRef
    // Defer to next tick so the popover content is in the DOM.
    const id = requestAnimationFrame(() => {
      const input = ref.current?.querySelector<HTMLInputElement>(
        '[data-slot=command-input]',
      )
      input?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [activeTab])

  // Redirect typing to the search input when a picker item is focused.
  const makePickerKeyDown = useCallback(
    (ref: RefObject<HTMLDivElement | null>) => (e: ReactKeyboardEvent) => {
      // Only handle printable single-char keys, backspace, and ctrl/cmd combos.
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key.length === 1 || e.key === 'Backspace') {
        const input = ref.current?.querySelector<HTMLInputElement>(
          '[data-slot=command-input]',
        )
        if (input && document.activeElement !== input) {
          input.focus()
          // The keydown already fired; we need to re-dispatch it on the input.
          // For single chars, just focus — the user's next keystroke goes there.
          // For immediate effect, set value and trigger input event.
          if (e.key.length === 1) {
            input.value = input.value + e.key
            input.dispatchEvent(new Event('input', { bubbles: true }))
            input.setSelectionRange(input.value.length, input.value.length)
          }
          e.preventDefault()
          e.stopPropagation()
        }
      }
    },
    [],
  )

  const handleThemeKeyDown = useMemo(
    () => makePickerKeyDown(themeSearchRef),
    [makePickerKeyDown],
  )
  const handleBrandKeyDown = useMemo(
    () => makePickerKeyDown(brandSearchRef),
    [makePickerKeyDown],
  )
  const handleLanguageKeyDown = useMemo(
    () => makePickerKeyDown(languageSearchRef),
    [makePickerKeyDown],
  )

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setActiveTab(null)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          data-rail-action="edit-popover"
          aria-label="Design site — theme, brand, localization"
          className={cn(
            'flex w-full items-center justify-center gap-2.5 py-2 text-center text-[13px] font-medium text-white/60 transition-colors hover:text-white/90',
            'disabled:cursor-not-allowed disabled:opacity-40',
          )}
        >
          <SlidersHorizontal
            className="size-4 shrink-0 text-white/50"
            strokeWidth={1.8}
          />
          <span>Design</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={8}
        className="z-[200] w-[min(360px,calc(100vw-24px))] gap-0 rounded-2xl border border-white/12 !bg-[#0c1018]/95 !p-0 shadow-2xl backdrop-blur-xl"
      >
        {activeTab === null ? (
          /* List view — pick a tool */
          <div className="grid gap-0 overflow-hidden rounded-md">
            {TABS.map((t, i) => {
              const Icon = t.icon
              const isTheme = t.id === 'theme'
              const isPro = t.pro === true
              return (
                <Fragment key={t.id}>
                  {i > 0 && <Separator className="bg-white/10" />}
                  <button
                    type="button"
                    disabled={t.soon}
                    onClickCapture={
                      isPro && showUpgradeCues
                        ? interceptProFeatureClick
                        : undefined
                    }
                    onClick={() => {
                      if (t.soon) return
                      setActiveTab(t.id)
                    }}
                    style={isTheme ? activeThemeButtonStyle : undefined}
                    className={cn(
                      'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-all',
                      'text-white/70 hover:bg-white/[0.06] hover:text-white',
                      t.soon &&
                        'cursor-not-allowed opacity-30 hover:bg-transparent',
                    )}
                  >
                    <Icon
                      className="size-4 shrink-0 text-white/72"
                      strokeWidth={1.9}
                    />
                    <span className="flex-1">{t.label}</span>
                    {isTheme && (
                      <span className="truncate font-mono text-[10px] leading-tight tracking-[0.04em] text-white/64">
                        {activeThemeLabel}
                      </span>
                    )}
                    {isPro && showUpgradeCues && (
                      <span
                        className={premiumBadgeClass}
                        aria-label="Pro only - upgrade to unlock"
                        tabIndex={0}
                      >
                        {crownIcon}
                      </span>
                    )}
                    {t.soon && (
                      <span className="font-mono text-[8px] uppercase tracking-wider text-white/30">
                        soon
                      </span>
                    )}
                  </button>
                </Fragment>
              )
            })}
          </div>
        ) : (
          /* Panel view — with back button */
          <div className="grid gap-0">
            {activeTab === 'theme' ? (
              <div ref={themeSearchRef} onKeyDown={handleThemeKeyDown}>
                <ThemePickerContent
                  value={effectiveTheme}
                  isDark={isDark}
                  onSelect={onThemeSelect}
                  onToggleMode={onThemeModeToggle}
                  header={
                    <div className="flex items-center gap-2 border-b border-white/8 p-2 [&_[data-slot=command-input-wrapper]]:border-0 [&_[data-slot=command-input-wrapper]]:px-0 [&_[data-slot=command-input-wrapper]]:h-7 [&_[data-slot=command-input-wrapper]]:flex-1 [&_[data-slot=command-input-wrapper]>svg]:hidden [&_[data-slot=command-input]]:h-7 [&_[data-slot=command-input]]:py-0">
                      <button
                        type="button"
                        onClick={() => setActiveTab(null)}
                        className="grid size-7 shrink-0 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
                        aria-label="Back to edit menu"
                      >
                        <ArrowLeft className="size-4" strokeWidth={2} />
                      </button>
                      <CommandInput
                        placeholder="Search themes…"
                        className="bg-transparent text-sm text-white/80 outline-none focus:ring-0"
                      />
                    </div>
                  }
                />
              </div>
            ) : activeTab === 'brand' ? (
              <div ref={brandSearchRef} onKeyDown={handleBrandKeyDown}>
                <Suspense fallback={<Fallback />}>
                  <BrandMediaPanel
                    sessionId={resolvedSessionId ?? sessionId}
                    prompt={generationView?.session.prompt ?? ''}
                    cloneUrl={generationView?.session.cloneUrl}
                    designReferenceUrls={
                      generationView?.session.designReferenceUrls ?? []
                    }
                    designReferenceNotes={
                      generationView?.session.designReferenceNotes ?? ''
                    }
                    onSelectBrand={onBrandSelect}
                    onBack={() => setActiveTab(null)}
                  />
                </Suspense>
              </div>
            ) : activeTab === 'localization' ? (
              <div ref={languageSearchRef} onKeyDown={handleLanguageKeyDown}>
                <LanguagePickerContent
                  value={activePreviewLocale}
                  onSelect={onLanguageSelect}
                  header={
                    <div className="flex items-center gap-2 border-b border-white/8 p-2 [&_[data-slot=command-input-wrapper]]:border-0 [&_[data-slot=command-input-wrapper]]:px-0 [&_[data-slot=command-input-wrapper]]:h-7 [&_[data-slot=command-input-wrapper]]:flex-1 [&_[data-slot=command-input-wrapper]>svg]:hidden [&_[data-slot=command-input]]:h-7 [&_[data-slot=command-input]]:py-0">
                      <button
                        type="button"
                        onClick={() => setActiveTab(null)}
                        className="grid size-7 shrink-0 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
                        aria-label="Back to edit menu"
                      >
                        <ArrowLeft className="size-4" strokeWidth={2} />
                      </button>
                      <CommandInput
                        placeholder="Search languages…"
                        className="bg-transparent text-sm text-white/80 outline-none focus:ring-0"
                      />
                    </div>
                  }
                />
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 border-b border-white/8 p-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab(null)}
                    className="grid size-7 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
                    aria-label="Back to edit menu"
                  >
                    <ArrowLeft className="size-4" strokeWidth={2} />
                  </button>
                  <span className="text-sm font-medium text-white/80">
                    {TABS.find((t) => t.id === activeTab)?.label}
                  </span>
                </div>
                <div className="max-h-[400px] overflow-y-auto p-3">
                  {activeTab === '3d' && (
                    <div className="rounded-xl border border-white/8 bg-white/[0.02] p-6 text-center text-sm text-white/40">
                      Coming soon
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
