const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

export const isLocalOrStagingHost = (hostname: string): boolean =>
  LOCAL_HOSTNAMES.has(hostname) || hostname === 'staging.ship-fast.ai'
