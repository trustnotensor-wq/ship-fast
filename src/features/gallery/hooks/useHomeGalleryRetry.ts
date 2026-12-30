import { useCallback, useState } from 'react'

export const useHomeGalleryRetry = () => {
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  return { sourceKey: String(attempt), retry }
}
