'use client'

import { useNavigate } from '@tanstack/react-router'
import { useCallback, useRef, useState } from 'react'

import { usePromptLanguage } from '@/features/home/hooks/usePromptLanguage'
import { normalizePromptDraft } from '@/features/home/services/home-prompts'
import { rememberGenerationLaunchHandoff } from '@/features/session/services/generation-launch-handoff'
import {
  classifyLaunchError,
  launchSession,
  type LaunchErrorAction,
  type RunSubmitOptions,
  waitForMinimumLaunchFeedback,
} from '@/features/session/services/launch-session'
import { AppError } from '@/shared/errors/app-error'
import { MAX_PROMPT_LENGTH } from '@/lib/home/constants'
import { isSubmittablePrompt } from '@/lib/home/prompt-admission'

/**
 * What a launch attempt did, handed back to the caller.
 *
 * The controller keeps the message in state for the siderail's own error line,
 * but a caller with no such line — the shell's Random launcher, for one — would
 * otherwise see a rejected launch resolve exactly like a successful one and
 * show the user nothing at all.
 */
export type SiderailLaunchOutcome =
  | { ok: true }
  | {
      ok: false
      /** Undefined when the call was ignored (empty prompt, already in flight). */
      message: string | undefined
      action: LaunchErrorAction | undefined
    }

export type UseSiderailNewThreadControllerResult = {
  prompt: string
  setPrompt: (value: string) => void
  /** From `usePromptLanguage` — same source of truth as the homepage. */
  preferredLanguage: string
  languageOptions: ReadonlyArray<readonly [string, string]>
  allLanguageOptions: ReadonlyArray<readonly [string, string]>
  languageRowVisible: boolean
  selectLanguage: (code: string) => void
  canSubmit: boolean
  isSubmitting: boolean
  errorMessage: string | undefined
  errorAction: LaunchErrorAction | undefined
  submitPrompt: (opts?: RunSubmitOptions) => Promise<SiderailLaunchOutcome>
}

/**
 * Controller for the dashboard siderail "new thread" mode.
 *
 * Reuses the same `usePromptLanguage` hook and `launchSession` function as the
 * homepage so language detection, session creation, and navigation behaviour
 * stay in sync — change one, change both.
 */
export const useSiderailNewThreadController =
  (): UseSiderailNewThreadControllerResult => {
    const navigate = useNavigate()
    const [prompt, setPromptState] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [errorMessage, setErrorMessage] = useState<string | undefined>()
    const [errorAction, setErrorAction] = useState<
      LaunchErrorAction | undefined
    >()
    const submitInFlightRef = useRef(false)

    const language = usePromptLanguage(prompt)
    const {
      preferredLanguage,
      languageOptions,
      allLanguageOptions,
      languageRowVisible,
    } = language

    const setPrompt = useCallback((value: string) => {
      setPromptState(value)
    }, [])

    const normalizedPrompt = normalizePromptDraft(prompt)
    const canSubmit = isSubmittablePrompt(normalizedPrompt) && !isSubmitting

    const submitPrompt = useCallback(
      async (opts?: RunSubmitOptions): Promise<SiderailLaunchOutcome> => {
        const runtimePrompt = normalizePromptDraft(opts?.prompt ?? prompt)
        if (
          runtimePrompt.length === 0 ||
          isSubmitting ||
          submitInFlightRef.current
        ) {
          return { ok: false, message: undefined, action: undefined }
        }
        if (language.classification?.coherent === false) {
          const message =
            'Your prompt looks like random text. Please describe a website you want to build.'
          setErrorAction(undefined)
          setErrorMessage(message)
          return { ok: false, message, action: undefined }
        }
        if (runtimePrompt.length > MAX_PROMPT_LENGTH) {
          const message = `Prompt is too long (${runtimePrompt.length} chars). Please keep it under ${MAX_PROMPT_LENGTH} characters.`
          setErrorAction(undefined)
          setErrorMessage(message)
          return { ok: false, message, action: undefined }
        }

        submitInFlightRef.current = true
        const startedAt = Date.now()
        setErrorMessage(undefined)
        setErrorAction(undefined)
        setIsSubmitting(true)

        try {
          await launchSession({
            prompt,
            preferredLanguage,
            opts,
            navigate: async (sessionId) => {
              rememberGenerationLaunchHandoff(
                window.sessionStorage,
                sessionId,
                runtimePrompt,
              )
              await navigate({
                to: '/generate/$sessionId/$',
                params: { sessionId },
              })
            },
          })
          submitInFlightRef.current = false
          setIsSubmitting(false)
          return { ok: true }
        } catch (error) {
          await waitForMinimumLaunchFeedback(startedAt)
          submitInFlightRef.current = false
          const { message, action } = classifyLaunchError(error)
          setErrorMessage(message)
          setErrorAction(action)
          setIsSubmitting(false)
          // Re-throw non-public errors so callers can observe unexpected
          // failures (e.g. for logging). Public admission errors are already
          // surfaced via errorMessage/errorAction.
          if (!(error instanceof AppError)) throw error
          return { ok: false, message, action }
        }
      },
      [
        prompt,
        preferredLanguage,
        isSubmitting,
        language.classification,
        navigate,
      ],
    )

    return {
      prompt,
      setPrompt,
      preferredLanguage,
      languageOptions,
      allLanguageOptions,
      languageRowVisible,
      selectLanguage: language.selectLanguage,
      canSubmit,
      isSubmitting,
      errorMessage,
      errorAction,
      submitPrompt,
    }
  }
