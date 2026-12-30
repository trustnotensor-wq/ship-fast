import { ClerkProvider, useAuth } from '@clerk/tanstack-react-start'
import type { ConvexReactClient } from 'convex/react'
import { ConvexProviderWithClerk } from 'convex/react-clerk'
import type { ReactNode } from 'react'

import { clerkFrostedGlassAppearance } from '@/app/providers/clerk-appearance'
import { ConvexAuthStateBridge } from '@/shared/auth/convex-auth-state'
import { SyncSessions } from '@/shared/auth/SyncSessions'

type ClerkConvexProviderProps = {
  children: ReactNode
  clerkPublishableKey: string
  convexClient: ConvexReactClient
}

export function ClerkConvexProvider({
  children,
  clerkPublishableKey,
  convexClient,
}: ClerkConvexProviderProps) {
  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      afterSignOutUrl="/"
      appearance={clerkFrostedGlassAppearance}
    >
      <ConvexProviderWithClerk client={convexClient} useAuth={useAuth}>
        <ConvexAuthStateBridge>
          <SyncSessions />
          {children}
        </ConvexAuthStateBridge>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  )
}
