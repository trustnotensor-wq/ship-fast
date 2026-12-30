import { useMutation, useQuery } from 'convex/react'
import { useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'
import {
  buildCreateEditCommand,
  type CreateInlineEditCommand,
  type ApplySectionEditCommand,
} from '@/features/editing/lib/inline-edit-commands'
import { setCachedTranslation } from '@/lib/translation-cache-stub'

/**
 * ConvexError carries a structured `{code, message}` payload in `error.data`.
 * The raw `error.message` is `Uncaught ConvexError: {"code":"FORBIDDEN",...}`,
 * which is what shows up in toasts without extraction. Pull out the
 * user-facing `message` field so toasts read "You do not own this session"
 * instead of the full serialized error.
 */
function convexErrorMessage(error: unknown): string {
  if (
    error !== null &&
    typeof error === 'object' &&
    'data' in error &&
    error.data !== null &&
    typeof error.data === 'object' &&
    !Array.isArray(error.data) &&
    typeof (error.data as Record<string, unknown>).message === 'string'
  ) {
    return (error.data as Record<string, unknown>).message as string
  }
  return error instanceof Error ? error.message : 'Edit failed'
}

type CreateEditResult = {
  saved?: boolean
  translatedEdit?: {
    locale?: string
    sourceText?: string
    translation?: string
  }
} | null

export function useEditController(sessionId: string) {
  const navigate = useNavigate()
  const createEdit = useMutation(api.sessions['createEdit'])
  const applySectionEdit = useMutation(api.sessions['applySectionEdit'])
  const forkSession = useMutation(api.sessions['forkSession'])
  const restorePreviewVersion = useMutation(api.sessions.restorePreviewVersion)
  const queriedEdits = useQuery(api.sessions.listEdits, {
    lookup: sessionId,
  })
  const queriedHistory = useQuery(api.sessions.listPreviewHistory, {
    lookup: sessionId,
  })
  const edits = Array.isArray(queriedEdits) ? queriedEdits : []
  const history = Array.isArray(queriedHistory) ? queriedHistory : []
  const [editError, setEditError] = useState<string>()
  const [isEditing, setIsEditing] = useState(false)
  const [isForking, setIsForking] = useState(false)
  // Refcount of in-flight edits so isEditing stays true while ANY edit is
  // pending, even when multiple concurrent edits overlap. A single boolean
  // would flip false after the first edit resolves while others are still
  // in flight.
  const activeEditsRef = useRef(0)
  // Ref, not state: the edit that triggers a fork is set and read within the
  // same tick (applyEdit returns 'fork_needed' → caller immediately calls
  // forkCurrentSession), so a state update would not be visible in time.
  const pendingEditRef = useRef<{
    editType: 'text' | 'ai_rewrite' | 'style' | 'image'
    targetLabel: string | undefined
    beforeText: string | undefined
    afterText: string | undefined
    instruction: string | undefined
    afterHtml?: string
    occurrenceIndex?: number
  } | null>(null)

  /** Persist a prebuilt inline-edit command (the SAME `CreateInlineEditCommand`
   *  the AI code-mode path produces via `inline-edit-commands.ts`). This is the
   *  single execution surface for `createEdit`-backed edits: the fork-on-
   *  FORBIDDEN retry, translation caching, in-flight refcount, and error
   *  handling all live here so the UI handlers and the AI stay behaviourally
   *  identical. `applyEdit` is a thin wrapper that builds the command first. */
  const applyCommand = async (
    command: CreateInlineEditCommand | ApplySectionEditCommand,
  ) => {
    // ApplySectionEditCommand uses a different mutation + arg shape
    if (command.kind === 'applySectionEdit') {
      setEditError(undefined)
      activeEditsRef.current += 1
      setIsEditing(true)
      try {
        const anonymousOwnerSecret =
          typeof window === 'undefined'
            ? undefined
            : readAnonymousOwnerSecret(window.localStorage, sessionId)
        await applySectionEdit({
          ...command.args,
          anonymousOwnerSecret,
        })
        return true
      } catch (error) {
        const message = convexErrorMessage(error)
        setEditError(message)
        return { ok: false, error: message }
      } finally {
        activeEditsRef.current -= 1
        if (activeEditsRef.current <= 0) {
          activeEditsRef.current = 0
          setIsEditing(false)
        }
      }
    }
    const { afterText, afterHtml, instruction } = command.args
    // Guard: reject empty/undefined content without touching the mutation.
    // An edit must carry some content (afterText, afterHtml, or instruction);
    // a completely empty edit is a no-op and must never reach createEdit.
    const hasContent =
      (afterText !== undefined && afterText !== null && afterText !== '') ||
      (afterHtml !== undefined && afterHtml !== null && afterHtml !== '') ||
      (instruction !== undefined && instruction !== null && instruction !== '')
    if (!hasContent) {
      setEditError('Edit content is empty')
      return { ok: false, error: 'Edit content is empty' }
    }

    setEditError(undefined)
    activeEditsRef.current += 1
    setIsEditing(true)

    try {
      const anonymousOwnerSecret =
        typeof window === 'undefined'
          ? undefined
          : readAnonymousOwnerSecret(window.localStorage, sessionId)

      const result = (await createEdit({
        ...command.args,
        anonymousOwnerSecret,
      })) as CreateEditResult

      if (result?.saved === false) {
        throw new Error(
          'Selected text was not found in the current preview. Select a smaller text block and try again.',
        )
      }

      const translatedEdit = result?.translatedEdit
      if (
        translatedEdit &&
        typeof translatedEdit.locale === 'string' &&
        typeof translatedEdit.sourceText === 'string' &&
        typeof translatedEdit.translation === 'string'
      ) {
        setCachedTranslation(
          translatedEdit.locale,
          translatedEdit.sourceText,
          translatedEdit.translation,
        )
      }

      // No reload needed - Convex queries will automatically invalidate
      return true
    } catch (error) {
      const errorMessage = convexErrorMessage(error)
      setEditError(errorMessage)

      // Forking on FORBIDDEN is disabled for now. The server already throws
      // FORBIDDEN for non-owners (non-admins editing someone else's session).
      // Return the error so the caller shows a toast and reverts the DOM.
      // The fork code (forkCurrentSession, pendingEditRef) is retained but no
      // longer triggered from this path.
      //
      // Return the error directly so callers can read it synchronously
      // (setEditError uses React state which is stale until next render)
      return { ok: false, error: errorMessage }
    } finally {
      activeEditsRef.current = Math.max(0, activeEditsRef.current - 1)
      setIsEditing(activeEditsRef.current > 0)
    }
  }

  const applyEdit = async (
    editType: 'text' | 'ai_rewrite' | 'style' | 'image',
    targetLabel?: string,
    beforeText?: string,
    afterText?: string,
    instruction?: string,
    afterHtml?: string,
    occurrenceIndex?: number,
  ) =>
    applyCommand(
      buildCreateEditCommand(
        {
          editType,
          targetLabel,
          beforeText,
          afterText,
          afterHtml,
          instruction,
          occurrenceIndex,
        },
        { sessionId },
      ),
    )

  const forkCurrentSession = async () => {
    setEditError(undefined)
    setIsForking(true)

    try {
      const anonymousOwnerSecret =
        typeof window === 'undefined'
          ? undefined
          : readAnonymousOwnerSecret(window.localStorage, sessionId)

      // Fork the session, re-applying the edit that triggered the fork so the
      // change is already present on the owned copy the user lands on.
      const result = await forkSession({
        sourceSessionId: sessionId as Id<'sessions'>,
        anonymousOwnerSecret,
        edit: pendingEditRef.current ?? undefined,
      })

      if (!result?.sessionId) {
        throw new Error('Fork failed: no session ID returned')
      }

      pendingEditRef.current = null

      // Wait a moment to ensure all server-side operations complete
      await new Promise((resolve) => setTimeout(resolve, 500))

      if (result.sessionId) {
        void navigate({
          to: '/generate/$sessionId/$',
          params: { sessionId: result.sessionId },
        })
      }

      return result
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Fork failed')
      return null
    } finally {
      setIsForking(false)
    }
  }

  const restoreVersion = async (version: number) => {
    setEditError(undefined)
    setIsEditing(true)

    try {
      const anonymousOwnerSecret =
        typeof window === 'undefined'
          ? undefined
          : readAnonymousOwnerSecret(window.localStorage, sessionId)

      await restorePreviewVersion({
        sessionId: sessionId as Id<'sessions'>,
        anonymousOwnerSecret,
        version,
      })
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Restore failed')
    } finally {
      setIsEditing(false)
    }
  }

  const rollbackVersion = async (
    version: number,
    expectedCurrentVersion: number,
  ) => {
    setEditError(undefined)
    setIsEditing(true)

    try {
      const anonymousOwnerSecret =
        typeof window === 'undefined'
          ? undefined
          : readAnonymousOwnerSecret(window.localStorage, sessionId)

      return await restorePreviewVersion({
        sessionId: sessionId as Id<'sessions'>,
        anonymousOwnerSecret,
        expectedCurrentVersion,
        version,
      })
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Rollback failed')
      throw error
    } finally {
      setIsEditing(false)
    }
  }

  return {
    applyEdit,
    applyCommand,
    editError,
    edits,
    history,
    rollbackVersion,
    isEditing,
    isForking,
    forkCurrentSession,
    restoreVersion,
  }
}
