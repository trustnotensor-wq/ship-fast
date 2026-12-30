import { ArrowUpRight, Check, Rocket, X } from 'lucide-react'
import { useEffect, useState } from 'react'

type PreviewReadyBannerProps = {
  isPreviewReady: boolean
  sessionId: string
  onShipClick: () => void
}

const DISMISS_KEY_PREFIX = 'ship-fast:preview-ready-banner-dismissed:'
const AUTO_DISMISS_MS = 15_000

/**
 * Dismissible celebration banner shown at the bottom of the preview area when
 * the preview becomes ready. Tracks dismissal per-session in localStorage so it
 * only appears once per session and auto-dismisses after 15 seconds.
 */
export function PreviewReadyBanner({
  isPreviewReady,
  sessionId,
  onShipClick,
}: PreviewReadyBannerProps) {
  const storageKey = `${DISMISS_KEY_PREFIX}${sessionId}`
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.localStorage.getItem(storageKey) === 'true'
  })

  // Auto-dismiss after 15 seconds once visible.
  useEffect(() => {
    if (!isPreviewReady || dismissed) return
    const timer = window.setTimeout(() => {
      dismiss()
    }, AUTO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [isPreviewReady, dismissed])

  const dismiss = () => {
    setDismissed(true)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, 'true')
    }
  }

  if (!isPreviewReady || dismissed) return null

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="preview-ready-banner"
      data-thumbnail-exclude="true"
      className="preview-ready-banner pointer-events-auto absolute bottom-4 left-1/2 z-50 flex w-[min(560px,calc(100%-24px))] -translate-x-1/2 animate-in fade-in-0 slide-in-from-bottom-3 duration-300 items-center gap-3 rounded-[20px] border border-cyan-200/35 bg-[#071522]/95 p-3.5 shadow-[0_18px_55px_rgba(0,0,0,0.65),0_0_0_1px_rgba(103,232,249,0.12)] backdrop-blur-2xl sm:gap-4 sm:p-4"
    >
      <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-emerald-300/30 bg-emerald-300/15 text-emerald-200 shadow-[0_0_22px_rgba(52,211,153,0.16)]">
        <Check className="size-5" strokeWidth={2.5} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 flex items-center gap-1.5">
          <Rocket className="size-3.5 text-cyan-200" strokeWidth={2} />
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200">
            Ready to ship
          </p>
        </div>
        <p className="text-[15px] font-bold leading-tight text-white">
          Your site is ready
        </p>
        <p className="mt-1 hidden text-xs text-slate-300 sm:block">
          Download the code, push to GitHub, or deploy it live.
        </p>
      </div>
      <button
        type="button"
        onClick={onShipClick}
        data-testid="preview-ready-banner-ship"
        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-cyan-300 px-3.5 py-2 text-xs font-extrabold text-[#03202a] shadow-[0_8px_24px_rgba(34,211,238,0.24)] transition-all hover:-translate-y-0.5 hover:bg-cyan-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
      >
        Ship site
        <ArrowUpRight className="size-3.5" strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss banner"
        data-testid="preview-ready-banner-dismiss"
        className="grid size-9 shrink-0 place-items-center rounded-full text-slate-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-1"
      >
        <X className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  )
}
