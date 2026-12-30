import { memo, useState } from 'react'
import { previewBridgeIdFor } from '@/features/generation/lib/preview-document-query'

import type { PreviewSelection } from '@/features/generation/components/genui/DirectPreview'
import type { InspectorSelection } from '@/features/editing/element-path'
import type { TextChange } from '@/features/editing/hooks/usePropResolver'
import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'
import {
  captureLogRocketException,
  trackLogRocketEvent,
} from '@/features/logrocket/client/logrocket-init'
import { PreviewErrorBoundary } from '@/features/dashboard/components/PreviewErrorBoundary'
import { SessionGeneratedPreview } from '@/features/dashboard/components/SessionGeneratedPreview'
import type {
  PreviewEditContext,
  PreviewScrollPosition,
} from '@/features/generation/components/GeneratedModulePreview'
import type { DashboardGenerationView } from './Dashboard'

interface PreviewSurfaceProps {
  effectivePreviewSource: string | null | undefined
  /** Surface identity (session/page/locale) — never the preview version. */
  previewIdentityKey: string
  homeModule?: DashboardGenerationView['homeModule'] | null
  clonePageNav: { isClone: boolean; currentUrl?: string | null }
  commerceConfig?: { status?: string } | null
  siteSpecJson?: string | null
  prompt: string
  selectedBrandLogo?: {
    name: string
    domain: string | null
    brandId: string | null
    icon: string | null
    logo: string | null
  } | null
  imageOverrides: Record<string, string>
  styleOverrides: Array<{
    classAnchor: string
    occurrenceIndex: number
    style: string
  }>
  textOverrides: Array<{
    beforeText: string
    afterText: string
    occurrenceIndex?: number
  }>
  isDark: boolean
  themeStyles: ThemeStyles | null
  deviceMode: 'desktop' | 'tablet' | 'mobile'
  editMode: boolean
  sessionId: string
  preferredLanguage: string
  activeSessionId: string
  resolvedSessionId?: string | undefined
  onPreviewSelect: (selection: PreviewSelection) => void
  onTextChange: (change: TextChange) => void
  onImageChange: (change: {
    oldSrc: string
    newSrc: string
    element: HTMLImageElement
    alt: string
  }) => void
  onElementActivate: (element: HTMLElement, rect: DOMRect) => void
  onCommitText: (commitEdit: () => void, cancelEdit: () => void) => void
  onSectionSelect: (selection: InspectorSelection | null) => void
  onPreviewReady: () => void
  onEditContextChange: (context: PreviewEditContext) => void
  /** Scroll reports from the visible frame only (never the staged candidate). */
  onPreviewScroll?: (position: PreviewScrollPosition) => void
  preferredRoute?: string
  mediaRevision?: number
  isPreviewRenderable: boolean
  /** See `DashboardProps.serverDocument`. */
  serverDocumentUrl?: string | null
  onCrashedSourceSet: (source: string | null) => void
  stagedCandidate?: {
    commerceConfig?: { status?: string } | null
    deviceMode: 'desktop' | 'tablet' | 'mobile'
    imageOverrides: Record<string, string>
    isDark: boolean
    key: string
    onCrashed: () => void
    onEditContextChange: (context: PreviewEditContext) => void
    onReady: () => void
    preferredRoute?: string
    prompt: string
    selectedBrandLogo?: PreviewSurfaceProps['selectedBrandLogo']
    siteSpecJson?: string | null
    source: string
    styleOverrides: PreviewSurfaceProps['styleOverrides']
    textOverrides: PreviewSurfaceProps['textOverrides']
    themeStyles: ThemeStyles | null
  }
}

export const PreviewSurface = memo(function PreviewSurface({
  effectivePreviewSource,
  previewIdentityKey,
  homeModule,
  clonePageNav,
  commerceConfig,
  siteSpecJson,
  prompt,
  selectedBrandLogo,
  imageOverrides,
  styleOverrides,
  textOverrides,
  isDark,
  themeStyles,
  deviceMode,
  editMode,
  sessionId,
  preferredLanguage,
  activeSessionId,
  resolvedSessionId,
  onPreviewSelect,
  onTextChange,
  onImageChange,
  onElementActivate,
  onCommitText,
  onSectionSelect,
  onPreviewReady,
  onEditContextChange,
  onPreviewScroll,
  preferredRoute,
  mediaRevision,
  isPreviewRenderable,
  serverDocumentUrl = null,
  onCrashedSourceSet,
  stagedCandidate,
}: PreviewSurfaceProps) {
  // The logo the frame first shows (none, while a server document waits for
  // the session) keeps its key, so that frame is adopted when the data
  // arrives; a later logo change remounts it as before.
  const logoKey = selectedBrandLogo?.logo ?? selectedBrandLogo?.icon ?? null
  const [firstLogoKey, setFirstLogoKey] = useState<string | null | undefined>(
    undefined,
  )
  if (effectivePreviewSource && firstLogoKey === undefined) {
    setFirstLogoKey(logoKey)
  }
  const frameLogoKey =
    firstLogoKey === undefined || logoKey === firstLogoKey
      ? 'first-logo'
      : (logoKey ?? 'default-logo')
  const awaitsServerDocument =
    serverDocumentUrl !== null && !effectivePreviewSource
  if (
    !awaitsServerDocument &&
    (!isPreviewRenderable || !effectivePreviewSource || !homeModule)
  ) {
    return null
  }
  // Empty only while the server document waits for the session.
  const previewSource = effectivePreviewSource ?? ''

  return (
    <>
      <PreviewErrorBoundary
        sourceKey={previewSource}
        onError={(error, info) => {
          onCrashedSourceSet(previewSource)
          captureLogRocketException(error, {
            tags: {
              sessionId: resolvedSessionId ?? sessionId,
              stage: 'preview_render',
              sourceLength: effectivePreviewSource?.length ?? 0,
            },
          })
          trackLogRocketEvent('preview_render_crash', {
            sessionId: resolvedSessionId ?? sessionId,
            componentStack: info.componentStack?.slice(0, 500) ?? '',
          })
        }}
        fallback={
          <div
            role="status"
            className="flex size-full items-center justify-center bg-background p-8 text-center text-sm text-muted-foreground"
          >
            Generating preview…
          </div>
        }
      >
        <SessionGeneratedPreview
          commerceMode={
            commerceConfig?.status === 'ready' ? 'hosted' : 'disabled'
          }
          key={`${previewIdentityKey}:${frameLogoKey}`}
          // The owner's main preview reports in-frame health (errors, failed
          // assets, blank/unstyled renders) to LogRocket and the logs.
          reportHealth
          source={previewSource}
          sourceUrl={
            clonePageNav.isClone ? (clonePageNav.currentUrl ?? null) : null
          }
          sessionId={activeSessionId}
          preferredLanguage={preferredLanguage}
          siteSpecJson={siteSpecJson ?? undefined}
          prompt={prompt}
          selectedBrandLogo={selectedBrandLogo}
          imageOverrides={imageOverrides}
          styleOverrides={styleOverrides}
          textOverrides={textOverrides}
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
          onEditContextChange={onEditContextChange}
          onPreviewScroll={onPreviewScroll}
          preferredRoute={preferredRoute}
          mediaRevision={mediaRevision}
          // The route's session id: the same before and after the session
          // resolves, and the one `/api/site-doc` builds with.
          bridgeId={previewBridgeIdFor(sessionId)}
          serverDocumentUrl={serverDocumentUrl}
        />
      </PreviewErrorBoundary>
      {stagedCandidate ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0"
          data-preview-edit-candidate="true"
          data-testid="preview-edit-candidate"
        >
          <PreviewErrorBoundary
            sourceKey={stagedCandidate.source}
            onError={stagedCandidate.onCrashed}
            fallback={null}
          >
            <SessionGeneratedPreview
              commerceMode={
                stagedCandidate.commerceConfig?.status === 'ready'
                  ? 'hosted'
                  : 'disabled'
              }
              key={stagedCandidate.key}
              source={stagedCandidate.source}
              sourceUrl={null}
              sessionId={activeSessionId}
              preferredLanguage={preferredLanguage}
              siteSpecJson={stagedCandidate.siteSpecJson ?? undefined}
              prompt={stagedCandidate.prompt}
              selectedBrandLogo={stagedCandidate.selectedBrandLogo}
              imageOverrides={stagedCandidate.imageOverrides}
              styleOverrides={stagedCandidate.styleOverrides}
              textOverrides={stagedCandidate.textOverrides}
              isDark={stagedCandidate.isDark}
              themeStyles={stagedCandidate.themeStyles}
              deviceMode={stagedCandidate.deviceMode}
              editMode={false}
              onPreviewSelect={() => undefined}
              onTextChange={() => undefined}
              onImageChange={() => undefined}
              onElementActivate={() => undefined}
              onCommitText={() => undefined}
              onSectionSelect={() => undefined}
              onPreviewReady={stagedCandidate.onReady}
              onPreviewFailed={() => stagedCandidate.onCrashed()}
              onEditContextChange={stagedCandidate.onEditContextChange}
              preferredRoute={stagedCandidate.preferredRoute}
            />
          </PreviewErrorBoundary>
        </div>
      ) : null}
    </>
  )
})
