import {
  Crown,
  ExternalLink,
  Github,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react'
import { useMutation, useQuery } from 'convex/react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../../../convex/_generated/api'
import {
  useIsAdmin,
  useOptionalAuth,
  useOptionalClerk,
} from '@/shared/auth/use-optional-auth'
import { isClerkClientEnabled } from '@/shared/auth/clerk-runtime'
import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'
import { createAnonymousClientId } from '@/features/session/services/session-create-payload'
import { isPaidFeatureRejection } from '@/features/billing/lib/entitlement-error'
import { readJsonOrThrow } from '@/lib/safe-fetch'
import { useProgressTick } from '@/features/exports/hooks/use-progress-tick'
import { ownerSecretHeaders } from '@/shared/http/owner-secret'
import {
  HtmlIcon,
  ReactIcon,
  NextIcon,
  LakebedIcon,
} from '@/features/exports/components/ExportIcons'

type GitHubTarget = {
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
  previewVersion?: number | null
  currentPreviewVersion?: number | null
  githubUrl?: string | null
  githubRepoUrl?: string | null
}

type ExportTargetResponse = GitHubTarget | { target: string }

type GitHubPanelProps = {
  sessionId: string
  hideHeader?: boolean
  requiresPayment?: boolean
  onPaywallOpen?: () => void
}

const GITHUB_PENDING_PUSH_KEY = 'ship-fast:github-pending-push'
const githubTargets: Array<GitHubTarget['target']> = [
  'html',
  'react',
  'next',
  'lakebed',
  'convex',
]

function targetLabel(target: GitHubTarget['target']): string {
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

const loadingTargets: GitHubTarget[] = githubTargets.map((target) => ({
  target,
  label: targetLabel(target),
  ready: false,
  status: 'loading',
  requiresPayment: false,
  fileCount: null,
  artifactReady: false,
  artifactStatus: 'loading',
}))

export function artifactProgressPercent(target: GitHubTarget) {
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

function isGitHubTarget(target: ExportTargetResponse): target is GitHubTarget {
  return (
    target.target === 'html' ||
    target.target === 'react' ||
    target.target === 'next' ||
    target.target === 'lakebed' ||
    target.target === 'convex'
  )
}

function readOwnerSecret(sessionId: string): string | undefined {
  return typeof window === 'undefined'
    ? undefined
    : readAnonymousOwnerSecret(window.localStorage, sessionId)
}

function readAnonymousClientId(): string | undefined {
  return typeof window === 'undefined'
    ? undefined
    : createAnonymousClientId(window.localStorage)
}

function isPendingPushRecord(
  value: unknown,
): value is { sessionId?: unknown; target?: unknown } {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function pendingPushPayload(
  sessionId: string,
  target: GitHubTarget['target'],
): string {
  return JSON.stringify({ sessionId, target })
}

function storePendingPush(
  sessionId: string,
  target: GitHubTarget['target'],
): void {
  if (typeof window === 'undefined') return
  window.sessionStorage.setItem(
    GITHUB_PENDING_PUSH_KEY,
    pendingPushPayload(sessionId, target),
  )
}

function consumePendingPush(sessionId: string): GitHubTarget['target'] | null {
  if (typeof window === 'undefined') return null
  const raw = window.sessionStorage.getItem(GITHUB_PENDING_PUSH_KEY)
  if (!raw) return null

  try {
    const parsed = JSON.parse(raw)
    if (!isPendingPushRecord(parsed)) {
      window.sessionStorage.removeItem(GITHUB_PENDING_PUSH_KEY)
      return null
    }
    const pendingSessionId = parsed.sessionId
    const target = parsed.target
    const supportedTarget =
      target === 'html' ||
      target === 'react' ||
      target === 'next' ||
      target === 'lakebed' ||
      target === 'convex'
    if (typeof pendingSessionId !== 'string' || !supportedTarget) {
      window.sessionStorage.removeItem(GITHUB_PENDING_PUSH_KEY)
      return null
    }
    if (pendingSessionId !== sessionId) {
      return null
    }
    window.sessionStorage.removeItem(GITHUB_PENDING_PUSH_KEY)
    return target
  } catch {
    window.sessionStorage.removeItem(GITHUB_PENDING_PUSH_KEY)
    return null
  }
}

export function GitHubPanel({
  sessionId,
  hideHeader,
  requiresPayment,
  onPaywallOpen,
}: GitHubPanelProps) {
  const auth = useOptionalAuth()
  const clerk = useOptionalClerk()
  const isAdmin = useIsAdmin()
  const exportTargets = useQuery(api.sessions.getExportTargets, {
    lookup: sessionId,
  })
  const ensureExportArtifact = useMutation(
    api.sessions.ensureExportArtifactByLookup,
  )
  const [activeTarget, setActiveTarget] = useState<GitHubTarget['target']>()
  const [pendingRetryTarget, setPendingRetryTarget] = useState<
    GitHubTarget['target'] | null
  >(null)
  const [, setError] = useState<string>()
  const [waitingTarget, setWaitingTarget] = useState<GitHubTarget['target']>()
  const pushInFlightRef = useRef(false)
  const pendingRepoWindowRef = useRef<Window | null>(null)
  const [repoUrlsByTarget, setRepoUrlsByTarget] = useState(() => ({
    html: '',
    react: '',
    next: '',
    lakebed: '',
    convex: '',
  }))

  useEffect(() => {
    setPendingRetryTarget(consumePendingPush(sessionId))
  }, [sessionId])

  const visibleTargets = useMemo(
    () =>
      exportTargets?.targets && exportTargets.targets.length > 0
        ? exportTargets.targets.filter(isGitHubTarget)
        : loadingTargets,
    [exportTargets?.targets],
  )
  const hasActiveBuild = visibleTargets.some(
    (item) =>
      !item.artifactReady &&
      (item.artifactStatus === 'queued' || item.artifactStatus === 'building'),
  )
  useProgressTick(hasActiveBuild)

  const startGitHubConnection = async (
    target: GitHubTarget['target'],
    appToken?: string,
  ) => {
    if (isClerkClientEnabled() && !isAdmin && !auth.isSignedIn) {
      clerk.openSignIn?.()
      return
    }

    const token = appToken ?? (await auth.getToken({ template: 'convex' }))
    if (!token && isClerkClientEnabled() && !isAdmin)
      throw new Error('Sign in before connecting GitHub.')

    const response = await fetch('/api/github/connect/start', {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionId,
        target,
        returnTo: typeof window === 'undefined' ? '/' : window.location.href,
        anonymousClientId: readAnonymousClientId(),
      }),
    })
    const data = await readJsonOrThrow<Record<string, unknown>>(
      response,
      'Unable to start GitHub connection.',
    )
    if (!response.ok) {
      throw new Error(
        typeof data.error === 'string'
          ? data.error
          : 'Unable to start GitHub connection.',
      )
    }
    if (typeof data.url !== 'string' || !data.url.trim()) {
      throw new Error('Unable to start GitHub connection.')
    }

    storePendingPush(sessionId, target)
    window.location.assign(data.url)
  }

  const createExportForGitHub = async (
    target: GitHubTarget['target'],
    appToken: string,
    anonymousOwnerSecret: string | undefined,
  ) => {
    const response = await fetch(`/api/sessions/${sessionId}/export`, {
      method: 'POST',
      headers: {
        ...(appToken ? { Authorization: `Bearer ${appToken}` } : {}),
        ...ownerSecretHeaders(anonymousOwnerSecret),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ target }),
    })
    const data = await readJsonOrThrow<Record<string, unknown>>(
      response,
      'Export failed',
    )
    if (isPaidFeatureRejection(undefined, data, response.status)) {
      throw new Error('PAYMENT_REQUIRED')
    }
    if (!response.ok)
      throw new Error(
        typeof data?.error === 'string' ? data.error : 'Export failed',
      )
  }

  const pushTarget = async (targetConfig: GitHubTarget) => {
    if (pushInFlightRef.current) return
    pushInFlightRef.current = true

    // Popup blockers kill window.open() fired after awaits or without a
    // gesture, so open the window inside the click gesture and navigate it
    // once we have the URL. A ref keeps it alive across the useEffect retry.
    if (!pendingRepoWindowRef.current || pendingRepoWindowRef.current.closed) {
      pendingRepoWindowRef.current = window.open('', '_blank')
    }
    const pendingWindow = pendingRepoWindowRef.current
    const closePendingWindow = () => {
      try {
        pendingRepoWindowRef.current?.close()
      } catch {}
      pendingRepoWindowRef.current = null
    }

    try {
      setError(undefined)

      const existingRepoUrl =
        targetConfig.githubUrl ??
        targetConfig.githubRepoUrl ??
        repoUrlsByTarget[targetConfig.target]
      if (existingRepoUrl) {
        if (pendingWindow) {
          pendingWindow.opener = null
          pendingWindow.location.href = existingRepoUrl
        } else {
          window.open(existingRepoUrl, '_blank', 'noopener,noreferrer')
        }
        return
      }

      if (isClerkClientEnabled() && !isAdmin && !auth.isSignedIn) {
        closePendingWindow()
        clerk.openSignIn?.()
        setError('Sign in before pushing to GitHub.')
        return
      }

      if (!targetConfig.artifactReady) {
        setWaitingTarget(targetConfig.target)
        try {
          const result = await ensureExportArtifact({
            lookup: sessionId,
            target: targetConfig.target,
            anonymousOwnerSecret: readOwnerSecret(sessionId),
          })
          if (!result || result.status !== 'ready') return
          setWaitingTarget(undefined)
        } catch (ensureError) {
          setWaitingTarget(undefined)
          closePendingWindow()
          if (isPaidFeatureRejection(ensureError)) {
            onPaywallOpen?.()
            return
          }
          setError(
            ensureError instanceof Error
              ? ensureError.message
              : 'GitHub push failed',
          )
          return
        }
      }

      if (
        !isAdmin &&
        (targetConfig.requiresPayment ||
          targetConfig.status === 'payment_required')
      ) {
        closePendingWindow()
        onPaywallOpen?.()
        return
      }

      setActiveTarget(targetConfig.target)
      try {
        const appToken = await auth.getToken({ template: 'convex' })
        if (!appToken && isClerkClientEnabled() && !isAdmin)
          throw new Error('Sign in before pushing to GitHub.')
        const anonymousOwnerSecret = readOwnerSecret(sessionId)

        if (!targetConfig.ready) {
          await createExportForGitHub(
            targetConfig.target,
            appToken ?? '',
            anonymousOwnerSecret,
          )
        }

        const pushExport = async () =>
          await fetch(`/api/sessions/${sessionId}/github/push`, {
            method: 'POST',
            headers: {
              ...(appToken ? { Authorization: `Bearer ${appToken}` } : {}),
              ...ownerSecretHeaders(anonymousOwnerSecret),
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              target: targetConfig.target,
              anonymousClientId: readAnonymousClientId(),
            }),
          })

        const response = await pushExport()
        const data = await readJsonOrThrow<Record<string, unknown>>(
          response,
          'GitHub push failed',
        )
        if (isPaidFeatureRejection(undefined, data, response.status)) {
          throw new Error('PAYMENT_REQUIRED')
        }
        if (
          !response.ok &&
          response.status === 409 &&
          (data?.code === 'GITHUB_NOT_CONNECTED' ||
            data?.code === 'GITHUB_REPO_SCOPE_REQUIRED')
        ) {
          closePendingWindow()
          await startGitHubConnection(
            targetConfig.target,
            appToken ?? undefined,
          )
          return
        }
        if (response.status === 202) {
          // Build was kicked off — show progress, not an error. Keep the
          // pending window open; the retry in the effect below navigates it.
          setWaitingTarget(targetConfig.target)
          return
        }
        if (!response.ok) {
          closePendingWindow()
          throw new Error(
            typeof data?.error === 'string' ? data.error : 'GitHub push failed',
          )
        }
        if (typeof data.repoUrl === 'string' && data.repoUrl.trim()) {
          const nextRepoUrl = data.repoUrl
          setRepoUrlsByTarget((current) => ({
            ...current,
            [targetConfig.target]: nextRepoUrl,
          }))
          if (pendingWindow && !pendingWindow.closed) {
            pendingWindow.opener = null
            pendingWindow.location.href = nextRepoUrl
          } else {
            window.open(nextRepoUrl, '_blank', 'noopener,noreferrer')
          }
          pendingRepoWindowRef.current = null
        } else {
          closePendingWindow()
        }
      } catch (pushError) {
        closePendingWindow()
        if (isPaidFeatureRejection(pushError)) {
          onPaywallOpen?.()
          return
        }
        setError(
          pushError instanceof Error ? pushError.message : 'GitHub push failed',
        )
      } finally {
        setActiveTarget(undefined)
      }
    } finally {
      pushInFlightRef.current = false
    }
  }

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
      void pushTarget(item)
      return
    }
    if (item.artifactStatus === 'failed' || item.status === 'stale') {
      setWaitingTarget(undefined)
      setError(item.artifactError ?? 'Export failed. Click to retry.')
    }
  }, [visibleTargets, waitingTarget])

  useEffect(() => {
    if (
      !pendingRetryTarget ||
      activeTarget !== undefined ||
      visibleTargets.length === 0
    ) {
      return
    }

    const item = visibleTargets.find(
      (target) => target.target === pendingRetryTarget,
    )
    if (!item) return
    setPendingRetryTarget(null)
    void pushTarget(item)
  }, [activeTarget, pendingRetryTarget, visibleTargets])

  return (
    <div className="grid gap-1">
      {!hideHeader && (
        <div className="grid gap-1 px-1">
          <div className="flex items-center gap-2">
            <Github className="size-4 text-cyan-200" />
            <h2 className="m-0 text-sm font-semibold text-white">
              GitHub Push
            </h2>
          </div>
          <p className="m-0 text-xs leading-5 text-white/52">
            Push the full generated project to your private GitHub repo.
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
            activeTarget === item.target || waitingTarget === item.target
          const isBuildPending =
            !item.artifactReady &&
            (item.artifactStatus === 'queued' ||
              item.artifactStatus === 'building' ||
              item.artifactStatus === 'loading' ||
              item.artifactStatus === 'not_ready')
          const progressPercent = artifactProgressPercent(item)
          const showProgress = waitingTarget === item.target && isBuildPending
          const progressBackground =
            showProgress && progressPercent > 0
              ? `linear-gradient(110deg, rgba(34, 211, 238, 0.16) 0%, rgba(34, 211, 238, 0.08) ${progressPercent}%, transparent ${progressPercent}%, transparent 100%)`
              : undefined
          const existingRepoUrl =
            item.githubUrl ??
            item.githubRepoUrl ??
            repoUrlsByTarget[item.target]
          const isBlocked = requiresPayment && !isAdmin

          return (
            <button
              className="group/github flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06] disabled:cursor-wait disabled:opacity-60"
              data-github-target={item.target}
              data-requires-payment={isBlocked ? 'true' : undefined}
              disabled={
                activeTarget !== undefined || waitingTarget !== undefined
              }
              key={item.target}
              onClick={() =>
                isBlocked ? onPaywallOpen?.() : void pushTarget(item)
              }
              style={{ backgroundImage: progressBackground }}
              type="button"
            >
              <span
                className="export-target-glyph grid size-5 shrink-0 place-items-center transition-colors group-hover/github:text-white"
                aria-hidden="true"
              >
                <Icon className="size-3.5" />
              </span>
              <span className="grid min-w-0 flex-1 gap-0">
                <span className="truncate text-xs font-medium text-white">
                  {item.label}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="export-target-action grid size-6 shrink-0 place-items-center rounded-md text-white/48 transition-colors group-hover/github:text-cyan-100"
                data-github-action={item.target}
              >
                {isBusy ? (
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
                ) : existingRepoUrl ? (
                  <ExternalLink className="size-3" strokeWidth={1.8} />
                ) : (
                  <Github className="size-3" strokeWidth={1.8} />
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
