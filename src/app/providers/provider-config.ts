import { hasConfiguredValue } from '@/shared/env/has-configured-value'

export type ProviderMode = 'anonymous' | 'convex_anonymous' | 'clerk_convex'

export type ProviderConfig = {
  clerkPublishableKey?: string
  convexUrl?: string
}

const PUBLIC_LAUNCH_BACKDROP_PATHS = new Set([
  '/',
  '/pricing',
  '/about',
  '/gallery',
  '/my-sites',
  '/privacy',
  '/terms',
  '/referrals',
])

export function shouldShowLaunchBackdrop(pathname: string): boolean {
  return PUBLIC_LAUNCH_BACKDROP_PATHS.has(pathname)
}

export function resolveProviderMode(config: ProviderConfig): ProviderMode {
  return hasConfiguredValue(config.convexUrl)
    ? hasConfiguredValue(config.clerkPublishableKey)
      ? 'clerk_convex'
      : 'convex_anonymous'
    : 'anonymous'
}
