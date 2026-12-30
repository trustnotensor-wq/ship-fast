import { ClerkProvider } from '@clerk/tanstack-react-start'

import { clerkFrostedGlassAppearance } from '@/app/providers/clerk-appearance'
import { HomepageAuthControls } from '@/components/HomepageAuthControls'
import { getClerkPublishableKey } from '@/shared/auth/clerk-runtime'

const clerkPublishableKey = getClerkPublishableKey()

/**
 * `HomepageAuthControls` under its own `<ClerkProvider>`, for the anonymous
 * sign-in host where no provider is mounted above (see SignInModalHost).
 */
export function HomepageAuthControlsWithClerk({
  autoOpen = false,
  renderButton = true,
}: {
  autoOpen?: boolean
  renderButton?: boolean
}) {
  if (
    typeof clerkPublishableKey !== 'string' ||
    clerkPublishableKey.trim().length === 0
  ) {
    return null
  }
  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      afterSignOutUrl="/"
      appearance={clerkFrostedGlassAppearance}
    >
      <HomepageAuthControls autoOpen={autoOpen} renderButton={renderButton} />
    </ClerkProvider>
  )
}
