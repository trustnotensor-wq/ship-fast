import { Crown, Download, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useMutation, useQuery } from 'convex/react'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../../../convex/_generated/api'
import { useIsAdmin, useOptionalAuth } from '@/shared/auth/use-optional-auth'

import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'
import { isPaidFeatureRejection } from '@/features/billing/lib/entitlement-error'
import { readJsonOrThrow } from '@/lib/safe-fetch'
import { useProgressTick } from '../hooks/use-progress-tick'
import { HtmlIcon, ReactIcon, NextIcon, LakebedIcon } from './ExportIcons'

type ExportTarget = {
  target: 'html' | 'react' | 'next' | 'lakebed' | 'convex'
  label: string
  ready: boolean
  status: string
  requiresPayment: boolean
  fileCount: number | null
  artifactReady?: boolean
  artifactStatus?: string
  artifactError?: string
  // Real, event-driven progress pushed by the build action as each actual
  // pipeline stage completes — never a simulated/timed value.
  artifactProgressStage?: string
  artifactProgressPercent?: number
  artifactProgressStartedAt?: number
  artifactProgressUpdatedAt?: number
  artifactProgressSampleCount?: number
  previewVersion?: number | null
  currentPreviewVersion?: number | null
  downloadUrl: string | null
}

type ExportPanelProps = {
  sessionId: string
  hideHeader?: boolean
  requiresPayment?: boolean
  onPaywallOpen?: () => void
}

function targetLabel(target: ExportTarget['target']): string {
  return target === 'html'
    ? 'HTML'
    : target === 'react'
      ? 'React'
      : target === 'next'
        ? 'Next.js'
        : target === 'lakebed'
          ? 'Lakebed'
          : 'Convex'
}

const exportTargetNames: Array<ExportTarget['target']> = [
  'html',
  'react',
  'next',
  'lakebed',
  'convex',
]

const loadingTargets: ExportTarget[] = exportTargetNames.map((target) => ({
  target,
  label: targetLabel(target),
  ready: false,
  status: 'loading',
  requiresPayment: false,
  fileCount: null,
  artifactReady: false,
  artifactStatus: 'loading',
  downloadUrl: null,
}))

export function artifactProgressPercent(target: ExportTarget) {
  // artifactStatus (exportArtifacts table) is the live source of truth for
  // an in-flight build. target.ready comes from the separate legacy
  // `exports` table, which can still say "ready" from the LAST successful
  // build while a fresh same-previewVersion rebuild is genuinely underway —
  // never let that stale flag force 100% over a real in-progress percent.
  if (
    target.artifactStatus === 'building' ||
    target.artifactStatus === 'queued'
  ) {
    return target.artifactProgressPercent ?? 0
  }
  if (target.artifactReady || target.ready) return 100
  return target.artifactProgressPercent ?? 0
}

function readOwnerSecret(sessionId: string): string | undefined {
  return typeof window === 'undefined'
    ? undefined
    : readAnonymousOwnerSecret(window.localStorage, sessionId)
}

function readDownloadFilename(response: Response, fallback: string): string {
  const disposition = response.headers.get('content-disposition') ?? ''
  const match = disposition.match(/filename="([^"]+)"/i)
  return match?.[1] ?? fallback
}

function isDownloadResult(value: unknown): value is { downloadUrl?: unknown } {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isArtifactInFlight(target: ExportTarget): boolean {
  return (
    !target.artifactReady &&
    (target.artifactStatus === 'queued' || target.artifactStatus === 'building')
  )
}

export function ExportPanel({
  sessionId,
  hideHeader,
  requiresPayment,
  onPaywallOpen,
}: ExportPanelProps) {
  const { getToken, isSignedIn } = useOptionalAuth()
  const isAdmin = useIsAdmin()
  const exportTargets = useQuery(api.sessions.getExportTargets, {
    lookup: sessionId,
  })
  const ensureExportArtifact = useMutation(
    api.sessions.ensureExportArtifactByLookup,
  )
  const [error, setError] = useState<string>()
  const [activeTarget, setActiveTarget] = useState<ExportTarget['target']>()
  const [waitingTarget, setWaitingTarget] = useState<ExportTarget['target']>()
  const [downloadingTarget, setDownloadingTarget] =
    useState<ExportTarget['target']>()
  const actionInFlightRef = useRef(false)

  const createAuthHeaders = async () => {
    const headers: Record<string, string> = {}
    const ownerSecret = readOwnerSecret(sessionId)
    if (ownerSecret) headers['x-ship-fast-owner-secret'] = ownerSecret

    if (isSignedIn) {
      const token = await getToken({ template: 'convex' })
      if (token) headers.Authorization = `Bearer ${token}`
    }

    return headers
  }

  const downloadFromUrl = async (
    downloadUrl: string,
    target: ExportTarget['target'],
  ) => {
    console.error('EXPORT downloadFromUrl START', {
      downloadUrl,
      target,
    })
    setDownloadingTarget(target)
    try {
      const response = await fetch(downloadUrl, {
        headers: await createAuthHeaders(),
      })
      const contentType = response.headers.get('content-type') ?? ''
      const disposition = response.headers.get('content-disposition') ?? ''
      const isAttachmentDownload = /attachment/i.test(disposition)
      console.error('EXPORT downloadFromUrl response:', {
        status: response.status,
        ok: response.ok,
        contentType,
        disposition,
        isAttachmentDownload,
      })
      if (
        !isAttachmentDownload &&
        isPaidFeatureRejection(undefined, undefined, response.status)
      ) {
        console.error('EXPORT downloadFromUrl: paywall rejection')
        onPaywallOpen?.()
        return
      }
      if (!isAttachmentDownload && contentType.includes('json')) {
        const data = await readJsonOrThrow<Record<string, unknown>>(
          response,
          'Download failed',
        )
        console.error(
          'EXPORT downloadFromUrl: JSON response (not attachment):',
          data,
        )
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : response.status === 202
              ? 'Export is still building.'
              : 'Download failed',
        )
      }
      if (!isAttachmentDownload && contentType.includes('text/html')) {
        console.error(
          'EXPORT downloadFromUrl: HTML response without attachment disposition',
        )
        throw new Error('Download failed')
      }
      if (!response.ok) {
        const message = await response.text()
        console.error(
          'EXPORT downloadFromUrl: not ok:',
          response.status,
          message,
        )
        throw new Error(message || 'Download failed')
      }

      const blob = await response.blob()
      console.error('EXPORT downloadFromUrl: blob created', {
        size: blob.size,
        type: blob.type,
      })
      const url = window.URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = readDownloadFilename(
        response,
        `ship-fast-${sessionId}-${target}.zip`,
      )
      document.body.append(anchor)
      try {
        anchor.click()
        console.error('EXPORT downloadFromUrl: anchor.click() done')
      } finally {
        anchor.remove()
        window.URL.revokeObjectURL(url)
      }
    } catch (downloadError) {
      console.error('EXPORT downloadFromUrl THREW:', downloadError)
      throw downloadError
    } finally {
      setDownloadingTarget(undefined)
    }
  }

  const createExport = async (target: ExportTarget['target']) => {
    console.error('EXPORT createExport START', { target })
    setError(undefined)
    setActiveTarget(target)
    try {
      const response = await fetch(`/api/sessions/${sessionId}/export`, {
        method: 'POST',
        headers: {
          ...(await createAuthHeaders()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ target }),
      })
      console.error('EXPORT createExport POST response:', {
        status: response.status,
        ok: response.ok,
      })
      const data = await readJsonOrThrow<Record<string, unknown>>(
        response,
        'Export failed',
      )
      console.error('EXPORT createExport POST data:', {
        hasDownloadUrl: typeof data.downloadUrl === 'string',
        downloadUrl: data.downloadUrl,
        status: data.status,
        keys: Object.keys(data),
      })
      if (isPaidFeatureRejection(undefined, data, response.status)) {
        console.error('EXPORT createExport: paywall rejection')
        onPaywallOpen?.()
        return {}
      }
      if (!response.ok)
        throw new Error(
          typeof data?.error === 'string' ? data.error : 'Export failed',
        )
      return isDownloadResult(data) ? data : {}
    } catch (exportError) {
      console.error('EXPORT createExport THREW:', exportError)
      if (isPaidFeatureRejection(exportError)) {
        onPaywallOpen?.()
        return {}
      }
      setError(
        exportError instanceof Error ? exportError.message : 'Export failed',
      )
      return {}
    } finally {
      setActiveTarget(undefined)
    }
  }

  /**
   * Downloads a ready export through a freshly minted signed grant.
   *
   * `targetConfig.downloadUrl` comes from the export record and is the
   * *unsigned* path, which the download route refuses. Minting immediately
   * before the download — rather than holding a grant from when the panel
   * rendered — also means the one-hour expiry is never spent sitting idle in an
   * open tab.
   */
  const downloadExport = async (targetConfig: ExportTarget) => {
    if (!targetConfig.downloadUrl || (targetConfig.requiresPayment && !isAdmin))
      return

    setError(undefined)
    try {
      const granted = await createExport(targetConfig.target)
      // `createExport` surfaces its own error; a missing URL here means it
      // already reported one, so do not overwrite it with a generic message.
      if (typeof granted.downloadUrl !== 'string') {
        const warnPayload = {
          target: targetConfig.target,
          resultKeys: Object.keys(granted),
          status: (granted as Record<string, unknown>).status,
        }
        console.warn(
          'EXPORT downloadExport: no downloadUrl from createExport',
          warnPayload,
        )
        // If createExport didn't already set an error (e.g. the response
        // was 200 but downloadUrl was stripped), surface a visible error
        // so the user knows something went wrong instead of silent failure.
        if (!error) {
          setError(
            `Export returned status "${(granted as Record<string, unknown>).status ?? 'unknown'}" but no download URL. Check server logs for EXPORT.`,
          )
        }
        return
      }
      await downloadFromUrl(granted.downloadUrl, targetConfig.target)
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : 'Download failed',
      )
    }
  }

  const runTargetAction = async (targetConfig: ExportTarget) => {
    if (actionInFlightRef.current) {
      console.error('EXPORT runTargetAction: already in flight, skipping')
      return
    }
    actionInFlightRef.current = true
    console.error('EXPORT runTargetAction START', {
      target: targetConfig.target,
      ready: targetConfig.ready,
      hasDownloadUrl: !!targetConfig.downloadUrl,
      artifactReady: targetConfig.artifactReady,
      requiresPayment: targetConfig.requiresPayment,
    })
    try {
      const needsArtifactBuild =
        !targetConfig.artifactReady && targetConfig.target !== 'html'
      if (needsArtifactBuild) {
        setWaitingTarget(targetConfig.target)
        setError(undefined)
        try {
          const result = await ensureExportArtifact({
            lookup: sessionId,
            target: targetConfig.target,
            anonymousOwnerSecret: readOwnerSecret(sessionId),
          })
          if (result?.status !== 'ready') {
            console.error(
              'EXPORT ensureExportArtifact not ready:',
              result?.status,
            )
            return
          }
          setWaitingTarget(undefined)
        } catch (ensureError) {
          setWaitingTarget(undefined)
          if (isPaidFeatureRejection(ensureError)) {
            onPaywallOpen?.()
            return
          }
          setError(
            ensureError instanceof Error
              ? ensureError.message
              : 'Export failed',
          )
          return
        }
      }
      if (targetConfig.requiresPayment && !isAdmin) {
        console.error('EXPORT requiresPayment, calling createExport only')
        await createExport(targetConfig.target)
        return
      }
      if (targetConfig.ready && targetConfig.downloadUrl) {
        console.error(
          'EXPORT export ready with downloadUrl, calling downloadExport',
        )
        await downloadExport(targetConfig)
        return
      }
      console.error('EXPORT not ready or no downloadUrl, calling createExport')
      const result = await createExport(targetConfig.target)
      console.error('EXPORT createExport returned:', {
        target: targetConfig.target,
        hasDownloadUrl: typeof result.downloadUrl === 'string',
        downloadUrl: result.downloadUrl,
        resultKeys: Object.keys(result),
      })
      if (typeof result.downloadUrl === 'string') {
        await downloadFromUrl(result.downloadUrl, targetConfig.target)
      } else {
        console.error('EXPORT no downloadUrl from createExport', {
          target: targetConfig.target,
          downloadUrl: result.downloadUrl,
        })
        if (!error) {
          setError(
            `Export returned no download URL (status: ${(result as Record<string, unknown>).status ?? 'unknown'}). Check server logs for EXPORT.`,
          )
        }
      }
    } finally {
      actionInFlightRef.current = false
    }
  }

  const hasResolvedTargets =
    exportTargets?.targets && exportTargets.targets.length > 0
  const visibleTargets = hasResolvedTargets
    ? exportTargets.targets
    : loadingTargets
  const hasActiveBuild = visibleTargets.some((item) => isArtifactInFlight(item))
  useProgressTick(hasActiveBuild)

  useEffect(() => {
    if (waitingTarget === undefined) return
    const item = visibleTargets.find(
      (target) => target.target === waitingTarget,
    )
    if (item === undefined) {
      setWaitingTarget(undefined)
      return
    }
    if (item.artifactReady) {
      setWaitingTarget(undefined)
      void runTargetAction(item)
      return
    }
    if (item.artifactStatus === 'failed' || item.status === 'stale') {
      setWaitingTarget(undefined)
    }
  }, [visibleTargets, waitingTarget])

  return (
    <div className="grid gap-1">
      {!hideHeader && (
        <div className="grid gap-1 px-1">
          <div className="flex items-center gap-2">
            <Download className="size-4 text-cyan-200" />
            <h2 className="m-0 text-sm font-semibold text-white">
              Project Export
            </h2>
          </div>
          <p className="m-0 text-xs leading-5 text-white/52">
            Ship this exact UI in the stack you need.
          </p>
        </div>
      )}

      <div className="grid gap-0.5">
        {visibleTargets.map((item) => {
          const Icon =
            item.target === 'html'
              ? HtmlIcon
              : item.target === 'react'
                ? ReactIcon
                : item.target === 'next'
                  ? NextIcon
                  : LakebedIcon
          const isBusy =
            activeTarget === item.target ||
            waitingTarget === item.target ||
            downloadingTarget === item.target
          const isBuildPending =
            !item.artifactReady &&
            (item.artifactStatus === 'queued' ||
              item.artifactStatus === 'building' ||
              item.artifactStatus === 'loading' ||
              item.artifactStatus === 'not_ready')
          const artifactInFlight = isArtifactInFlight(item)
          const progressPercent = artifactProgressPercent(item)
          const showProgress =
            artifactInFlight ||
            waitingTarget === item.target ||
            (activeTarget === item.target && isBuildPending)
          const progressBackground =
            showProgress && progressPercent > 0
              ? `linear-gradient(110deg, rgba(34, 211, 238, 0.16) 0%, rgba(34, 211, 238, 0.08) ${progressPercent}%, transparent ${progressPercent}%, transparent 100%)`
              : undefined
          const isBlocked = requiresPayment && !isAdmin

          return (
            <button
              className="group/export flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06] disabled:cursor-wait disabled:opacity-60"
              data-export-target={item.target}
              data-requires-payment={isBlocked ? 'true' : undefined}
              disabled={
                !hasResolvedTargets ||
                activeTarget !== undefined ||
                downloadingTarget !== undefined ||
                waitingTarget !== undefined
              }
              key={item.target}
              onClick={() =>
                isBlocked ? onPaywallOpen?.() : void runTargetAction(item)
              }
              style={{ backgroundImage: progressBackground }}
              type="button"
            >
              <span
                className="export-target-glyph grid size-5 shrink-0 place-items-center transition-colors group-hover/export:text-white"
                aria-hidden="true"
              >
                <Icon className="size-3.5" />
              </span>
              <span className="grid min-w-0 flex-1 gap-0">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-white">
                    {item.label}
                  </span>
                </span>
              </span>
              <span
                aria-hidden="true"
                className="export-target-action grid size-6 shrink-0 place-items-center rounded-md text-white/48 transition-colors group-hover/export:text-cyan-100"
                data-export-action={item.target}
              >
                {isBusy || artifactInFlight ? (
                  <LoaderCircle
                    className="size-3 animate-spin"
                    strokeWidth={1.8}
                  />
                ) : isBlocked ? (
                  <Crown className="size-3 text-amber-300" strokeWidth={2.2} />
                ) : item.status === 'stale' ? (
                  <TriangleAlert
                    className="size-3 text-amber-200"
                    strokeWidth={1.8}
                  />
                ) : (
                  <Download className="size-3" strokeWidth={1.8} />
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
