import { useCallback, useEffect, useRef, useState } from 'react'

import { trackLogRocketEvent } from '@/features/logrocket/client/logrocket-init'

export const DEPLOY_TUTORIAL_STORAGE_KEY = 'ship-fast:deploy-tutorial:v1'

interface TutorialPoint {
  x: number
  y: number
}

interface UseDeployTutorialOptions {
  isEligible: boolean
}

interface DeployTutorialState {
  isVisible: boolean
  origin?: TutorialPoint
  target?: TutorialPoint
  reducedMotion: boolean
  complete: () => void
}

const hasVisibleBounds = (rect: DOMRect) =>
  rect.width > 0 &&
  rect.height > 0 &&
  rect.left + rect.width > 0 &&
  rect.top + rect.height > 0 &&
  rect.left < window.innerWidth &&
  rect.top < window.innerHeight

const centerOf = (rect: DOMRect): TutorialPoint => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
})

const hasCompletedTutorial = () => {
  try {
    return (
      window.localStorage.getItem(DEPLOY_TUTORIAL_STORAGE_KEY) === 'complete'
    )
  } catch {
    return false
  }
}

const emitTutorialEvent = (event: 'eligible' | 'shown' | 'completed') => {
  const eventName = `deploy_tutorial_${event}`
  trackLogRocketEvent(eventName)
  window.dispatchEvent(new CustomEvent(eventName))
}

export const useDeployTutorial = ({
  isEligible,
}: UseDeployTutorialOptions): DeployTutorialState => {
  const [isVisible, setIsVisible] = useState(false)
  const [origin, setOrigin] = useState<TutorialPoint>()
  const [target, setTarget] = useState<TutorialPoint>()
  const [reducedMotion, setReducedMotion] = useState(false)
  const completionRecordedRef = useRef(false)
  const eligibilityRecordedRef = useRef(false)
  const cancelCompletionMechanismsRef = useRef<() => void>(() => {})

  const complete = useCallback(() => {
    if (completionRecordedRef.current) return
    completionRecordedRef.current = true
    cancelCompletionMechanismsRef.current()
    setIsVisible(false)
    try {
      window.localStorage.setItem(DEPLOY_TUTORIAL_STORAGE_KEY, 'complete')
    } catch {
      // The cue remains dismissible when storage is unavailable.
    }
    emitTutorialEvent('completed')
  }, [])

  useEffect(() => {
    if (!isEligible || hasCompletedTutorial()) {
      completionRecordedRef.current = true
      setIsVisible(false)
      return
    }
    completionRecordedRef.current = false
    if (!eligibilityRecordedRef.current) {
      eligibilityRecordedRef.current = true
      emitTutorialEvent('eligible')
    }

    const motionPreference = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    )
    let completionTimer: ReturnType<typeof setTimeout> | undefined
    let geometryFrame: number | undefined
    let attachedTarget: HTMLElement | undefined
    let hasEmittedShown = false
    let isCancelled = false
    let lastOrigin: TutorialPoint | undefined
    let lastTarget: TutorialPoint | undefined

    const clearCompletionTimer = () => {
      if (completionTimer !== undefined) {
        clearTimeout(completionTimer)
        completionTimer = undefined
      }
    }

    const attachTarget = (nextTarget: HTMLElement) => {
      if (attachedTarget === nextTarget) return
      attachedTarget?.removeEventListener('click', complete)
      attachedTarget = nextTarget
      attachedTarget.addEventListener('click', complete)
    }

    const cancelCompletionMechanisms = () => {
      clearCompletionTimer()
      if (geometryFrame !== undefined) {
        cancelAnimationFrame(geometryFrame)
        geometryFrame = undefined
      }
      attachedTarget?.removeEventListener('click', complete)
      attachedTarget = undefined
    }
    cancelCompletionMechanismsRef.current = cancelCompletionMechanisms

    const measure = () => {
      if (isCancelled || document.visibilityState === 'hidden') return false
      const previewElement = document.querySelector<HTMLElement>(
        '#preview-device-shell',
      )
      const deployElement =
        document.querySelector<HTMLElement>('#deploy-rocket-btn')

      if (!previewElement || !deployElement) {
        clearCompletionTimer()
        setIsVisible(false)
        if (hasEmittedShown) {
          isCancelled = true
          cancelCompletionMechanisms()
          return false
        }
        return true
      }

      const previewRect = previewElement.getBoundingClientRect()
      const deployRect = deployElement.getBoundingClientRect()

      if (!hasVisibleBounds(previewRect) || !hasVisibleBounds(deployRect)) {
        clearCompletionTimer()
        setIsVisible(false)
        if (hasEmittedShown) {
          isCancelled = true
          cancelCompletionMechanisms()
          return false
        }
        return true
      }

      attachTarget(deployElement)
      const nextOrigin = centerOf(previewRect)
      const nextTarget = centerOf(deployRect)
      if (lastOrigin?.x !== nextOrigin.x || lastOrigin.y !== nextOrigin.y) {
        lastOrigin = nextOrigin
        setOrigin(nextOrigin)
      }
      if (lastTarget?.x !== nextTarget.x || lastTarget.y !== nextTarget.y) {
        lastTarget = nextTarget
        setTarget(nextTarget)
      }
      setReducedMotion(motionPreference.matches)
      setIsVisible(true)

      if (!hasEmittedShown) {
        hasEmittedShown = true
        emitTutorialEvent('shown')
      }
      if (completionTimer === undefined) {
        completionTimer = setTimeout(
          complete,
          motionPreference.matches ? 1_800 : 2_600,
        )
      }
      return true
    }

    const watchGeometry = () => {
      geometryFrame = undefined
      if (measure()) geometryFrame = requestAnimationFrame(watchGeometry)
    }

    const handleMotionPreferenceChange = () => measure()
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        isCancelled = true
        cancelCompletionMechanisms()
        setIsVisible(false)
      }
    }

    measure()
    geometryFrame = requestAnimationFrame(watchGeometry)
    window.addEventListener('resize', measure)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    motionPreference.addEventListener('change', handleMotionPreferenceChange)

    return () => {
      cancelCompletionMechanisms()
      cancelCompletionMechanismsRef.current = () => {}
      window.removeEventListener('resize', measure)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      motionPreference.removeEventListener(
        'change',
        handleMotionPreferenceChange,
      )
    }
  }, [complete, isEligible])

  return { isVisible, origin, target, reducedMotion, complete }
}
