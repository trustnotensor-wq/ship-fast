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
import {
  getCustomSystemPrompt,
  getPromptStyle,
  getWirePromptStyle,
} from '@/lib/home/prompt-style'

type EngineSlot = {
  sessionId: Id<'sessions'> | null
  status: 'idle' | 'creating' | 'generating' | 'done' | 'error'
  error?: string
}

const INITIAL_SLOT: EngineSlot = { sessionId: null, status: 'idle' }

export const usePlaygroundController = () => {
  const [prompt, setPrompt] = useState('')
  const [v1, setV1] = useState<EngineSlot>(INITIAL_SLOT)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submitRef = useRef(false)

  const v1View = useGenerationView(
    v1.sessionId ? { lookup: v1.sessionId } : 'skip',
  )

  const submit = useCallback(async (inputPrompt: string) => {
    const trimmed = inputPrompt.trim()
    if (!trimmed || submitRef.current) return
    submitRef.current = true
    setIsSubmitting(true)
    setV1({ ...INITIAL_SLOT, status: 'creating' })

    try {
      const anonymousClientId = createAnonymousClientId(window.localStorage)
      const secret = createAnonymousOwnerSecret()
      const workspace = createSessionWorkspaceKey()
      const promptStyle = getPromptStyle()
      const payload = buildCreateSessionPayload({
        prompt: trimmed,
        preferredLanguage: 'en',
        makePrivate: true,
        anonymousOwnerSecret: secret,
        anonymousClientId,
        workspace,
        promptStyle: getWirePromptStyle(),
        customSystemPrompt:
          promptStyle === 'custom' ? getCustomSystemPrompt() : undefined,
      })
      const result = await createSessionFromHttp(payload)
      persistAnonymousOwnerSecret(
        window.localStorage,
        result.sessionId as Id<'sessions'>,
        secret,
      )
      setV1({
        sessionId: result.sessionId as Id<'sessions'>,
        status: 'generating',
      })
    } catch (err) {
      setV1({
        sessionId: null,
        status: 'error',
        error: err instanceof Error ? err.message : 'Unknown error',
      })
    }

    submitRef.current = false
    setIsSubmitting(false)
  }, [])

  return {
    prompt,
    setPrompt,
    isSubmitting,
    submit,
    v1: { ...v1, view: v1View },
  }
}
