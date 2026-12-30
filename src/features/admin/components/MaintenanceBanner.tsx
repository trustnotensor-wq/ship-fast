import { useEffect, useState } from 'react'
import { ConvexReactClient } from 'convex/react'
import { api } from '../../../../convex/_generated/api'

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL as string | undefined

/**
 * Live maintenance banner. Subscribes to the `maintenance.message` feature
 * flag via Convex WebSocket — updates in real-time when an admin flips the
 * flag, with no refresh. When the message is empty, the banner is hidden.
 */
export function MaintenanceBanner() {
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!CONVEX_URL) return

    const client = new ConvexReactClient(CONVEX_URL, { logger: false })
    const watch = client.watchQuery(api.featureFlags.getMaintenanceMessage, {})

    const unsub = watch.onUpdate(() => {
      try {
        const data = watch.localQueryResult()
        if (typeof data === 'string') setMessage(data)
      } catch {
        // ignore — stale query state
      }
    })

    return () => {
      unsub()
      void client.close()
    }
  }, [])

  if (!message.trim()) return null

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] bg-amber-500 text-black text-center text-sm font-medium px-4 py-2">
      {message.trim()}
    </div>
  )
}
