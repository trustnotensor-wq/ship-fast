type TransportError = {
  code?: unknown
  message?: unknown
  name?: unknown
}

export const isTransientRequestDisconnect = (error: unknown): boolean => {
  if (error === null || typeof error !== 'object') return false
  const candidate = error as TransportError
  const code = typeof candidate.code === 'string' ? candidate.code : ''
  const message = typeof candidate.message === 'string' ? candidate.message : ''
  const name = typeof candidate.name === 'string' ? candidate.name : ''
  return (
    code === 'ECONNRESET' ||
    code === 'ECONNABORTED' ||
    code === 'EPIPE' ||
    name === 'AbortError' ||
    /(?:aborted|ECONNRESET|ECONNABORTED|EPIPE)/i.test(message)
  )
}
