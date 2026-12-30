import type { InspectorSelection } from '@/features/editing/element-path'

type TextNormalizer = (value: string) => string
type ContextLabelBuilder = (selection: InspectorSelection) => string
type AiEditSelectionResolver = (input: {
  inspectorSelection: InspectorSelection | null
  previewRoot: HTMLElement | null
}) => InspectorSelection | null

const normalizeContextText: TextNormalizer = (value) =>
  value.trim().replace(/\s+/g, ' ')

const truncateContextText: TextNormalizer = (value) =>
  value.length > 72 ? `${value.slice(0, 71).trimEnd()}…` : value

export const getSelectedElementContextLabel: ContextLabelBuilder = (
  selection,
) =>
  [
    selection.tag.toLowerCase(),
    truncateContextText(
      normalizeContextText(selection.textContent) ||
        normalizeContextText(selection.pageLabel ?? ''),
    ),
  ]
    .filter(Boolean)
    .join(' · ')

export const resolveAiEditSelection: AiEditSelectionResolver = ({
  inspectorSelection,
}) => inspectorSelection
