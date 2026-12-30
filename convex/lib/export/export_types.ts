import type { Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'

export type ExportTarget = 'html' | 'react' | 'next' | 'lakebed' | 'convex'
export type ExportArtifactStatus = 'queued' | 'building' | 'ready' | 'failed'

export const exportTargets: ExportTarget[] = [
  'html',
  'react',
  'next',
  'lakebed',
  'convex',
]

export const exportArtifactBuildStallMs = 15 * 60 * 1000
export const stalledExportArtifactMessage =
  'Export build stalled before completion. Click to retry.'

export type ExportEntitlement =
  | {
      status: 'ready'
      requiresPayment: false
      entitlement: 'disabled_paywall' | 'subscription' | 'credits' | 'existing'
      remainingCredits?: number
    }
  | {
      status: 'payment_required'
      requiresPayment: true
      entitlement: 'anonymous' | 'payment_required'
      message: string
    }

export type CreateSessionExportInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  target: ExportTarget
}

export type OwnedExportDownloadInput = {
  sessionId: Id<'sessions'>
  target: ExportTarget
  anonymousOwnerSecret?: string
}

export type OwnedExportForGitHubPushInput = {
  sessionId: Id<'sessions'>
  target: ExportTarget
  anonymousOwnerSecret?: string
}

export type RecordGitHubExportRepositoryInput = {
  sessionId: Id<'sessions'>
  target: ExportTarget
  anonymousOwnerSecret?: string
  repoUrl: string
}

export type EnsureExportArtifactBuildInput = {
  sessionId: Id<'sessions'>
  target: ExportTarget
  anonymousOwnerSecret?: string
  buildExportArtifact: ExportArtifactBuildReference
  generatorRevision?: string
}

export type ExportArtifactBuildInput = {
  sessionId: Id<'sessions'>
  target: ExportTarget
  previewVersion: number
  locale?: string
  autoDeployPublic?: boolean
  generatorRevision?: string
}

export type ExportArtifactStalledInput = {
  sessionId: Id<'sessions'>
  target: ExportTarget
  previewVersion: number
  locale?: string
  buildStartedAt: number
}

export type ExportArtifactReadyInput = ExportArtifactBuildInput & {
  storageId: Id<'_storage'>
  filesStorageId?: Id<'_storage'>
  filename: string
  contentType: string
  fileCount: number
  byteLength: number
  hash: string
}

export type ExportArtifactFailureInput = ExportArtifactBuildInput & {
  errorMessage: string
}

export type ExportArtifactBuildReference = Parameters<
  MutationCtx['scheduler']['runAfter']
>[1]

export type ExportArtifactStalledReference = Parameters<
  MutationCtx['scheduler']['runAfter']
>[1]
