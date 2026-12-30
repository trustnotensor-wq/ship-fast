import { ConvexProvider } from 'convex/react'
import type { ConvexReactClient } from 'convex/react'
import type { ReactNode } from 'react'

type ConvexAnonymousProviderProps = {
  children: ReactNode
  convexClient: ConvexReactClient
}

export function ConvexAnonymousProvider({
  children,
  convexClient,
}: ConvexAnonymousProviderProps) {
  return <ConvexProvider client={convexClient}>{children}</ConvexProvider>
}
