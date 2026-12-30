import { useCallback, useState } from 'react'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'

export type FeedbackEntry = {
  id: string
  prompt: string
  sessionId: string
  rating: number
  rationale: string
  previewHtml: string
  createdAt: string
}

export const useFeedbackForm = () => {
  const { getToken } = useOptionalAuth()
  const [rating, setRating] = useState<number | null>(null)
  const [rationale, setRationale] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [entries, setEntries] = useState<FeedbackEntry[]>([])
  const [saveError, setSaveError] = useState('')

  const loadEntries = useCallback(async () => {
    try {
      const res = await fetch('/api/feedback')
      if (res.ok) {
        const data = (await res.json()) as FeedbackEntry[]
        setEntries(data)
      }
    } catch {
      // silent — entries list is non-critical
    }
  }, [])

  const submitFeedback = useCallback(
    async (prompt: string, sessionId: string, previewHtml: string) => {
      if (rating === null || !rationale.trim()) return
      setIsSaving(true)
      setSaveError('')

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        }
        try {
          const token = await getToken({ template: 'convex' })
          if (token) headers.Authorization = `Bearer ${token}`
        } catch {
          // Learning intake is optional; preserve the existing public rating flow.
        }
        let anonymousOwnerSecret: string | undefined
        try {
          anonymousOwnerSecret = readAnonymousOwnerSecret(
            window.localStorage,
            sessionId,
          )
        } catch {
          // Storage denial must not prevent the existing public feedback save.
        }
        const res = await fetch('/api/feedback', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            prompt,
            sessionId,
            rating,
            rationale: rationale.trim(),
            previewHtml,
            anonymousOwnerSecret,
          }),
        })
        if (!res.ok) throw new Error(`Save failed: ${res.status}`)
        const entry = (await res.json()) as FeedbackEntry
        setEntries((prev) => [...prev, entry])
        setRating(null)
        setRationale('')
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Unknown error')
      }

      setIsSaving(false)
    },
    [getToken, rating, rationale],
  )

  return {
    rating,
    setRating,
    rationale,
    setRationale,
    isSaving,
    saveError,
    entries,
    loadEntries,
    submitFeedback,
  }
}
