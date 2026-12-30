import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import confetti from 'canvas-confetti'

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

/**
 * Newsletter signup dialog wired to a Loops form endpoint.
 *
 * Shows a 21st.dev-inspired card with avatar social proof, an email input,
 * and a "Notify me" button. On submit, posts to the Loops newsletter form
 * API (no backend code needed — Loops stores the contact). Fires confetti
 * on success, then auto-closes.
 *
 * Behaviour:
 * - Gated by the `newsletter.dialog` feature flag (default off).
 * - Only shows for anonymous visitors (not signed in).
 * - For users who just generated: 10s after preview reveal completes.
 * - For users opening an existing session: shows immediately when the
 *   flag loads, if they haven't already submitted or skipped this session.
 * - "Skip for now" dismisses for the current browser session (sessionStorage).
 * - Successful submission remembers the email in localStorage so the dialog
 *   never reappears for that browser.
 */

const LOOPS_FORM_ENDPOINT =
  'https://app.loops.so/api/newsletter-form/cmtoq6xy5002n0jyq6qht6nll'

const SESSION_STORAGE_KEY = 'ship-fast:newsletter:skipped'
const SUBMITTED_KEY = 'ship-fast:newsletter:submitted'

// Self-hosted: cdn.21st.dev sits on common ad-blocker lists, so hotlinked
// avatars render broken for those visitors.
const AVATAR_IMAGES = [
  '/assets/avatars/nl-1.jpg',
  '/assets/avatars/nl-2.jpg',
  '/assets/avatars/nl-3.jpg',
  '/assets/avatars/nl-4.jpg',
  '/assets/avatars/nl-5.jpg',
]

const AVATAR_Z_INDICES = [5, 4, 3, 2, 1]

function fireConfetti() {
  const colors = ['#22d3ee', '#a78bfa', '#f59e0b', '#34d399']
  confetti({
    particleCount: 80,
    spread: 70,
    origin: { y: 0.6 },
    colors,
    disableForReducedMotion: true,
  })
  setTimeout(() => {
    confetti({
      particleCount: 40,
      angle: 60,
      spread: 55,
      origin: { x: 0, y: 0.7 },
      colors,
      disableForReducedMotion: true,
    })
    confetti({
      particleCount: 40,
      angle: 120,
      spread: 55,
      origin: { x: 1, y: 0.7 },
      colors,
      disableForReducedMotion: true,
    })
  }, 200)
}

type NewsletterDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export const NewsletterDialog = ({
  open,
  onOpenChange,
}: NewsletterDialogProps) => {
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<
    'idle' | 'loading' | 'success' | 'error'
  >('idle')
  const [errorMessage, setErrorMessage] = useState(
    'Oops! Something went wrong, please try again',
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email) return

    // Rate-limit: Loops rejects rapid repeat submissions
    const now = Date.now()
    const lastTs = localStorage.getItem('loops-form-timestamp')
    if (lastTs && Number(lastTs) + 60_000 > now) {
      setStatus('error')
      setErrorMessage('Too many signups, please try again in a little while')
      return
    }
    localStorage.setItem('loops-form-timestamp', String(now))

    setStatus('loading')

    try {
      const body = `userGroup=&mailingLists=&email=${encodeURIComponent(email)}`
      const res = await fetch(LOOPS_FORM_ENDPOINT, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      })

      if (res.ok) {
        setStatus('success')
        localStorage.setItem(SUBMITTED_KEY, email)
        fireConfetti()
        // Auto-close after the success animation + confetti
        setTimeout(() => onOpenChange(false), 2500)
      } else {
        const data = await res.json().catch(() => null)
        setStatus('error')
        setErrorMessage(
          data?.message ?? 'Oops! Something went wrong, please try again',
        )
      }
    } catch (err) {
      // "Failed to fetch" usually means Cloudflare rate-limited the request
      if (err instanceof Error && err.message === 'Failed to fetch') {
        setStatus('error')
        setErrorMessage('Too many signups, please try again in a little while')
      } else {
        setStatus('error')
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Oops! Something went wrong, please try again',
        )
        localStorage.removeItem('loops-form-timestamp')
      }
    }
  }

  const handleSkip = () => {
    sessionStorage.setItem(SESSION_STORAGE_KEY, '1')
    onOpenChange(false)
  }

  const handleReset = () => {
    setStatus('idle')
    setErrorMessage('Oops! Something went wrong, please try again')
    setEmail('')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // `!` is required on the classes DialogContent already declares.
        // `cn` (src/lib/utils.ts) concatenates instead of merging, so on CSS
        // source order the primitive's own `bg-background`, `p-6` and
        // `shadow-lg` beat this card's `bg-[#081321]`, `p-0` and custom
        // shadow. In light mode `--color-background` is `oklch(1 0 0)`, so the
        // card painted pure white while every control in it is `text-white`:
        // the heading, the × dismiss button and "Skip for now" were all
        // present in the DOM and completely invisible. Marking the intended
        // values important makes the card the dark surface the design assumes.
        // Same idiom as PaywallDialog, which hits the identical collision.
        className="overflow-hidden border-white/10 !bg-[#081321] !p-0 text-white !shadow-[0_32px_100px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:max-w-md"
      >
        <DialogTitle className="sr-only">Get notified at launch</DialogTitle>
        {/* `showCloseButton={false}` removed the design-system X, leaving the
            only escape ("Skip for now") as the bottom-most node of a centered
            stack inside an `overflow-hidden` card — the first thing clipped on
            a short viewport. This button is a direct child of the card, so it
            cannot be clipped away, and it records the session skip. */}
        <button
          type="button"
          onClick={handleSkip}
          aria-label="Close newsletter signup"
          className="absolute top-3 right-3 z-10 grid size-8 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200/85"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
        <div className="relative flex flex-col items-center justify-center p-6">
          <AnimatePresence mode="wait">
            {status !== 'success' ? (
              <motion.div
                key="form"
                initial={{ opacity: 1, scale: 1 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: 0.4 }}
                className="flex w-full flex-col items-center justify-center"
              >
                {/* Avatar social proof */}
                <div className="relative mt-2 flex items-center justify-center gap-0">
                  {AVATAR_IMAGES.map((url, i) => (
                    // oxlint-disable-next-line
                    <img
                      key={i}
                      src={url}
                      alt=""
                      width={40}
                      height={40}
                      className="rounded-full border-2 border-[#081321] bg-white/10"
                      style={{
                        marginLeft: i === 0 ? 0 : '-10px',
                        zIndex: AVATAR_Z_INDICES[i],
                      }}
                    />
                  ))}
                </div>

                {/* Title + description */}
                <div className="mt-5 flex flex-col items-center gap-2">
                  <span className="text-lg font-semibold text-white">
                    Get notified at launch
                  </span>
                  <span className="max-w-xs text-center text-sm text-white/75">
                    Ship Fast goes live on Product Hunt soon. Drop your email
                    and I&apos;ll ping you on launch day — no spam, just the one
                    email.
                  </span>
                </div>

                {/* Email input + submit */}
                <form
                  onSubmit={handleSubmit}
                  className="mt-5 flex w-full max-w-xs flex-col items-center gap-3"
                >
                  {/* Opaque field colour, not `bg-white/[0.04]`: 4% white over
                      the card is a near-transparent field, so anything painting
                      behind it showed straight through. #121c2a is that same
                      composite resolved to a solid value. */}
                  <div className="relative flex h-10 w-full items-center rounded-full border border-white/20 bg-[#121c2a] shadow-md">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 80 64"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      className="absolute left-3 text-white/55"
                    >
                      <path
                        d="M72 0H8C3.6 0 0.04 3.6 0.04 8L0 56C0 60.4 3.6 64 8 64H72C76.4 64 80 60.4 80 56V8C80 3.6 76.4 0 72 0ZM72 16L40 36L8 16V8L40 28L72 8V16Z"
                        fill="currentColor"
                      />
                    </svg>
                    <input
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={status === 'loading'}
                      className="w-full flex-grow bg-transparent py-2 pl-10 pr-3 text-sm text-white placeholder:text-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200/85 disabled:opacity-50"
                    />
                  </div>

                  {status === 'error' && (
                    <p className="text-center text-xs text-red-400">
                      {errorMessage}
                    </p>
                  )}

                  {/* The submit button is disabled until an email is typed, so
                      the disabled state is the first thing every visitor sees.
                      `disabled:opacity-50` halved the whole button instead of
                      muting it, which made the label's contrast depend on
                      whatever surface sat behind the card: over the light
                      surface it measured 3.40:1 (grey #80828b on #d0f9fe),
                      under the 4.5:1 AA floor for normal text. Opaque disabled
                      tokens keep the label legible on any backdrop — slate-700
                      on cyan-100 is 8.30:1. */}
                  <button
                    type="submit"
                    disabled={status === 'loading' || !email}
                    className="h-9 w-full rounded-full bg-cyan-200 text-sm font-medium text-slate-950 transition-colors hover:bg-cyan-100 disabled:bg-cyan-100 disabled:text-slate-700"
                  >
                    {status === 'loading' ? 'Please wait…' : 'Notify me'}
                  </button>
                </form>

                {/* Skip for now */}
                <button
                  type="button"
                  onClick={handleSkip}
                  className="mt-3 rounded-md px-2 py-1 text-xs text-white/65 transition-colors hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200/85"
                >
                  Skip for now
                </button>

                {/* Back button (shown on error) */}
                {status === 'error' && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="mt-2 rounded-md px-2 py-1 text-xs text-white/65 transition-colors hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200/85"
                  >
                    ← Back
                  </button>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="thank-you"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: 0.4 }}
                className="flex flex-col items-center gap-2"
              >
                <svg
                  width="56"
                  height="56"
                  viewBox="0 0 80 80"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M40 0C17.92 0 0 17.92 0 40C0 62.08 17.92 80 40 80H60V72H40C22.64 72 8 57.36 8 40C8 22.64 22.64 8 40 8C57.36 8 72 22.64 72 40V45.72C72 48.88 69.16 52 66 52C62.84 52 60 48.88 60 45.72V40C60 28.96 51.04 20 40 20C28.96 20 20 28.96 20 40C20 51.04 28.96 60 40 60C45.52 60 50.56 57.76 54.16 54.12C56.76 57.68 61.24 60 66 60C73.88 60 80 53.6 80 45.72V40C80 17.92 62.08 0 40 0ZM40 52C33.36 52 28 46.64 28 40C28 33.36 33.36 28 40 28C46.64 28 52 33.36 52 40C52 46.64 46.64 52 40 52Z"
                    fill="#F3F4F6"
                  />
                </svg>
                <span className="mt-2 text-xl font-semibold text-white">
                  You&apos;re on the list!
                </span>
                <span className="max-w-xs text-center text-sm text-white/75">
                  We&apos;ll email you the moment Ship Fast goes live. Check
                  your inbox for a confirmation email.
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </DialogContent>
    </Dialog>
  )
}
