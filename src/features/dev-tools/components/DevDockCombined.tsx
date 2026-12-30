import { lazy, Suspense, useEffect, useState } from 'react'
import { Activity, Terminal } from 'lucide-react'
import { shouldShowDevTools } from '@/features/dev-tools/lib/dev-tools-visibility'

const LazyGenerationDevPanel = lazy(() =>
  import('./GenerationDevPanel').then((m) => ({
    default: m.GenerationDevPanel,
  })),
)
const LazyDevConsolePanel = lazy(() =>
  import('./DevConsolePanel').then((m) => ({ default: m.DevConsolePanel })),
)

type PanelState = 'collapsed' | 'expanded' | 'hidden'
type ActivePanel = 'gen' | 'console' | null

// Same gate as GenerationDevPanel / DevConsolePanel / DevResetJourneyButton.
// Without it the dock pill rendered for every production visitor: the lazy
// panels behind it self-gate and return null, but the pill itself was visible
// and its chunks were fetched into the production bundle.

/**
 * Combined dock pill for the bottom-left dev tools.
 *
 * When collapsed, renders a single joined pill with two halves:
 *   [ Gen | Console ]
 * Each half is independently clickable. Clicking "Gen" expands the
 * GenerationDevPanel; clicking "Console" expands the DevConsolePanel.
 *
 * When a panel is expanded, the combined pill hides — the expanded panel
 * has its own collapse button that returns to this pill via
 * `onCollapseToDock`.
 */
export function DevDockCombined() {
  const [isClient, setIsClient] = useState(false)
  const [active, setActive] = useState<ActivePanel>(null)

  useEffect(() => {
    setIsClient(true)
  }, [])

  // Only mount on localhost + dev
  if (!(isClient && shouldShowDevTools())) return null

  if (active === 'gen') {
    return (
      <Suspense fallback={null}>
        <LazyGenerationDevPanel
          docked
          initialPanelState="expanded"
          onCollapseToDock={() => setActive(null)}
          key="gen-active"
        />
      </Suspense>
    )
  }

  if (active === 'console') {
    return (
      <Suspense fallback={null}>
        <LazyDevConsolePanel
          docked
          initialPanelState="expanded"
          onCollapseToDock={() => setActive(null)}
          key="console-active"
        />
      </Suspense>
    )
  }

  // Collapsed: joined pill with two halves
  return (
    <div className="flex items-center rounded-full border border-white/10 bg-[#0d111b]/95 shadow-lg backdrop-blur-xl">
      {/* Gen half */}
      <button
        type="button"
        onClick={() => setActive('gen')}
        className="flex items-center gap-1.5 rounded-l-full py-1.5 pl-3 pr-2.5 text-xs font-mono text-white/60 transition-colors hover:bg-white/8 hover:text-white"
        aria-label="Expand generation dev panel"
      >
        <Activity className="size-3" aria-hidden="true" />
        Gen
      </button>

      {/* Divider */}
      <div className="h-4 w-px bg-white/10" />

      {/* Console half */}
      <button
        type="button"
        onClick={() => setActive('console')}
        className="flex items-center gap-1.5 rounded-r-full py-1.5 pl-2.5 pr-3 text-xs font-mono text-white/60 transition-colors hover:bg-white/8 hover:text-white"
        aria-label="Expand dev console"
      >
        <Terminal className="size-3" aria-hidden="true" />
        Console
      </button>
    </div>
  )
}

// Re-export for consumers that need the panel types
export type { PanelState }
