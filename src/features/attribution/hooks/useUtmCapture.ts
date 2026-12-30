import { useEffect } from 'react'

import { captureFirstTouchUtm } from '@/features/attribution/lib/utm'

/** Root-mounted: records first-touch utm_* params from the landing URL. */
export function useUtmCapture(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return
    captureFirstTouchUtm(window.location.search)
  }, [])
}
