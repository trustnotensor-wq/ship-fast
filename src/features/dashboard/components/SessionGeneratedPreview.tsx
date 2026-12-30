import type { PreviewSelection } from '@/features/generation/components/genui/DirectPreview'
import type { InspectorSelection } from '@/features/editing/element-path'
import type { TextChange } from '@/features/editing/hooks/usePropResolver'
import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'
import {
  GeneratedModulePreview,
  type PreviewEditContext,
  type PreviewScrollPosition,
} from '@/features/generation/components/GeneratedModulePreview'
import type { CommerceRuntimeMode } from '@/features/commerce/contracts'

type BrandLogoSelection = {
  name: string
  domain: string | null
  brandId: string | null
  icon: string | null
  logo: string | null
}

export type SessionGeneratedPreviewProps = {
  commerceMode?: CommerceRuntimeMode
  source: string
  sourceUrl?: string | null
  sessionId?: string
  siteSpecJson?: string
  prompt?: string
  selectedBrandLogo?: BrandLogoSelection | null
  imageOverrides?: Record<string, string>
  styleOverrides?: Array<{
    classAnchor: string
    occurrenceIndex: number
    style: string
  }>
  textOverrides?: Array<{
    beforeText: string
    afterText: string
    occurrenceIndex?: number
  }>
  anonymousOwnerSecret?: string
  preferredLanguage?: string
  isDark?: boolean
  themeStyles?: ThemeStyles | null
  deviceMode?: 'desktop' | 'tablet' | 'mobile'
  onPreviewSelect?: (selection: PreviewSelection) => void
  editMode?: boolean
  onTextChange?: (change: TextChange) => void
  onImageChange?: (change: {
    oldSrc: string
    newSrc: string
    element: HTMLImageElement
    alt: string
  }) => void
  onElementActivate?: (element: HTMLElement, rect: DOMRect) => void
  onCommitText?: (commitEdit: () => void, cancelEdit: () => void) => void
  onSectionSelect?: (selection: InspectorSelection | null) => void
  onPreviewReady?: () => void
  onPreviewFailed?: (message: string) => void
  onEditContextChange?: (context: PreviewEditContext) => void
  onPreviewScroll?: (position: PreviewScrollPosition) => void
  preferredRoute?: string
  mediaRevision?: number
  bridgeId?: string
  serverDocumentUrl?: string | null
  /** Dashboard previews only (see `GeneratedModulePreview`). */
  reportHealth?: boolean
}

export const SessionGeneratedPreview = ({
  commerceMode = 'disabled',
  source,
  sourceUrl = null,
  sessionId,
  siteSpecJson,
  prompt,
  selectedBrandLogo,
  imageOverrides,
  anonymousOwnerSecret,
  preferredLanguage,
  isDark = true,
  themeStyles = null,
  deviceMode = 'desktop',
  onPreviewSelect,
  editMode = false,
  onTextChange,
  onImageChange,
  onElementActivate,
  onCommitText,
  onSectionSelect,
  onPreviewReady,
  onPreviewFailed,
  onEditContextChange,
  onPreviewScroll,
  preferredRoute,
  mediaRevision,
  bridgeId,
  serverDocumentUrl,
  reportHealth,
}: SessionGeneratedPreviewProps) => (
  <GeneratedModulePreview
    commerceMode={commerceMode}
    source={source}
    sourceUrl={sourceUrl}
    sessionId={sessionId}
    siteSpecJson={siteSpecJson}
    prompt={prompt}
    selectedBrandLogo={selectedBrandLogo}
    imageOverrides={imageOverrides}
    anonymousOwnerSecret={anonymousOwnerSecret}
    preferredLanguage={preferredLanguage}
    isDark={isDark}
    themeStyles={themeStyles}
    deviceMode={deviceMode}
    onPreviewSelect={onPreviewSelect}
    editMode={editMode}
    onTextChange={onTextChange}
    onImageChange={onImageChange}
    onElementActivate={onElementActivate}
    onCommitText={onCommitText}
    onSectionSelect={onSectionSelect}
    onPreviewReady={onPreviewReady}
    onPreviewFailed={onPreviewFailed}
    onEditContextChange={onEditContextChange}
    onPreviewScroll={onPreviewScroll}
    preferredRoute={preferredRoute}
    mediaRevision={mediaRevision}
    bridgeId={bridgeId}
    serverDocumentUrl={serverDocumentUrl}
    reportHealth={reportHealth}
  />
)
