import type { CSSProperties } from 'react'
import { Rocket } from 'lucide-react'

import { createDeployTutorialParticles } from './deploy-tutorial-particles'

interface TutorialPoint {
  x: number
  y: number
}

interface DeployTutorialProps {
  isVisible: boolean
  origin?: TutorialPoint
  target?: TutorialPoint
  reducedMotion: boolean
}

interface ParticleStyle extends CSSProperties {
  '--burst-x': string
  '--burst-y': string
  '--curve-x': string
  '--curve-y': string
  '--target-x': string
  '--target-y': string
  '--curve-rotation': string
  '--particle-rotation': string
}

const particles = createDeployTutorialParticles()

const deployTutorialStyles = `
  @keyframes ship-fast-rocket-shatter {
    0%, 14% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(-8deg); }
    24% { opacity: 1; transform: translate(-50%, -50%) scale(1.16) rotate(4deg); }
    38%, 100% { opacity: 0; transform: translate(-50%, -50%) scale(.62) rotate(18deg); }
  }
  @keyframes ship-fast-particle-flight {
    0%, 10% { opacity: 0; transform: translate(-50%, -50%) translate(0, 0) rotate(0deg) scale(.2); }
    16% { opacity: 1; transform: translate(-50%, -50%) translate(var(--burst-x), var(--burst-y)) rotate(35deg) scale(1); }
    58% { opacity: 1; transform: translate(-50%, -50%) translate(var(--curve-x), var(--curve-y)) rotate(var(--curve-rotation)) scale(.8); }
    92% { opacity: .9; }
    100% { opacity: 0; transform: translate(-50%, -50%) translate(var(--target-x), var(--target-y)) rotate(var(--particle-rotation)) scale(.15); }
  }
  @keyframes ship-fast-deploy-halo {
    0%, 58% { opacity: 0; transform: translate(-50%, -50%) scale(.45); }
    72% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
    100% { opacity: 0; transform: translate(-50%, -50%) scale(1.65); }
  }
  @keyframes ship-fast-deploy-label {
    0%, 58% { opacity: 0; transform: translate(-50%, 8px); }
    72%, 92% { opacity: 1; transform: translate(-50%, 0); }
    100% { opacity: 0; transform: translate(-50%, -4px); }
  }
`

export const DeployTutorial = ({
  isVisible,
  origin,
  target,
  reducedMotion,
}: DeployTutorialProps) => {
  if (!isVisible || !origin || !target) return null

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[80]"
      data-testid="deploy-tutorial"
    >
      <style>{deployTutorialStyles}</style>
      <div className="sr-only" role="status" aria-live="polite">
        {reducedMotion
          ? 'Preview ready — choose Deploy when you want to publish.'
          : 'Your preview is ready. Deploy when you choose.'}
      </div>

      {!reducedMotion && (
        <div aria-hidden="true">
          <div
            className="fixed text-orange-400 drop-shadow-[0_0_18px_rgba(249,115,22,0.9)]"
            data-testid="deploy-tutorial-rocket"
            style={{
              animation:
                'ship-fast-rocket-shatter 720ms cubic-bezier(.2,.8,.2,1) forwards',
              left: origin.x,
              top: origin.y,
            }}
          >
            <Rocket className="h-11 w-11" strokeWidth={1.8} />
          </div>

          {particles.map((particle) => {
            const style: ParticleStyle = {
              '--burst-x': `${particle.burstX}px`,
              '--burst-y': `${particle.burstY}px`,
              '--curve-x': `${particle.curveX}px`,
              '--curve-y': `${particle.curveY}px`,
              '--target-x': `${target.x - origin.x}px`,
              '--target-y': `${target.y - origin.y}px`,
              '--curve-rotation': `${particle.rotationDeg * 0.55}deg`,
              '--particle-rotation': `${particle.rotationDeg}deg`,
              animation: `ship-fast-particle-flight ${particle.durationMs}ms cubic-bezier(.22,.72,.12,1) ${particle.delayMs}ms forwards`,
              backgroundColor: particle.color,
              borderRadius: particle.id % 3 === 0 ? '45% 55% 35% 65%' : '2px',
              boxShadow: `0 0 ${particle.sizePx * 2}px ${particle.color}`,
              height: particle.sizePx,
              left: origin.x,
              top: origin.y,
              width:
                particle.id % 2 === 0 ? particle.sizePx * 1.7 : particle.sizePx,
            }

            return (
              <span
                className="fixed opacity-0"
                data-testid="deploy-tutorial-particle"
                key={particle.id}
                style={style}
              />
            )
          })}
        </div>
      )}

      <div
        aria-hidden="true"
        className="fixed h-14 w-28 rounded-xl border-2 border-orange-300/90 shadow-[0_0_30px_rgba(249,115,22,0.75)]"
        style={{
          animation: reducedMotion
            ? 'none'
            : 'ship-fast-deploy-halo 2.25s cubic-bezier(.2,.8,.2,1) forwards',
          left: target.x,
          opacity: reducedMotion ? 1 : 0,
          top: target.y,
          transform: 'translate(-50%, -50%)',
        }}
      />
      <div
        aria-hidden="true"
        className="fixed whitespace-nowrap rounded-full border border-white/15 bg-zinc-950/95 px-3 py-1.5 text-xs font-medium text-white shadow-xl"
        style={{
          animation: reducedMotion
            ? 'none'
            : 'ship-fast-deploy-label 2.35s ease-out forwards',
          left: target.x,
          opacity: reducedMotion ? 1 : 0,
          top: target.y + 42,
          transform: 'translateX(-50%)',
        }}
      >
        Deploy when you’re ready
      </div>
    </div>
  )
}
