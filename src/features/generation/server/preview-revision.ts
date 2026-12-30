import type { Doc, Id } from '../../../../convex/_generated/dataModel'

export type PreviewRevisionSession = Pick<
  Doc<'sessions'>,
  'createdAt' | 'updatedAt'
>

export type ReadPreviewRevision = (
  sessionId: Id<'sessions'>,
) => Promise<PreviewRevisionSession | null>

export const resolveGenerationPreviewRevision = async (
  readSession: ReadPreviewRevision,
  sessionId: Id<'sessions'>,
  fallbackSession: PreviewRevisionSession,
): Promise<string> => {
  const latestSession = await readSession(sessionId)
  return String(
    latestSession?.updatedAt ??
      latestSession?.createdAt ??
      fallbackSession.updatedAt ??
      fallbackSession.createdAt ??
      Date.now(),
  )
}
