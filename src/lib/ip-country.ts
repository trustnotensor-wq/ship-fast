import { resolve } from 'node:path'

import { open, type CountryResponse, type Reader } from 'maxmind'

import { createLogger } from '@/lib/logger'
import { isNonPublicAddress } from '@/lib/trusted-client-ip'

/**
 * Country of an IP address from a local MaxMind GeoLite2-Country database.
 *
 * The database is never committed; `scripts/fetch-geolite.mjs` writes it to
 * `MAXMIND_DB_PATH` (infrastructure config, like a port). A missing database,
 * a private or unknown IP, or an address without a country all resolve to
 * `null`: callers keep their existing fallback and never guess.
 */

const logger = createLogger('lib.ip-country')

const DEFAULT_DB_PATH = 'data/geoip/GeoLite2-Country.mmdb'
const COUNTRY_CODE_RE = /^[A-Z]{2}$/
/** How long a failed open is remembered before the file is tried again. */
const RETRY_AFTER_MS = 60_000

export type CountryReader = Pick<Reader<CountryResponse>, 'get'>

export type CountryReaderOpener = (path: string) => Promise<CountryReader>

export function resolveGeoliteDbPath(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.MAXMIND_DB_PATH?.trim() || resolve(DEFAULT_DB_PATH)
}

const openWithUpdateWatch: CountryReaderOpener = (path) =>
  open<CountryResponse>(path, { watchForUpdatesNonPersistent: true })

/**
 * Build a lookup bound to one database path. The reader is opened lazily, kept
 * for the process lifetime (maxmind reloads it when the file is replaced), and
 * a failed open is retried at most once a minute.
 */
export function createIpCountryLookup(options?: {
  dbPath?: () => string
  openReader?: CountryReaderOpener
  now?: () => number
}) {
  const dbPath = options?.dbPath ?? resolveGeoliteDbPath
  const openReader = options?.openReader ?? openWithUpdateWatch
  const now = options?.now ?? Date.now
  let pending: Promise<CountryReader | null> | undefined
  let failedAt: number | null = null

  const getReader = (): Promise<CountryReader | null> => {
    if (pending && (failedAt === null || now() - failedAt < RETRY_AFTER_MS)) {
      return pending
    }
    failedAt = null
    const path = dbPath()
    const attempt: Promise<CountryReader | null> = openReader(path).catch(
      (error: unknown) => {
        failedAt = now()
        logger.warn('geoip_database_unavailable', {
          path,
          message: error instanceof Error ? error.message : String(error),
        })
        return null
      },
    )
    pending = attempt
    return attempt
  }

  return async function lookupIpCountry(
    ip: string | null | undefined,
  ): Promise<string | null> {
    if (!ip || isNonPublicAddress(ip)) return null
    const reader = await getReader()
    if (!reader) return null
    try {
      const code = reader.get(ip)?.country?.iso_code?.toUpperCase()
      return code && COUNTRY_CODE_RE.test(code) ? code : null
    } catch {
      return null
    }
  }
}

export const lookupIpCountry = createIpCountryLookup()
