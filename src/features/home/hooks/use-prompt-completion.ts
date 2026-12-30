/**
 * The prompt-completion decision hook.
 *
 * Replaces the old debounce entirely. On EVERY keystroke the on-device
 * model scores the raw prompt synchronously (tens of microseconds); when
 * the score clears the policy floor, an idle watcher fuses the score with
 * observed silence (Bayesian text-x-idle fusion) and flips `complete` the
 * moment the evidence says the user is done typing. There is no fixed
 * wait: confident prompts fire on the very next tick, ambiguous ones earn
 * a short pause, and junk never fires.
 *
 * Degraded mode: when the model cannot load at all (first visit offline,
 * blocked storage, ancient browser), the hook falls back to a conservative
 * idle heuristic so moderation and language detection keep running. That
 * path costs one draft at most per pause — the same behavior the product
 * shipped before the model existed — and disappears once the model loads.
 */

import { useEffect, useRef, useState } from 'react'

import {
  loadCompletionModel,
  type CompletionModelLoad,
} from '@/features/home/services/completion-model/store'
import { fuseWithIdle } from '@/features/home/services/completion-model/runtime'

/** How often the idle watcher re-checks the fused score. */
export const COMPLETION_IDLE_TICK_MS = 100
/** Degraded (no-model) fallback: minimum text length before arming. */
export const DEGRADED_COMPLETION_MIN_CHARS = 12
/** Degraded (no-model) fallback: silence required to fire. */
export const DEGRADED_COMPLETION_IDLE_MS = 600
/** Give-up cap shared with the model policy. */
const DEGRADED_COMPLETION_MAX_IDLE_MS = 8000

export type CompletionModelStatus = 'loading' | 'ready' | 'failed'

export interface PromptCompletionState {
  modelStatus: CompletionModelStatus
  /** Calibrated P(finished generation request | current text). */
  score: number
  /** Fire signal: treat the current prompt as the user's final text. */
  complete: boolean
}

export function usePromptCompletion(prompt: string): PromptCompletionState {
  const [load, setLoad] = useState<CompletionModelLoad | null>(null)
  const [score, setScore] = useState(0)
  const [complete, setComplete] = useState(false)
  const lastEditRef = useRef<number>(Date.now())

  // Eager load: starts on first mount, shared via a module-level singleton.
  useEffect(() => {
    let active = true
    void loadCompletionModel().then((result) => {
      if (active) setLoad(result)
    })
    return () => {
      active = false
    }
  }, [])

  const modelStatus: CompletionModelStatus =
    load === null ? 'loading' : load.status === 'ready' ? 'ready' : 'failed'
  const scorer = load?.status === 'ready' ? load.scorer : null

  // Decision engine. Re-runs on every prompt change (keystroke) and when the
  // model arrives; any previous watcher is torn down by the cleanup, so an
  // old verdict can never fire against new text.
  useEffect(() => {
    lastEditRef.current = Date.now()
    setComplete(false)

    if (scorer === null) {
      setScore(0)
      if (modelStatus !== 'failed') return
      // Degraded fallback: conservative idle heuristic (see module docs).
      if (prompt.trim().length < DEGRADED_COMPLETION_MIN_CHARS) return
      const timer = window.setInterval(() => {
        const idle = Date.now() - lastEditRef.current
        if (idle >= DEGRADED_COMPLETION_IDLE_MS) {
          setComplete(true)
          window.clearInterval(timer)
          return
        }
        if (idle > DEGRADED_COMPLETION_MAX_IDLE_MS) {
          window.clearInterval(timer)
        }
      }, COMPLETION_IDLE_TICK_MS)
      return () => window.clearInterval(timer)
    }

    const s = scorer.scoreText(prompt)
    setScore(s)
    const policy = scorer.policy
    if (prompt.trim() === '' || s < policy.floor) return
    // Confident enough to fire with no idle evidence at all.
    if (s >= policy.theta) {
      setComplete(true)
      return
    }
    const timer = window.setInterval(() => {
      const idle = Date.now() - lastEditRef.current
      if (idle > policy.maxIdleMs) {
        window.clearInterval(timer)
        return
      }
      if (fuseWithIdle(s, idle, policy.tauMs) >= policy.theta) {
        setComplete(true)
        window.clearInterval(timer)
      }
    }, COMPLETION_IDLE_TICK_MS)
    return () => window.clearInterval(timer)
  }, [prompt, scorer, modelStatus])

  return { modelStatus, score, complete }
}
