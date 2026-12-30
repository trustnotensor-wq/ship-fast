type PreviewSourceInput = {
  html?: string
  homeModuleSource?: string
}

const isRenderFailureHtml = (html: string): boolean =>
  /Failed to render:/i.test(html)

const usable = (source: string | undefined): string | undefined => {
  const trimmed = source?.trim()
  return trimmed ? source : undefined
}

export const selectGenerationPreviewSource = ({
  html,
  homeModuleSource,
}: PreviewSourceInput): string | undefined => {
  const renderedHtml = usable(html)
  const runtimeSource = usable(homeModuleSource)

  if (renderedHtml && !isRenderFailureHtml(renderedHtml)) return renderedHtml
  return runtimeSource ?? renderedHtml
}
