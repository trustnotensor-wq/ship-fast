import { cn } from '@/lib/utils'
import { SlantedSeparator } from '@/features/dashboard/components/SlantedSeparator'
import { URLBar } from '@/features/dashboard/components/URLBar'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * IntroPreviewFrame — the mock browser shell of the generation loader.
 *
 * Two phases:
 *  - slide: the mock browser card rises from below the viewport, eased.
 *  - grow:  the risen frame slowly expands (width/height round to full screen)
 *           over a long, deliberate duration while the real site loads hidden
 *           beneath it. The overlay itself fades away at reveal (the website
 *           fades in on top of this frame) — the frame never changes opacity.
 *
 * NOTE: transition-/duration-/ease- utilities must never appear in two active
 * branches at once — Tailwind emits equal-specificity rules and the winner is
 * stylesheet order, so every geometry/transition class lives in exactly one
 * conditional branch below.
 */
export type IntroFrameStage = 'slide' | 'grow'

/** Progressive image slot — keeps its gradient frame visible while the real
 *  image loads, then fades the image in on top. Never sits empty. */
const SkeletonImage = ({
  src,
  className,
}: {
  src?: string
  className?: string
}) => {
  const [loaded, setLoaded] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  // onLoad misses images that complete before hydration (cache hits) — poll
  // `complete` on mount so the frame never stays empty.
  useEffect(() => {
    const img = imgRef.current
    if (img?.complete && img.naturalWidth > 0) setLoaded(true)
  }, [src])
  return (
    <div className={cn('relative overflow-hidden', className)}>
      {src ? (
        <img
          ref={imgRef}
          src={src}
          alt=""
          aria-hidden="true"
          onLoad={() => setLoaded(true)}
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : null}
    </div>
  )
}

export function IntroPreviewFrame({
  stage = 'slide',
  definitiveUrl,
  images = [],
  skeletonVisible = false,
  showPolishing = false,
}: {
  stage?: IntroFrameStage
  /** When available, replaces the placeholder "ship-fast.ai" in the mock URL
   *  bar so the user sees their definitive deployment address. */
  definitiveUrl?: string
  /** Real image URLs committed to the generated site — progressively loaded
   *  into the skeleton's image frames so they never stay empty. */
  images?: string[]
  /** Gates the mock skeleton's appearance — blocks stagger in only once the
   *  prompt typewriter is almost finished (late in the slide). */
  skeletonVisible?: boolean
  /** Late-stage "polishing" badge inside the shell topbar — tells the user
   *  the long hold is the final pass, not a stall. */
  showPolishing?: boolean
}) {
  const growing = stage === 'grow'
  const frameRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!growing) return

    let animationFrame = 0
    const initialFrameHeight = Math.min(
      520,
      Math.max(310, window.innerHeight * 0.45),
    )
    const finalFrameHeight = Math.max(
      initialFrameHeight,
      window.innerHeight - 32,
    )

    const followFrameHeader = () => {
      const frame = frameRef.current
      const logo = document.querySelector<HTMLElement>(
        '[data-brand-anchor="shared-brand-logo"]',
      )
      if (frame && logo) {
        const frameRect = frame.getBoundingClientRect()
        const progress = Math.min(
          1,
          Math.max(
            0,
            (frameRect.height - initialFrameHeight) /
              (finalFrameHeight - initialFrameHeight),
          ),
        )
        const scale = 1.6 + (0.22 - 1.6) * progress

        logo.dataset.frameFollow = 'true'
        logo.style.setProperty(
          '--sf-frame-follow-top',
          `${frameRect.top + 28}px`,
        )
        logo.style.setProperty('--sf-frame-follow-scale', `${scale}`)
      }
      animationFrame = window.requestAnimationFrame(followFrameHeader)
    }

    animationFrame = window.requestAnimationFrame(followFrameHeader)
    return () => {
      window.cancelAnimationFrame(animationFrame)
      const logo = document.querySelector<HTMLElement>(
        '[data-brand-anchor="shared-brand-logo"]',
      )
      if (!logo) return
      delete logo.dataset.frameFollow
      logo.style.removeProperty('--sf-frame-follow-top')
      logo.style.removeProperty('--sf-frame-follow-scale')
    }
  }, [growing])

  return (
    <div
      ref={frameRef}
      className={cn(
        'pointer-events-none absolute left-1/2 z-[1] origin-bottom -translate-x-1/2 translate-y-[var(--intro-frame-y,58vh)] scale-[var(--intro-frame-scale,0.9)] transition-[transform,filter,width,bottom]',
        growing
          ? // The floating drop shadow retires with the grow: the cockpit
            // underneath carries its own box shadow. Clear the slide's
            // progress-driven transform so the frame always grows into the
            // final shell, even if preview readiness wins a render race.
            // Position/width and height share ONE decelerating curve so the
            // top edge rises smoothly and slows through the second half.
            'bottom-4 w-[min(1680px,calc(100vw-32px))] translate-y-0 scale-100 drop-shadow-none duration-[var(--intro-grow-ms,1800ms)] ease-[cubic-bezier(0.22,0.61,0.36,1)]'
          : 'bottom-[clamp(-160px,-12vh,-80px)] w-[min(980px,calc(100vw-64px))] drop-shadow-[0_28px_70px_rgba(0,0,0,0.5)] duration-1000 ease-[cubic-bezier(0.25,0.1,0.25,1)]',
      )}
    >
      <div
        className={cn(
          'overflow-hidden border backdrop-blur-[20px] transition-[height,border-radius,border-color,box-shadow]',
          growing
            ? 'h-[calc(100vh-32px)] rounded-3xl rounded-bl-none border-white/10 bg-[#0b0d14] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_54px_rgba(0,0,0,0.36)] duration-[var(--intro-grow-ms,1800ms)] ease-[cubic-bezier(0.22,0.61,0.36,1)]'
            : 'h-[clamp(310px,45vh,520px)] rounded-[26px] border-[rgba(115,150,255,0.22)] bg-[#0b0d14] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_0_90px_rgba(110,68,255,0.08),0_0_80px_rgba(37,207,255,0.11)] duration-1000 ease-[cubic-bezier(0.25,0.1,0.25,1)]',
        )}
      >
        {/* Mock skeleton — the frame's interior. Stays fixed and opaque; the
            loader is removed (not faded) once the website covers it. */}
        <div className="relative h-full">
          <div className="dashboard-topbar shipfast-shell-topbar flex h-14 shrink-0 items-center gap-0 border-b border-white/10 px-0">
            <div
              className="flex h-full shrink-0 items-center text-white/70"
              aria-hidden="true"
            >
              <svg
                className="ml-2 mr-4 size-5"
                viewBox="0 0 24 24"
                width="20"
                height="20"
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
            </div>
            <URLBar
              url={definitiveUrl || 'ship-fast.ai'}
              isReady={Boolean(definitiveUrl)}
              className="pointer-events-none px-3"
            />
            <span
              aria-hidden={!showPolishing}
              className={cn(
                'ml-auto mr-5 shrink-0 font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-200/80 [text-shadow:0_0_10px_rgba(34,211,238,0.5)] transition-opacity duration-700 ease-out',
                showPolishing ? 'opacity-100' : 'opacity-0',
              )}
            >
              Polishing
              <span className="animate-pulse">…</span>
            </span>
          </div>
          <div className="grid h-[calc(100%-56px)] grid-cols-[190px_1fr]">
            <div
              className="border-r border-[rgba(131,150,210,0.12)] px-[30px] py-7 transition-opacity duration-500 ease-out before:mb-7 before:block before:size-[38px] before:rounded-full before:bg-[radial-gradient(circle_at_35%_30%,rgba(255,255,255,0.28),rgba(93,106,145,0.44))] [&_span]:my-3.5 [&_span]:block [&_span]:h-2.5 [&_span]:w-[86%] [&_span]:rounded-full [&_span]:bg-[linear-gradient(90deg,rgba(255,255,255,0.1),rgba(45,225,255,0.22),rgba(255,255,255,0.08))] [&_span:nth-child(3)]:w-[64%]"
              style={{
                opacity: skeletonVisible ? 1 : 0,
                transitionDelay: '0ms',
              }}
            >
              <span />
              <span />
              <span />
            </div>
            <div className="px-[34px] py-[30px]">
              <div
                className="grid min-h-[132px] grid-cols-[180px_1fr] gap-7 rounded-xl bg-[linear-gradient(90deg,rgba(255,255,255,0.14),rgba(255,255,255,0.05))] p-6 transition-opacity duration-500 ease-out [&_span]:my-[13px] [&_span]:block [&_span]:h-2.5 [&_span]:rounded-full [&_span]:bg-[linear-gradient(90deg,rgba(255,255,255,0.1),rgba(45,225,255,0.22),rgba(255,255,255,0.08))] [&_span:nth-child(2)]:w-[46%] [&_span:nth-child(3)]:w-[72%] [&_span:nth-child(4)]:w-[58%]"
                style={{
                  opacity: skeletonVisible ? 1 : 0,
                  transitionDelay: '160ms',
                }}
              >
                <SkeletonImage
                  src={images[0]}
                  className="row-span-3 h-full min-h-[84px] rounded-[10px] bg-[linear-gradient(135deg,rgba(46,230,255,0.18),rgba(232,71,255,0.13))]"
                />
                <span />
                <span />
                <span />
              </div>
              <div className="mt-6 grid grid-cols-4 gap-[18px]">
                {[0, 1, 2, 3].map((tileIndex) => {
                  const tileImage = images[tileIndex + 1]
                  return (
                    <i
                      key={tileIndex}
                      className="relative block min-h-[132px] overflow-hidden rounded-xl bg-[linear-gradient(180deg,rgba(255,255,255,0.12),rgba(255,255,255,0.045))] p-4 transition-opacity duration-500 ease-out"
                      style={{
                        opacity: skeletonVisible ? 1 : 0,
                        transitionDelay: `${320 + tileIndex * 130}ms`,
                      }}
                    >
                      {tileImage ? (
                        <SkeletonImage
                          src={tileImage}
                          className="absolute inset-0"
                        />
                      ) : (
                        // No real image planned for this slot — keep the
                        // skeleton chrome so the frame doesn't promise photos
                        // the generation never produced.
                        <>
                          <span className="mb-[18px] block size-12 rounded-lg bg-[linear-gradient(135deg,rgba(255,255,255,0.14),rgba(73,91,140,0.34))]" />
                          <span className="block h-2.5 w-4/5 rounded-full bg-[linear-gradient(90deg,rgba(255,255,255,0.1),rgba(45,225,255,0.22),rgba(255,255,255,0.08))]" />
                        </>
                      )}
                    </i>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
