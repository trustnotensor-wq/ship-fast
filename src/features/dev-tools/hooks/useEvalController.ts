import { useCallback, useRef, useState } from 'react'

import type { Id } from '../../../../convex/_generated/dataModel'
import {
  createAnonymousOwnerSecret,
  persistAnonymousOwnerSecret,
} from '@/features/session/services/anonymous-owner-secret'
import {
  buildCreateSessionPayload,
  createAnonymousClientId,
  createSessionWorkspaceKey,
} from '@/features/session/services/session-create-payload'
import { createSessionFromHttp } from '@/features/session/services/launch-session'
import { useGenerationView } from '@/features/session/hooks/useGenerationView'

export type EvalSlot = {
  prompt: string
  category: string
  sessionId: Id<'sessions'> | null
  status: 'idle' | 'queued' | 'creating' | 'generating' | 'done' | 'error'
  error?: string
  startedAt?: number
  completedAt?: number
}

type EvalPrompt = {
  kind: string
  prompt: string
}

const CONCURRENCY = 3

export const useEvalController = (prompts: EvalPrompt[]) => {
  const [slots, setSlots] = useState<EvalSlot[]>(() =>
    prompts.map((p) => ({
      prompt: p.prompt,
      category: p.kind,
      sessionId: null,
      status: 'idle',
    })),
  )
  const [isRunning, setIsRunning] = useState(false)
  const queueRef = useRef<number[]>([])
  const activeRef = useRef(0)
  const slotsRef = useRef(slots)
  slotsRef.current = slots

  const updateSlot = useCallback((index: number, patch: Partial<EvalSlot>) => {
    setSlots((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], ...patch }
      return next
    })
  }, [])

  const runOne = useCallback(
    async (index: number) => {
      const slot = slotsRef.current[index]
      // queueRef is authoritative here. `drainQueue` starts immediately after
      // setSlots marks the batch queued, before React necessarily commits it.
      if (!slot) return

      updateSlot(index, { status: 'creating', startedAt: Date.now() })

      try {
        const anonymousClientId = createAnonymousClientId(window.localStorage)
        const secret = createAnonymousOwnerSecret()
        const workspace = createSessionWorkspaceKey()
        const payload = buildCreateSessionPayload({
          prompt: slot.prompt,
          preferredLanguage: 'en',
          makePrivate: true,
          anonymousOwnerSecret: secret,
          anonymousClientId,
          workspace,
        })
        const result = await createSessionFromHttp(payload)
        persistAnonymousOwnerSecret(
          window.localStorage,
          result.sessionId as Id<'sessions'>,
          secret,
        )
        updateSlot(index, {
          sessionId: result.sessionId as Id<'sessions'>,
          status: 'generating',
        })
      } catch (err) {
        updateSlot(index, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Unknown error',
          completedAt: Date.now(),
        })
      }
    },
    [updateSlot],
  )

  const drainQueue = useCallback(async () => {
    while (queueRef.current.length > 0 && activeRef.current < CONCURRENCY) {
      const nextIndex = queueRef.current.shift()!
      activeRef.current++
      void runOne(nextIndex).finally(() => {
        activeRef.current--
        void drainQueue()
      })
    }
    if (queueRef.current.length === 0 && activeRef.current === 0) {
      setIsRunning(false)
    }
  }, [runOne])

  const generateAll = useCallback(() => {
    if (isRunning) return
    setIsRunning(true)
    queueRef.current = prompts.map((_, i) => i)
    setSlots((prev) => prev.map((s) => ({ ...s, status: 'queued' as const })))
    void drainQueue()
  }, [isRunning, prompts, drainQueue])

  const generateCategory = useCallback(
    (category: string) => {
      if (isRunning) return
      setIsRunning(true)
      const indices = prompts
        .map((p, i) => (p.kind === category ? i : -1))
        .filter((i) => i >= 0)
      queueRef.current = indices
      setSlots((prev) =>
        prev.map((s, i) =>
          indices.includes(i) ? { ...s, status: 'queued' as const } : s,
        ),
      )
      void drainQueue()
    },
    [isRunning, prompts, drainQueue],
  )

  return { slots, isRunning, generateAll, generateCategory }
}

/** Hook to poll a single session's generation view for the eval gallery. */
export const useEvalSlotView = (sessionId: Id<'sessions'> | null) => {
  return useGenerationView(sessionId ? { lookup: sessionId } : 'skip')
}
