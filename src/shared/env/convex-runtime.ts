export type ConvexRuntimeEnv = {
  CONVEX_URL?: string
  VITE_CONVEX_URL?: string
}

type RuntimeImportMeta = ImportMeta & {
  env?: ConvexRuntimeEnv
}

function getProcessEnv(): ConvexRuntimeEnv {
  if (typeof process === 'undefined') return {}
  const env = process.env as Record<string, string | undefined>
  return {
    CONVEX_URL: env.CONVEX_URL,
    VITE_CONVEX_URL: env.VITE_CONVEX_URL,
  }
}

export function getDefaultRuntimeConvexEnv(): ConvexRuntimeEnv {
  return {
    ...(import.meta as RuntimeImportMeta).env,
    ...getProcessEnv(),
  }
}

export function getRuntimeConvexUrl(
  env: ConvexRuntimeEnv = getDefaultRuntimeConvexEnv(),
): string {
  const url = env.CONVEX_URL ?? env.VITE_CONVEX_URL

  if (!url) {
    throw new Error('Convex URL is not configured')
  }

  return url
}
