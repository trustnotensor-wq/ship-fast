import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

// Chips flank the frame like a loose polaroid fan — alternating left/right
// edges, varied widths and tilts so the spread reads as scattered photos
// rather than a symmetric grid. Each entry: x, y, rotation, width class.
const INTRO_MEDIA_LAYOUT = [
  ['10%', '18%', '-8deg', 'w-[clamp(140px,13vw,220px)]', '50%', '50%'],
  ['90%', '15%', '9deg', 'w-[clamp(116px,11vw,180px)]', '50%', '50%'],
  ['15%', '48%', '6deg', 'w-[clamp(104px,10vw,160px)]', '50%', '50%'],
  ['85%', '47%', '-10deg', 'w-[clamp(148px,14vw,230px)]', '50%', '50%'],
  ['9%', '76%', '12deg', 'w-[clamp(110px,10.5vw,170px)]', '50%', '50%'],
  ['91%', '77%', '-6deg', 'w-[clamp(128px,12vw,200px)]', '50%', '50%'],
  ['30%', '10%', '-4deg', 'w-[clamp(112px,10vw,168px)]', '50%', '50%'],
  ['70%', '11%', '5deg', 'w-[clamp(120px,11vw,176px)]', '50%', '50%'],
] as const

// Chips pop in quickly one after another — IntroChipFlyouts reads the same
// delay (data-chip-delay) so a chip never flies before it has appeared.
const CHIP_STAGGER_MS = 250

const INTRO_PLACEHOLDER_BACKGROUNDS = [
  'linear-gradient(135deg, rgba(46, 230, 255, 0.3), rgba(232, 71, 255, 0.2))',
  'linear-gradient(135deg, rgba(45, 212, 191, 0.3), rgba(59, 130, 246, 0.2))',
  'linear-gradient(135deg, rgba(251, 146, 60, 0.3), rgba(236, 72, 153, 0.2))',
  'linear-gradient(135deg, rgba(34, 197, 94, 0.3), rgba(168, 85, 247, 0.2))',
] as const

function ChipImage({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  // onLoad misses images that complete before hydration (cache hits) — poll
  // `complete` on mount so the chip never stays a bare placeholder.
  useEffect(() => {
    const img = imgRef.current
    if (img?.complete && img.naturalWidth > 0) setLoaded(true)
  }, [src])
  return (
    <img
      ref={imgRef}
      src={src}
      alt=""
      aria-hidden="true"
      onLoad={() => setLoaded(true)}
      className={cn(
        'absolute inset-0 h-full w-full rounded-[inherit] object-cover transition-opacity duration-700 ease-out',
        loaded ? 'opacity-100' : 'opacity-0',
      )}
    />
  )
}

export function IntroMediaChips({
  images = [],
  visible = true,
}: {
  images?: string[]
  /** Gates chip appearance — chips fade in only once the prompt typewriter is
   *  almost finished (late in the slide), not on mount. */
  visible?: boolean
}) {
  // Only render as many chips as there are real images — on most generations
  // the count is lower than the layout's four slots, and empty Pexels
  // placeholders read as fake.
  const chipCount = Math.min(images.length, INTRO_MEDIA_LAYOUT.length)
  return (
    <div className="pointer-events-none absolute inset-0 z-[2]">
      {/* Warm the HTTP cache the moment image URLs arrive — the visual
          entrance is still gated on `visible`, but the bytes are already
          local by the time the chips zoom in and the preview needs them. */}
      {images.map((src) => (
        <img key={src} src={src} alt="" aria-hidden="true" className="hidden" />
      ))}
      {visible
        ? INTRO_MEDIA_LAYOUT.slice(0, chipCount).map(
            ([x, y, rot, width, dockX, dockY], i) => (
              <div
                key={i}
                data-chip-src={images[i]}
                data-chip-delay={i * CHIP_STAGGER_MS}
                className={cn(
                  'absolute left-[var(--chip-x)] top-[var(--chip-y)] aspect-[4/3] -translate-x-1/2 -translate-y-1/2 transition-[left,top,transform,opacity] duration-700 ease-[cubic-bezier(0.2,0.95,0.2,1)] group-[.is-exiting]:left-[var(--dock-x)] group-[.is-exiting]:top-[var(--dock-y)] group-[.is-exiting]:scale-30 group-[.is-exiting]:opacity-0',
                  width,
                )}
                style={
                  {
                    '--chip-x': x,
                    '--chip-y': y,
                    '--dock-x': dockX,
                    '--dock-y': dockY,
                  } as React.CSSProperties
                }
              >
                <div
                  className="relative flex h-full w-full rotate-[var(--chip-rot)] animate-[introMediaZoom_0.6s_cubic-bezier(0.34,1.3,0.5,1)_var(--chip-delay)_both] flex-col items-center justify-center overflow-hidden rounded-[18px] border border-cyan-300/20 bg-[image:var(--chip-bg)] bg-cover bg-center shadow-[0_0_18px_rgba(32,226,255,0.12),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-[12px] after:absolute after:inset-[-1px] after:rounded-[inherit] after:bg-[linear-gradient(120deg,transparent_0_35%,rgba(255,255,255,0.32),transparent_62%)] after:mix-blend-screen after:opacity-50"
                  style={
                    {
                      '--chip-rot': rot,
                      '--chip-delay': `${i * CHIP_STAGGER_MS}ms`,
                      '--chip-bg':
                        INTRO_PLACEHOLDER_BACKGROUNDS[
                          i % INTRO_PLACEHOLDER_BACKGROUNDS.length
                        ],
                    } as React.CSSProperties
                  }
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{
                      width: '22px',
                      height: '22px',
                      color: '#69f8ff',
                      filter: 'drop-shadow(0 0 6px rgba(26, 184, 255, 0.8))',
                      marginBottom: '2px',
                    }}
                  >
                    <rect
                      x="3"
                      y="3"
                      width="18"
                      height="18"
                      rx="2"
                      ry="2"
                    ></rect>
                    <circle cx="8.5" cy="8.5" r="1.5"></circle>
                    <polyline points="21 15 16 10 5 21"></polyline>
                  </svg>
                  <span
                    style={{
                      fontSize: '8px',
                      fontFamily: 'ui-monospace, monospace',
                      color: 'rgba(255, 255, 255, 0.7)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                      textShadow: '0 0 4px rgba(105, 248, 255, 0.4)',
                    }}
                  >
                    Pexels
                  </span>
                  {images[i] ? <ChipImage src={images[i]} /> : null}
                </div>
              </div>
            ),
          )
        : null}
    </div>
  )
}
