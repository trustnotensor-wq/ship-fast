import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'

/**
 * localStorage key prefixes and exact keys wiped by the reset. Anything that
 * affects the anonymous → signed-in → Pro journey is included so the next
 * page load starts from a true zero state.
 */
const RESET_KEY_PREFIXES = [
  'ship-fast:anon-gen-count:',
  'ship-fast:ready-session:v1:',
  'ship-fast:generation-launch:',
  'ship-fast:v2:owner-secret:',
]

const RESET_EXACT_KEYS = [
  'ship-fast:prompt-session-cache',
  'ship-fast:quota',
  'ship-fast:remix-prompt',
  'ship-fast:pricing:billing-overview',
  'ship-fast:playground:prompt-style',
  'ship-fast:dynamic-import-recovered',
  'lastPrompt',
]

import { shouldShowDevTools } from '../lib/dev-tools-visibility'

function clearJourneyLocalStorage(): void {
  if (typeof window === 'undefined') return
  const storage = window.localStorage
  const keysToRemove: string[] = []

  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i)
    if (key && RESET_KEY_PREFIXES.some((p) => key.startsWith(p))) {
      keysToRemove.push(key)
    }
  }
  for (const key of RESET_EXACT_KEYS) {
    if (storage.getItem(key) !== null) keysToRemove.push(key)
  }
  for (const key of keysToRemove) {
    try {
      storage.removeItem(key)
    } catch {
      // Storage blocked — non-critical.
    }
  }
}

async function signOutClerk(): Promise<void> {
  if (typeof window === 'undefined') return
  const clerk = (
    window as unknown as {
      Clerk?: { signOut?: () => unknown }
    }
  ).Clerk
  if (typeof clerk?.signOut !== 'function') return
  try {
    await clerk.signOut()
  } catch {
    // Non-critical — the page reload clears in-memory session state anyway.
  }
}

/**
 * Dev-only button (localhost) that wipes all client-side journey state and
 * signs out the current Clerk user, then reloads to a fresh anonymous session.
 * Lets you test the full conversion journey from zero without manually
 * clearing localStorage or opening Clerk's profile menu.
 */
export function DevResetJourneyButton() {
  const [mounted, setMounted] = useState(false)
  const [resetting, setResetting] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  // SSR + non-localhost never render. `mounted` guards the window check so the
  // first client render matches the SSR render (no hydration mismatch).
  if (!mounted || !shouldShowDevTools()) return null

  const handleReset = async () => {
    if (resetting) return
    setResetting(true)
    clearJourneyLocalStorage()
    await signOutClerk()
    // Reset the server-side anonymous quota (Convex sessions keyed by IP
    // hash) so the fresh-anonymous state is real, not just cosmetic. Without
    // this the user still sees "3/3 used today" after reset because the
    // quota is computed from actual session records in Convex.
    try {
      await fetch('/api/dev-reset-quota', { method: 'POST' })
    } catch {
      // Non-critical — the localStorage/sign-out reset still runs; the
      // quota will roll over naturally at the next daily window.
    }
    // Hard reload to "/" so every hook re-hydrates from the empty store.
    window.location.href = '/'
  }

  return (
    <button
      type="button"
      onClick={handleReset}
      disabled={resetting}
      className="flex items-center gap-2 rounded-full border border-amber-300/30 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-amber-200/80 shadow-lg backdrop-blur-xl hover:text-amber-100 disabled:cursor-wait disabled:opacity-60"
      aria-label="Reset journey to a fresh anonymous user"
      title="Clears localStorage journey state + signs out, then reloads to /"
      suppressHydrationWarning
    >
      <RotateCcw className="size-3" aria-hidden="true" />
      {resetting ? 'Resetting…' : 'Reset journey'}
    </button>
  )
}
