type ClerkRuntimeEnv = {
  readonly [key: string]: string | boolean | undefined
  CLERK_PUBLISHABLE_KEY?: string | boolean
  VITE_CLERK_PUBLISHABLE_KEY?: string | boolean
  MODE?: string | boolean
  PROD?: string | boolean
}

function configuredString(value: string | boolean | undefined) {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : undefined
}

export function getClerkPublishableKey(
  env: ClerkRuntimeEnv = import.meta.env,
): string | undefined {
  return (
    configuredString(env.VITE_CLERK_PUBLISHABLE_KEY) ??
    configuredString(env.CLERK_PUBLISHABLE_KEY)
  )
}

export function isClerkClientEnabled(
  env: ClerkRuntimeEnv = import.meta.env,
): boolean {
  return getClerkPublishableKey(env) !== undefined
}
