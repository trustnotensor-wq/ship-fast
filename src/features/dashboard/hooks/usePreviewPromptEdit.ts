import { useCallback, useEffect, useRef, useState } from 'react'

import type { InspectorSelection } from '@/features/editing/element-path'
import type { PreviewEditContext } from '@/features/generation/components/GeneratedModulePreview'
import { ownerSecretHeaders } from '@/shared/http/owner-secret'

export type PreviewPromptSiteContext = {
  activeRoute: string
  basePreviewVersion: number
  scope: 'selection' | 'site'
  viewportHtml: string
  viewport: { width: number; height: number }
}

export type PreviewEditTransition<Snapshot> = {
  canRollback: boolean
  expectedPreviewVersion?: number
  preferredRoute?: string
  requestId: number
  sessionId: string
  snapshot: Snapshot
  status: 'pending' | 'quarantined' | 'rejected' | 'watching'
}

export type SubmitPreviewPromptEdit = {
  instruction: string
  selection?: InspectorSelection
  siteContext: PreviewPromptSiteContext
}

/**
 * The server's explicit access verdicts for an AI refinement. Only these open
 * a sign-up / upgrade prompt; any other failure stays an inline error.
 */
export type PreviewPromptEditAccessCode =
  | 'auth_required'
  | 'payment_required'
  | 'refinement_allowance_exhausted'

const ACCESS_CODES: readonly PreviewPromptEditAccessCode[] = [
  'auth_required',
  'payment_required',
  'refinement_allowance_exhausted',
]

const toAccessCode = (
  code: string | undefined,
): PreviewPromptEditAccessCode | undefined =>
  ACCESS_CODES.find((accessCode) => accessCode === code)

type UsePreviewPromptEditOptions<Snapshot> = {
  anonymousOwnerSecret?: string
  currentPreviewVersion?: number
  getAuthToken: () => Promise<string | null>
  getBaseSnapshot: (context?: PreviewEditContext) => Snapshot
  /** The server refused the edit for auth, plan or allowance reasons. */
  onAccessBlocked?: (code: PreviewPromptEditAccessCode) => void
  onSelectedEditAccepted: () => void
  rollbackPreviewVersion: (
    previewVersion: number,
    expectedCurrentVersion: number,
  ) => Promise<unknown>
  sessionId?: string
  trackSave: (request: Promise<Response>) => Promise<Response>
  uncertainResponseTimeoutMs?: number
}

export const usePreviewPromptEdit = <
  Snapshot extends { previewVersion?: number },
>({
  anonymousOwnerSecret,
  currentPreviewVersion,
  getAuthToken,
  getBaseSnapshot,
  onAccessBlocked,
  onSelectedEditAccepted,
  rollbackPreviewVersion,
  sessionId,
  trackSave,
  uncertainResponseTimeoutMs = 50_000,
}: UsePreviewPromptEditOptions<Snapshot>) => {
  const requestIdRef = useRef(0)
  const activeSessionIdRef = useRef(sessionId)
  activeSessionIdRef.current = sessionId
  const editLockedRef = useRef(false)
  const lastReadyPreviewVersionRef = useRef<number | undefined>(undefined)
  const candidateContextRef = useRef<PreviewEditContext | undefined>(undefined)
  const quarantinedSnapshotRef = useRef<Snapshot | undefined>(undefined)
  const [error, setError] = useState<string>()
  const [previewEditContext, setPreviewEditContext] =
    useState<PreviewEditContext>()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [transition, setTransition] =
    useState<PreviewEditTransition<Snapshot> | null>(null)
  const transitionRef = useRef<PreviewEditTransition<Snapshot> | null>(null)

  useEffect(() => {
    requestIdRef.current += 1
    editLockedRef.current = false
    lastReadyPreviewVersionRef.current = undefined
    candidateContextRef.current = undefined
    quarantinedSnapshotRef.current = undefined
    transitionRef.current = null
    setTransition(null)
    setPreviewEditContext(undefined)
    setError(undefined)
    setIsSubmitting(false)
  }, [sessionId])

  const watchAfterRollbackFailure = useCallback(
    (current: PreviewEditTransition<Snapshot>, message: string) => {
      if (
        requestIdRef.current !== current.requestId ||
        activeSessionIdRef.current !== current.sessionId
      ) {
        return
      }
      const watching = {
        ...current,
        canRollback: false,
        expectedPreviewVersion: undefined,
        status: 'watching' as const,
      }
      quarantinedSnapshotRef.current = current.snapshot
      editLockedRef.current = false
      transitionRef.current = watching
      setTransition(watching)
      setError(message)
    },
    [],
  )

  const submit = useCallback(
    async ({
      instruction,
      selection,
      siteContext,
    }: SubmitPreviewPromptEdit) => {
      if (!sessionId || !instruction.trim()) return
      if (editLockedRef.current) {
        // A previous edit still holds the lock (its preview has not reported
        // the new revision yet). Say so instead of silently ignoring Apply.
        setError(
          'The previous edit is still applying. Wait for the preview to update, then try again.',
        )
        return
      }
      editLockedRef.current = true
      const requestSessionId = sessionId
      const requestId = requestIdRef.current + 1
      requestIdRef.current = requestId
      candidateContextRef.current = undefined
      const quarantinedSnapshot = quarantinedSnapshotRef.current
      const snapshot =
        quarantinedSnapshot ?? getBaseSnapshot(previewEditContext)
      const nextTransition: PreviewEditTransition<Snapshot> = {
        canRollback: false,
        requestId,
        sessionId: requestSessionId,
        snapshot,
        status: 'pending',
      }
      transitionRef.current = nextTransition
      setTransition(nextTransition)
      setIsSubmitting(true)
      setError(undefined)
      let explicitFailure = false
      const requestWatchdog = window.setTimeout(() => {
        const current = transitionRef.current
        if (
          current?.requestId !== requestId ||
          current.sessionId !== requestSessionId ||
          current.status !== 'pending'
        ) {
          return
        }
        const watching = {
          ...current,
          canRollback: false,
          expectedPreviewVersion: undefined,
          status: 'watching' as const,
        }
        quarantinedSnapshotRef.current = current.snapshot
        editLockedRef.current = false
        transitionRef.current = watching
        setTransition(watching)
        setIsSubmitting(false)
        setError(
          'Edit request is taking longer than expected. Watching for a saved revision.',
        )
      }, uncertainResponseTimeoutMs)
      try {
        const token = await getAuthToken()
        const response = await trackSave(
          fetch(`/api/sessions/${encodeURIComponent(sessionId)}/section-edit`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              ...ownerSecretHeaders(anonymousOwnerSecret),
            },
            body: JSON.stringify({
              instruction,
              ...(selection ? { selection } : {}),
              siteContext,
            }),
          }),
        )
        const body: {
          activeRoute?: string
          code?: string
          error?: string
          previewVersion?: number
        } = await response.json().catch(() => ({}))
        if (!response.ok) {
          explicitFailure = true
          const accessCode = toAccessCode(body.code)
          if (accessCode !== undefined) onAccessBlocked?.(accessCode)
          throw new Error(body.error ?? `AI edit failed (${response.status})`)
        }
        if (typeof body.previewVersion !== 'number') {
          throw new Error(
            'AI edit response did not include a preview revision.',
          )
        }
        const current = transitionRef.current
        let attributedCrashedRevision = false
        if (
          current?.requestId === requestId &&
          current.sessionId === requestSessionId
        ) {
          const crashedBeforeAttribution =
            current.status === 'quarantined' &&
            current.expectedPreviewVersion === body.previewVersion
          attributedCrashedRevision = crashedBeforeAttribution
          const updated = {
            ...current,
            canRollback: true,
            expectedPreviewVersion: body.previewVersion,
            ...(crashedBeforeAttribution
              ? { status: 'rejected' as const }
              : current.status === 'watching'
                ? { status: 'pending' as const }
                : {}),
            ...(body.activeRoute?.trim()
              ? { preferredRoute: body.activeRoute.trim() }
              : {}),
          }
          transitionRef.current = updated
          setTransition(updated)
          if (
            crashedBeforeAttribution &&
            current.snapshot.previewVersion !== undefined
          ) {
            editLockedRef.current = true
            void rollbackPreviewVersion(
              current.snapshot.previewVersion,
              body.previewVersion,
            ).catch(() =>
              watchAfterRollbackFailure(
                updated,
                'Edited preview failed and could not be restored.',
              ),
            )
          }
        }
        // The server successfully applied the edit. Release the lock so the
        // next Apply/Enter is accepted. The markPreviewReady callback
        // remains for the optimisation where the preview reports ready
        // BEFORE the response arrives.
        if (
          !attributedCrashedRevision &&
          requestIdRef.current === requestId &&
          activeSessionIdRef.current === requestSessionId
        ) {
          if (candidateContextRef.current) {
            setPreviewEditContext(candidateContextRef.current)
          }
          transitionRef.current = null
          setTransition(null)
          editLockedRef.current = false
          quarantinedSnapshotRef.current = undefined
        }
        if (
          requestIdRef.current === requestId &&
          activeSessionIdRef.current === requestSessionId &&
          selection
        ) {
          onSelectedEditAccepted()
        }
      } catch (caught) {
        if (
          requestIdRef.current !== requestId ||
          activeSessionIdRef.current !== requestSessionId
        ) {
          return
        }
        if (!explicitFailure) {
          const current = transitionRef.current
          if (
            current?.requestId === requestId &&
            current.sessionId === requestSessionId
          ) {
            if (current.status !== 'watching') {
              const rejected = {
                ...current,
                canRollback: false,
                status: 'rejected' as const,
              }
              transitionRef.current = rejected
              setTransition(rejected)
            }
            setError(
              'Edit response was interrupted. Checking the saved revision safely.',
            )
          }
          return
        }
        const safeSnapshot = quarantinedSnapshotRef.current
        if (safeSnapshot) {
          const quarantined = {
            ...nextTransition,
            canRollback: false,
            snapshot: safeSnapshot,
            status: 'quarantined' as const,
          }
          transitionRef.current = quarantined
          setTransition(quarantined)
        } else {
          transitionRef.current = null
          setTransition(null)
        }
        setError(caught instanceof Error ? caught.message : 'AI edit failed')
        editLockedRef.current = false
      } finally {
        window.clearTimeout(requestWatchdog)
        if (
          requestIdRef.current === requestId &&
          activeSessionIdRef.current === requestSessionId
        ) {
          setIsSubmitting(false)
        }
      }
    },
    [
      anonymousOwnerSecret,
      getAuthToken,
      getBaseSnapshot,
      previewEditContext,
      onAccessBlocked,
      onSelectedEditAccepted,
      sessionId,
      trackSave,
      uncertainResponseTimeoutMs,
      watchAfterRollbackFailure,
    ],
  )

  const markPreviewReady = useCallback((previewVersion?: number) => {
    if (previewVersion === undefined) return
    lastReadyPreviewVersionRef.current = previewVersion
    const current = transitionRef.current
    if (
      current?.status !== 'pending' ||
      current.expectedPreviewVersion !== previewVersion
    ) {
      return
    }
    if (candidateContextRef.current) {
      setPreviewEditContext(candidateContextRef.current)
    }
    editLockedRef.current = false
    quarantinedSnapshotRef.current = undefined
    transitionRef.current = null
    setTransition(null)
  }, [])

  const capturePreviewContext = useCallback((context: PreviewEditContext) => {
    setPreviewEditContext(context)
  }, [])

  const captureCandidateContext = useCallback((context: PreviewEditContext) => {
    candidateContextRef.current = context
  }, [])

  const markPreviewCrashed = useCallback(
    (previewVersion?: number) => {
      const current = transitionRef.current
      if (
        current === null ||
        current.status !== 'pending' ||
        previewVersion === undefined ||
        (current.expectedPreviewVersion !== undefined &&
          current.expectedPreviewVersion !== previewVersion)
      ) {
        return
      }
      setError('Edited preview could not render safely.')
      lastReadyPreviewVersionRef.current = undefined
      candidateContextRef.current = undefined
      const rejected = { ...current, status: 'rejected' as const }
      if (!current.canRollback) {
        const quarantined = {
          ...rejected,
          expectedPreviewVersion: previewVersion,
          status: 'quarantined' as const,
        }
        quarantinedSnapshotRef.current = current.snapshot
        editLockedRef.current = false
        transitionRef.current = quarantined
        setTransition(quarantined)
        return
      }
      transitionRef.current = rejected
      setTransition(rejected)
      if (
        current.canRollback &&
        current.snapshot.previewVersion !== undefined
      ) {
        void rollbackPreviewVersion(
          current.snapshot.previewVersion,
          previewVersion,
        ).catch(() =>
          watchAfterRollbackFailure(
            rejected,
            'Edited preview failed and could not be restored.',
          ),
        )
      }
    },
    [rollbackPreviewVersion, watchAfterRollbackFailure],
  )

  const markRestoredPreviewReady = useCallback((previewVersion?: number) => {
    if (previewVersion === undefined) return
    const current = transitionRef.current
    if (
      current?.status !== 'rejected' ||
      current.snapshot.previewVersion !== previewVersion
    ) {
      return
    }
    editLockedRef.current = false
    quarantinedSnapshotRef.current = undefined
    transitionRef.current = null
    setTransition(null)
  }, [])

  const markRestoredPreviewCrashed = useCallback(() => {
    if (transitionRef.current?.status === 'rejected') {
      setError('The restored preview could not render safely.')
    }
  }, [])

  useEffect(() => {
    if (
      (transition?.status !== 'rejected' &&
        transition?.status !== 'watching') ||
      transition.expectedPreviewVersion !== undefined ||
      currentPreviewVersion === undefined ||
      currentPreviewVersion === transition.snapshot.previewVersion ||
      transition.snapshot.previewVersion === undefined
    ) {
      return
    }
    const updated = {
      ...transition,
      expectedPreviewVersion: currentPreviewVersion,
      status: 'pending' as const,
    }
    transitionRef.current = updated
    setTransition(updated)
  }, [currentPreviewVersion, transition])

  useEffect(() => {
    if (
      transition?.status !== 'rejected' ||
      transition.expectedPreviewVersion !== undefined ||
      currentPreviewVersion !== transition.snapshot.previewVersion
    ) {
      return
    }
    const timeout = window.setTimeout(() => {
      if (transitionRef.current?.requestId !== transition.requestId) return
      editLockedRef.current = false
      quarantinedSnapshotRef.current = transition.snapshot
      const watching = {
        ...transition,
        canRollback: false,
        status: 'watching' as const,
      }
      transitionRef.current = watching
      setTransition(watching)
      setError('Edit response was interrupted. Watching for a saved revision.')
    }, uncertainResponseTimeoutMs)
    return () => window.clearTimeout(timeout)
  }, [currentPreviewVersion, transition, uncertainResponseTimeoutMs])

  const visibleTransition =
    transition?.sessionId === sessionId ? transition : null

  return {
    error,
    captureCandidateContext,
    capturePreviewContext,
    isSubmitting:
      isSubmitting ||
      visibleTransition?.status === 'pending' ||
      visibleTransition?.status === 'rejected',
    markPreviewCrashed,
    markPreviewReady,
    markRestoredPreviewCrashed,
    markRestoredPreviewReady,
    previewEditContext,
    requestBasePreviewVersion:
      visibleTransition?.status === 'quarantined' ||
      visibleTransition?.status === 'watching'
        ? currentPreviewVersion
        : (visibleTransition?.snapshot.previewVersion ?? currentPreviewVersion),
    submit,
    transition: visibleTransition,
  }
}
