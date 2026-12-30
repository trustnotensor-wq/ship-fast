import { useEffect, useLayoutEffect, useRef } from 'react'
import { recordGenerationLaunchPhase } from '@/features/session/services/generation-launch-timing'

type GenerationLaunchTimingState = {
  sessionId: string
  previewKey: string
  sourceReady: boolean
  iframeReady: boolean
  revealComplete: boolean
  failed: boolean
}

/** Records a post-commit paint opportunity, not proof of painted pixels or quality. */
export const useGenerationLaunchTiming = ({
  sessionId,
  previewKey,
  sourceReady,
  iframeReady,
  revealComplete,
  failed,
}: GenerationLaunchTimingState) => {
  const current = useRef({ sessionId, previewKey, sourceReady, failed })
  useLayoutEffect(() => {
    current.current = { sessionId, previewKey, sourceReady, failed }
  }, [sessionId, previewKey, sourceReady, failed])

  useLayoutEffect(() => {
    recordGenerationLaunchPhase(sessionId, 'dashboard_mounted')
  }, [sessionId])
  useLayoutEffect(() => {
    if (sourceReady && !failed)
      recordGenerationLaunchPhase(sessionId, 'source_ready')
  }, [sessionId, sourceReady, failed])
  // Iframe readiness is derived from the same state that gates the reveal —
  // never from a one-shot message a lost bridge could strand. The phase
  // records once the loaded flag is set; a stale loaded key simply re-records
  // nothing (record() ignores duplicate phases).
  useLayoutEffect(() => {
    if (sourceReady && iframeReady && !failed)
      recordGenerationLaunchPhase(sessionId, 'iframe_ready')
  }, [sessionId, sourceReady, iframeReady, failed])

  useEffect(() => {
    if (!sourceReady || !iframeReady || !revealComplete || failed) return
    let cancelled = false
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        const state = current.current
        if (
          !cancelled &&
          state.sessionId === sessionId &&
          state.previewKey === previewKey &&
          state.sourceReady &&
          !state.failed
        ) {
          recordGenerationLaunchPhase(sessionId, 'presented')
        }
      })
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  }, [sessionId, previewKey, sourceReady, iframeReady, revealComplete, failed])
}
