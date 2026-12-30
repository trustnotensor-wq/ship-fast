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
import {
  getCustomSystemPrompt,
  getPromptStyle,
  getWirePromptStyle,
} from '@/lib/home/prompt-style'
import { fetchRandomPrompts } from '@/features/playground/lib/random-prompt-client'

export type BatchSlot = {
  id: string
  prompt: string
  sessionId: Id<'sessions'> | null
  status: 'idle' | 'creating' | 'generating' | 'done' | 'error'
  error?: string
}

const BATCH_SIZE = 3

export const useBatchGeneration = () => {
  const [slots, setSlots] = useState<BatchSlot[]>([])
  const [isLaunching, setIsLaunching] = useState(false)
  const launchRef = useRef(false)

  const launch = useCallback(async () => {
    if (launchRef.current) return
    launchRef.current = true
    setIsLaunching(true)

    // 1. Fetch prompts
    let prompts: string[]
    try {
      const res = await fetchRandomPrompts(`count=${BATCH_SIZE}`)
      if (!res.ok) throw new Error('Failed to fetch prompts')
      const data = (await res.json()) as { prompts?: string[] }
      prompts = data.prompts ?? []
      if (prompts.length === 0) throw new Error('No prompts returned')
    } catch (err) {
      setIsLaunching(false)
      launchRef.current = false
      throw err
    }

    // 2. Init slots in creating state
    const initialSlots: BatchSlot[] = prompts.map((prompt, i) => ({
      id: `batch-${Date.now()}-${i}`,
      prompt,
      sessionId: null,
      status: 'creating',
    }))
    setSlots(initialSlots)

    // 3. Create sessions in parallel, update each slot independently
    // Snapshot the prompt-style once for the whole batch so all slots use
    // the same engine lane (the panel value can't change mid-batch).
    const promptStyle = getPromptStyle()
    const wirePromptStyle = getWirePromptStyle()
    const customSystemPrompt =
      promptStyle === 'custom' ? getCustomSystemPrompt() : undefined
    await Promise.allSettled(
      initialSlots.map(async (slot) => {
        try {
          const anonymousClientId = createAnonymousClientId(window.localStorage)
          const secret = createAnonymousOwnerSecret()
          const workspace = createSessionWorkspaceKey()
          const payload = buildCreateSessionPayload({
            prompt: slot.prompt,
            preferredLanguage: 'en',
            // Playground sessions are explicitly public so they render in the
            // gallery with working thumbnails. The preview-raw endpoint has no
            // auth context, so private sessions would show "Preview not found
            // or not public" instead of the generated site.
            makePrivate: false,
            anonymousOwnerSecret: secret,
            anonymousClientId,
            workspace,
            promptStyle: wirePromptStyle,
            customSystemPrompt,
          })
          const result = await createSessionFromHttp(payload)
          const sessionId = result.sessionId as Id<'sessions'>
          persistAnonymousOwnerSecret(window.localStorage, sessionId, secret)
          setSlots((prev) =>
            prev.map((s) =>
              s.id === slot.id ? { ...s, sessionId, status: 'generating' } : s,
            ),
          )
        } catch (err) {
          setSlots((prev) =>
            prev.map((s) =>
              s.id === slot.id
                ? {
                    ...s,
                    status: 'error',
                    error: err instanceof Error ? err.message : 'Unknown error',
                  }
                : s,
            ),
          )
        }
      }),
    )

    setIsLaunching(false)
    launchRef.current = false
  }, [])

  const reset = useCallback(() => {
    setSlots([])
  }, [])

  return { slots, isLaunching, launch, reset }
}
