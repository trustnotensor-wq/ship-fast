#!/usr/bin/env node
/**
 * Download MaxMind GeoLite2-Country and install it at MAXMIND_DB_PATH.
 *
 *   MAXMIND_LICENSE_KEY=... MAXMIND_DB_PATH=/geoip/GeoLite2-Country.mmdb \
 *     node scripts/fetch-geolite.mjs
 *
 * Both variables are infrastructure config (the key lives in Infisical, never
 * in the repo). Dependency-free on purpose: it runs on a bare Node 22 image
 * next to the app volume, not inside the app image (scripts/ is not shipped).
 *
 * Steps: fetch the tar.gz and its published SHA-256, compare, extract the
 * .mmdb with `tar` into a fresh temp directory, sanity-check it, then rename
 * it into place atomically so the running app (which watches the file) never
 * sees a partial database.
 */
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'

const run = promisify(execFile)
const EDITION = 'GeoLite2-Country'
const DOWNLOAD_BASE = 'https://download.maxmind.com/app/geoip_download'
const MIN_DB_BYTES = 1_000_000
const METADATA_MARKER = Buffer.from('\xAB\xCD\xEFMaxMind.com', 'latin1')

const licenseKey = process.env.MAXMIND_LICENSE_KEY?.trim()
const targetPath = process.env.MAXMIND_DB_PATH?.trim()
  ? resolve(process.env.MAXMIND_DB_PATH.trim())
  : resolve('data/geoip/GeoLite2-Country.mmdb')

// Throw, never exit: process.exit() skips the `finally` that removes the temp
// directory, so every failure after mkdtemp used to leak a copy of the archive.
function fail(message) {
  throw new Error(message)
}

async function download(suffix) {
  const url = new URL(DOWNLOAD_BASE)
  url.searchParams.set('edition_id', EDITION)
  url.searchParams.set('license_key', licenseKey)
  url.searchParams.set('suffix', suffix)
  // Never print `url`: it carries the license key.
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) {
    fail(`MaxMind download (${suffix}) answered HTTP ${response.status}`)
  }
  return Buffer.from(await response.arrayBuffer())
}

/** The .mmdb metadata section names the database type after this marker. */
function looksLikeGeoliteCountry(database) {
  if (database.length < MIN_DB_BYTES) return false
  const markerAt = database.lastIndexOf(METADATA_MARKER)
  if (markerAt === -1) return false
  return database.subarray(markerAt).includes(Buffer.from(EDITION))
}

async function findFile(directory, name) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      const nested = await findFile(full, name)
      if (nested) return nested
    } else if (entry.name === name) {
      return full
    }
  }
  return null
}

if (!licenseKey) fail('MAXMIND_LICENSE_KEY is not set')

const workdir = await mkdtemp(join(tmpdir(), 'geolite-'))
try {
  const archive = await download('tar.gz')
  const published = (await download('tar.gz.sha256')).toString('utf8').trim()
  const expected = published.split(/\s+/)[0]?.toLowerCase()
  const actual = createHash('sha256').update(archive).digest('hex')
  if (!expected || expected !== actual) {
    fail('SHA-256 of the downloaded archive does not match the published value')
  }

  const archivePath = join(workdir, 'db.tar.gz')
  const extractDir = join(workdir, 'extract')
  await mkdir(extractDir)
  await writeFile(archivePath, archive)
  await run('tar', ['-xzf', archivePath, '-C', extractDir])

  const extracted = await findFile(extractDir, `${EDITION}.mmdb`)
  if (!extracted) fail(`${EDITION}.mmdb not found in the archive`)
  const database = await readFile(extracted)
  if (!looksLikeGeoliteCountry(database)) {
    fail(`extracted file is not a valid ${EDITION} database`)
  }

  await mkdir(dirname(targetPath), { recursive: true })
  const staged = `${targetPath}.${process.pid}.tmp`
  await writeFile(staged, database, { mode: 0o644 })
  await rename(staged, targetPath)
  console.log(
    `fetch-geolite: installed ${EDITION} (${database.length} bytes, sha256 ${actual.slice(0, 12)}…) at ${targetPath}`,
  )
} catch (error) {
  console.error(
    `fetch-geolite: ${error instanceof Error ? error.message : error}`,
  )
  process.exitCode = 1
} finally {
  await rm(workdir, { recursive: true, force: true })
}
