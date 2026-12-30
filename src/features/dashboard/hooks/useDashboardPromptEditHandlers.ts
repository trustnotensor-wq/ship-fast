import { useCallback, type RefObject } from 'react'

import {
  buildInspectorSelection,
  type InspectorSelection,
} from '@/features/editing/element-path'
import { resolveAiEditSelection } from '@/features/editing/selected-element-context'
import type { SubmitPreviewPromptEdit } from '@/features/dashboard/hooks/usePreviewPromptEdit'
import type { PreviewEditContext } from '@/features/generation/components/GeneratedModulePreview'

type Options = {
  activePreviewPage: string
  basePreviewVersion: number
  getPreviewScrollElement: () => Element | null
  inspectorSelection: InspectorSelection | null
  previewEditContext?: PreviewEditContext
  resolvedSessionId?: string
  savedPreviewScrollRef: RefObject<number | null>
  submit: (input: SubmitPreviewPromptEdit) => Promise<void>
  toolbarActiveElement: HTMLElement | null
}

const resolveSectionSelection = ({
  activeElement,
  inspectorSelection,
  previewRoot,
}: {
  activeElement: HTMLElement | null
  inspectorSelection: InspectorSelection | null
  previewRoot: HTMLElement | null
}) => {
  if (inspectorSelection) return inspectorSelection
  if (!activeElement || !previewRoot || !previewRoot.contains(activeElement)) {
    return null
  }
  return buildInspectorSelection(previewRoot, activeElement)
}

export const useDashboardPromptEditHandlers = ({
  activePreviewPage,
  basePreviewVersion,
  getPreviewScrollElement,
  inspectorSelection,
  previewEditContext,
  resolvedSessionId,
  savedPreviewScrollRef,
  submit,
  toolbarActiveElement,
}: Options) => {
  const saveScrollPosition = useCallback(() => {
    const previewScrollElement = getPreviewScrollElement()
    if (previewScrollElement) {
      savedPreviewScrollRef.current = previewScrollElement.scrollTop
    }
  }, [getPreviewScrollElement, savedPreviewScrollRef])

  const siteContext = useCallback(
    (scope: 'selection' | 'site', previewRoot: HTMLElement | null) => {
      const previewRect = previewRoot?.getBoundingClientRect()
      return {
        // The page module on screen wins: the iframe's own route is a hash
        // inside one document and reads "/" on every generated subpage.
        activeRoute:
          activePreviewPage !== '/'
            ? activePreviewPage
            : previewEditContext?.activeRoute &&
                previewEditContext.activeRoute !== '/'
              ? previewEditContext.activeRoute
              : activePreviewPage,
        basePreviewVersion,
        scope,
        viewportHtml: previewEditContext?.viewportHtml ?? '',
        viewport: previewEditContext?.viewport ?? {
          width: Math.round(previewRect?.width ?? 0),
          height: Math.round(previewRect?.height ?? 0),
        },
      }
    },
    [activePreviewPage, basePreviewVersion, previewEditContext],
  )

  const handleSectionEditSubmit = useCallback(
    async (prompt: string) => {
      if (!resolvedSessionId) return
      const root = document.querySelector('.genui-preview')
      const previewRoot = root instanceof HTMLElement ? root : null
      const selection = resolveSectionSelection({
        activeElement: toolbarActiveElement,
        inspectorSelection,
        previewRoot,
      })
      if (!selection) return
      saveScrollPosition()
      await submit({
        instruction: prompt,
        selection,
        siteContext: siteContext('selection', previewRoot),
      })
    },
    [
      inspectorSelection,
      resolvedSessionId,
      saveScrollPosition,
      siteContext,
      submit,
      toolbarActiveElement,
    ],
  )

  const handleAiEditSubmit = useCallback(
    async (message: { text: string }) => {
      if (!resolvedSessionId || !message.text.trim()) return
      const root = document.querySelector('.genui-preview')
      const previewRoot = root instanceof HTMLElement ? root : null
      const selection = resolveAiEditSelection({
        inspectorSelection,
        previewRoot,
      })
      saveScrollPosition()
      await submit({
        instruction: message.text,
        ...(inspectorSelection !== null && selection ? { selection } : {}),
        siteContext: siteContext(selection ? 'selection' : 'site', previewRoot),
      })
    },
    [
      inspectorSelection,
      resolvedSessionId,
      saveScrollPosition,
      siteContext,
      submit,
    ],
  )

  return { handleAiEditSubmit, handleSectionEditSubmit }
}
