import type { Doc } from '../_generated/dataModel'

type PreviewArtifactFields = Pick<
  Doc<'previews'>,
  'compositionSpecJson' | 'generatedSource' | 'html'
>

export const editedPreviewArtifactFields = (
  preview: PreviewArtifactFields,
  generatedSource: string | undefined,
): PreviewArtifactFields => ({
  generatedSource: generatedSource ?? preview.generatedSource,
  html:
    preview.html === undefined ? undefined : (generatedSource ?? preview.html),
  compositionSpecJson: preview.compositionSpecJson,
})
