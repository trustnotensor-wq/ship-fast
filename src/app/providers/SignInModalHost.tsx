import { lazy, Suspense } from 'react'

const LazyHomepageAuthControls = lazy(() =>
  import('@/components/HomepageAuthControls').then((module) => ({
    default: module.HomepageAuthControls,
  })),
)

const LazyHomepageAuthControlsWithClerk = lazy(() =>
  import('@/components/HomepageAuthControlsWithClerk').then((module) => ({
    default: module.HomepageAuthControlsWithClerk,
  })),
)

type SignInModalHostProps = {
  requestId: number
  // When true, a <ClerkProvider> is already mounted above this host (the
  // authenticated ClerkConvexProvider branch). HomepageAuthControls must not
  // wrap again or Clerk throws "multiple <ClerkProvider>". When false, no
  // provider is mounted above (anonymous/public branches) so the host mounts
  // HomepageAuthControls under its own ClerkProvider.
  clerkMounted?: boolean
}

export function SignInModalHost({
  requestId,
  clerkMounted = false,
}: SignInModalHostProps) {
  if (requestId <= 0) return null
  return (
    <Suspense fallback={null}>
      {clerkMounted ? (
        <LazyHomepageAuthControls
          key={requestId}
          autoOpen
          renderButton={false}
        />
      ) : (
        <LazyHomepageAuthControlsWithClerk
          key={requestId}
          autoOpen
          renderButton={false}
        />
      )}
    </Suspense>
  )
}
