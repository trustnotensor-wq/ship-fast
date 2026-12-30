import { useMutation, useQuery } from 'convex/react'
import { useCallback, useState } from 'react'

import { api } from '../../../../convex/_generated/api'

/**
 * Controller for the admin maintenance panel.
 *
 * Every operation here is authorized by Convex against the caller's signed
 * Clerk identity — this hook holds no secret and performs no authorization of
 * its own. The `isAdmin` flag it returns drives presentation only; a non-admin
 * who bypasses the UI still gets `FORBIDDEN` from the server.
 */

export const WIPE_CONFIRMATION = 'WIPE'

export type MaintenanceRunState = {
  status: 'idle' | 'running' | 'done' | 'error'
  tone?: 'success' | 'partial'
  message?: string
  detail?: string
}

export type MaintenanceOverview = {
  activeSessions: number
  sectionContentCache: number
  translationCache: number
  galleryPreviewImages: number
  probeLimit: number
  truncated: boolean
}

const idleState: MaintenanceRunState = { status: 'idle' }

/**
 * Turns a Convex failure into copy that is safe to render, and logs the real
 * error first so no diagnostic detail is lost.
 *
 * A Convex client error is a transport envelope, not a message:
 *
 *   [CONVEXQO(featureFlagsListAll)] [Request ID: dbe26763102c2fae] Server Error
 *
 * Rendering that verbatim put an internal function id and a request id in
 * front of the operator — observed in the flags panel's Production card
 * (LogRocket session 6-01a0f38c-244b-70ca-b7fb-be3b17c60b63, videoTime
 * 1790792550612). The only text that envelope can carry which was written for
 * humans is the `message` of a thrown `ConvexError` payload (e.g.
 * `assertAdmin`'s "Admin access required to read feature flags."), so that is
 * the only text ever rendered. Everything else — a bare `Server Error`, a
 * network failure, a thrown `Error('No client')` — falls back to the caller's
 * own copy, and the untouched error goes to the console (captured in LogRocket
 * replays).
 *
 * The payload is read from `error.data`, which the Convex client attaches as
 * structured data alongside the envelope string, and only then from the message
 * text as a fallback. Reading the structured field is what makes this reliable:
 * the envelope's own formatting is the Convex backend's, and it has already
 * been observed to differ from what a `"message":"…"` pattern expects.
 *
 * Shared by every admin surface that renders a failure. It lives here because
 * this module already owned the "read the human message out of the envelope"
 * concern; the fallback argument is what stops it degrading into a raw dump.
 */
export const adminErrorMessage = (error: unknown, fallback: string): string => {
  // Matches the browser-side sink used by AppErrorBoundary; LogRocket records
  // console output in the replay, so nothing is lost by not rendering it.
  console.error('[admin] operation failed', error)

  const authored = authoredErrorMessage(error)
  return authored ?? fallback
}

const authoredErrorMessage = (error: unknown): string | undefined => {
  // `in` narrowing keeps this free of type assertions: `data` and `message`
  // are only read once they are known to be present, and their types are
  // checked before use.
  if (typeof error === 'object' && error !== null && 'data' in error) {
    const { data } = error
    if (
      typeof data === 'object' &&
      data !== null &&
      'message' in data &&
      typeof data.message === 'string' &&
      data.message.length > 0
    ) {
      return data.message
    }
  }

  if (!(error instanceof Error)) return undefined
  // Whitespace-tolerant: ConvexError payloads reach the client both as
  // structured data (handled above) and, depending on the deployment's
  // formatting, inside the envelope text.
  const match = error.message.match(/"message"\s*:\s*"([^"]+)"/)
  return match?.[1]
}

export const useAdminMaintenance = () => {
  const overview = useQuery(api.admin.adminMaintenanceOverview, {})
  const purgeCaches = useMutation(api.admin.adminPurgeCaches)
  const wipeGenerations = useMutation(api.admin.adminWipeGenerations)

  const [purgeState, setPurgeState] = useState<MaintenanceRunState>(idleState)
  const [wipeState, setWipeState] = useState<MaintenanceRunState>(idleState)
  const [confirmation, setConfirmation] = useState('')
  const [hardDelete, setHardDelete] = useState(false)
  const [wipeDialogOpen, setWipeDialogOpen] = useState(false)

  // `undefined` = query in flight. `null` = the server refused to answer
  // because the caller is not an admin. They render differently: a spinner
  // versus a refusal, never an empty deployment.
  const isLoading = overview === undefined
  const isAdmin = overview !== undefined && overview !== null

  const runPurgeCaches = useCallback(async () => {
    setPurgeState({ status: 'running' })
    try {
      const result = await purgeCaches({})
      const allClean =
        result.remaining.sectionContentCache === 0 &&
        result.remaining.translationCache === 0 &&
        result.remaining.galleryPreviewImages === 0
      setPurgeState({
        status: 'done',
        tone: allClean ? 'success' : 'partial',
        message: allClean
          ? 'All caches purged.'
          : 'Batch purged — rows remain. Run again.',
        detail: `${result.sectionContentCache} section · ${result.translationCache} translation · ${result.galleryPreviewImages} gallery`,
      })
    } catch (error) {
      setPurgeState({
        status: 'error',
        message: adminErrorMessage(error, 'Cache purge failed. Try again.'),
      })
    }
  }, [purgeCaches])

  const runWipeGenerations = useCallback(async () => {
    setWipeState({ status: 'running' })
    try {
      const result = await wipeGenerations({ confirmation, hard: hardDelete })
      setWipeState({
        status: 'done',
        tone: result.remaining > 0 ? 'partial' : 'success',
        message:
          result.remaining > 0
            ? `${result.wiped} sessions wiped — more remain. Run again.`
            : `${result.wiped} sessions wiped. Nothing left.`,
        detail: `${result.hard ? 'Hard delete' : 'Soft delete'} · batch limit ${result.batchLimit}`,
      })
      setConfirmation('')
      setWipeDialogOpen(false)
    } catch (error) {
      setWipeState({
        status: 'error',
        message: adminErrorMessage(error, 'Wipe failed. Try again.'),
      })
      setWipeDialogOpen(false)
    }
  }, [wipeGenerations, confirmation, hardDelete])

  const closeWipeDialog = useCallback(() => {
    setWipeDialogOpen(false)
    setConfirmation('')
  }, [])

  return {
    isLoading,
    isAdmin,
    overview: overview ?? null,
    purgeState,
    wipeState,
    confirmation,
    setConfirmation,
    hardDelete,
    setHardDelete,
    wipeDialogOpen,
    setWipeDialogOpen,
    closeWipeDialog,
    isPurging: purgeState.status === 'running',
    isWiping: wipeState.status === 'running',
    canWipe:
      confirmation === WIPE_CONFIRMATION && wipeState.status !== 'running',
    runPurgeCaches,
    runWipeGenerations,
  }
}
