import { useCallback, useEffect, useState } from 'react'
import { usePlaygroundController } from '@/features/playground/hooks/usePlaygroundController'
import { selectGenerationPreviewSource } from '@/features/playground/utils/preview-source'
import { getRandomPrompt } from '@/features/shared/random-prompts'
import { useFeedbackForm, type FeedbackEntry } from './useFeedbackForm'

export const useFeedbackPage = () => {
  const controller = usePlaygroundController()
  const feedback = useFeedbackForm()
  const [localPrompt, setLocalPrompt] = useState('')
  const [selectedEntry, setSelectedEntry] = useState<FeedbackEntry | null>(null)

  useEffect(() => {
    void feedback.loadEntries()
  }, [feedback.loadEntries])

  const handleSubmit = useCallback(() => {
    const trimmed = localPrompt.trim()
    if (!trimmed) return
    setSelectedEntry(null)
    controller.setPrompt(trimmed)
    void controller.submit(trimmed)
  }, [localPrompt, controller])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        handleSubmit()
      }
    },
    [handleSubmit],
  )

  const handleRandom = useCallback(() => {
    const { prompt } = getRandomPrompt()
    setSelectedEntry(null)
    setLocalPrompt(prompt)
    controller.setPrompt(prompt)
    void controller.submit(prompt)
  }, [controller])

  const handleReset = useCallback(() => {
    setLocalPrompt('')
    controller.setPrompt('')
    feedback.setRating(null)
    feedback.setRationale('')
    window.location.reload()
  }, [controller, feedback])

  const view = controller.v1.view
  const generatedPreviewSource =
    selectGenerationPreviewSource({
      html: view?.latestPreview?.html,
      homeModuleSource: view?.homeModule?.source,
    }) ?? ''
  const generatedSiteSpecJson =
    view?.latestPreview?.siteSpecJson ?? view?.siteSpec?.specJson
  const generatedSessionStatus = view?.session?.status ?? controller.v1.status
  const isGenerating =
    controller.isSubmitting ||
    generatedSessionStatus === 'creating' ||
    generatedSessionStatus === 'generating' ||
    generatedSessionStatus === 'streaming' ||
    generatedSessionStatus === 'queued' ||
    generatedSessionStatus === 'validating'
  const previewSource = selectedEntry?.previewHtml ?? generatedPreviewSource
  const siteSpecJson = selectedEntry ? undefined : generatedSiteSpecJson
  const sessionId = selectedEntry?.sessionId ?? controller.v1.sessionId
  const prompt = selectedEntry?.prompt ?? controller.prompt
  const sessionStatus = selectedEntry ? 'preview_ready' : generatedSessionStatus
  const isReady = sessionStatus === 'preview_ready' && !!previewSource

  const handleOpenEntry = useCallback(
    (entry: FeedbackEntry) => {
      if (
        isGenerating ||
        feedback.isSaving ||
        !entry.prompt.trim() ||
        !entry.sessionId.trim() ||
        !entry.previewHtml.trim()
      ) {
        return
      }
      setSelectedEntry(entry)
      setLocalPrompt(entry.prompt)
      controller.setPrompt(entry.prompt)
      feedback.setRating(null)
      feedback.setRationale('')
    },
    [controller, feedback, isGenerating],
  )

  const handleSaveFeedback = useCallback(() => {
    if (!sessionId || !previewSource) return
    void feedback.submitFeedback(prompt, sessionId, previewSource)
  }, [feedback, prompt, previewSource, sessionId])

  return {
    localPrompt,
    setLocalPrompt,
    handleSubmit,
    handleRandom,
    handleKeyDown,
    handleReset,
    handleOpenEntry,
    isGenerating,
    isReady,
    previewSource,
    siteSpecJson,
    sessionId,
    prompt,
    sessionStatus,
    controller,
    feedback,
    selectedEntry,
    handleSaveFeedback,
  }
}
