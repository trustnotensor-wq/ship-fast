/**
 * Copy finished public generations from one deployment's gallery into
 * another's (staging → production), via convex/showcaseTransfer.ts.
 *
 * Two phases so each runs under ONE environment's secrets and the bundle can be
 * inspected before anything is written:
 *
 *   # 1. Export from the source (staging) into a local bundle directory
 *   infisical run --env=staging -- bun scripts/showcase-transfer.ts export \
 *     --out ./showcase-bundle --ids id1,id2,...
 *
 *   # 2. Validate (no writes), then import into the target (production)
 *   infisical run --env=prod -- bun scripts/showcase-transfer.ts import \
 *     --in ./showcase-bundle --dry-run
 *   infisical run --env=prod -- bun scripts/showcase-transfer.ts import \
 *     --in ./showcase-bundle
 *
 *   # Inspect / roll back on the target
 *   infisical run --env=prod -- bun scripts/showcase-transfer.ts list
 *   infisical run --env=prod -- bun scripts/showcase-transfer.ts remove \
 *     --source-deployment lovable-lark-258 --ids id1,id2
 *
 * Env: CONVEX_URL and SHARE_BONUS_MUTATION_SECRET (the shared server secret)
 * of whichever deployment the phase talks to. Imports are idempotent: a
 * re-run refreshes the same target session (keyed by source deployment +
 * source session id) instead of creating a duplicate.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { ConvexHttpClient } from 'convex/browser'

import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import {
  collectShowcaseProblems,
  collectShowcaseStorageUrls,
  deploymentNameFromUrl,
  sessionCacheVersion,
  type ShowcaseExport,
} from '../convex/lib/showcase_import_helpers'

type BlobRef = { file: string; contentType: string; size: number }
type BundleEntry = {
  export: ShowcaseExport
  thumbnail: (BlobRef & { cacheVersion: string }) | null
  storageBlobs: (BlobRef & { fromUrl: string })[]
}
type Manifest = {
  sourceDeployment: string
  exportedAt: string
  sessionIds: string[]
  skipped: { sessionId: string; reasons: string[] }[]
}

const argv = process.argv.slice(2)
const command = argv[0]
const flag = (name: string) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? undefined : argv[index + 1]
}
const hasFlag = (name: string) => argv.includes(`--${name}`)
const listFlag = (name: string) =>
  (flag(name) ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

const fail = (message: string): never => {
  console.error(`✖ ${message}`)
  process.exit(1)
}

const convexUrl = process.env.CONVEX_URL ?? fail('CONVEX_URL is required')
const secret =
  process.env.SHARE_BONUS_MUTATION_SECRET ??
  fail('SHARE_BONUS_MUTATION_SECRET is required')
const client = new ConvexHttpClient(convexUrl)
const deployment = deploymentNameFromUrl(convexUrl)

const download = async (url: string, file: string): Promise<BlobRef> => {
  const response = await fetch(url)
  if (!response.ok) fail(`download ${url} → HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  await writeFile(file, bytes)
  return {
    file: path.basename(file),
    contentType:
      response.headers.get('content-type') ?? 'application/octet-stream',
    size: bytes.byteLength,
  }
}

const upload = async (dir: string, blob: BlobRef): Promise<Id<'_storage'>> => {
  const uploadUrl = await client.mutation(
    api.showcaseTransfer.generateShowcaseUploadUrl,
    { secret },
  )
  const bytes = await readFile(path.join(dir, blob.file))
  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': blob.contentType },
    body: bytes,
  })
  if (!response.ok) fail(`upload ${blob.file} → HTTP ${response.status}`)
  const { storageId } = (await response.json()) as {
    storageId: Id<'_storage'>
  }
  return storageId
}

const exportCommand = async () => {
  const out = flag('out') ?? fail('--out <dir> is required')
  const ids = listFlag('ids')
  if (ids.length === 0) fail('--ids id1,id2,... is required')
  await mkdir(out, { recursive: true })

  const manifest: Manifest = {
    sourceDeployment: deployment,
    exportedAt: new Date().toISOString(),
    sessionIds: [],
    skipped: [],
  }
  for (const sessionId of ids) {
    const bundle = await client.query(
      api.showcaseTransfer.exportShowcaseSession,
      { secret, sessionId },
    )
    if (bundle === null) {
      manifest.skipped.push({ sessionId, reasons: ['not found'] })
      console.log(`– ${sessionId} SKIP not found`)
      continue
    }
    const storageUrls = collectShowcaseStorageUrls(bundle)
    // Storage URLs are re-uploaded on import, so they are not a problem here.
    const reasons = collectShowcaseProblems(bundle, new Set(storageUrls))
    if (reasons.length > 0) {
      manifest.skipped.push({ sessionId, reasons })
      console.log(`– ${sessionId} SKIP ${reasons.join('; ')}`)
      continue
    }

    const storageBlobs: BundleEntry['storageBlobs'] = []
    for (const [index, fromUrl] of storageUrls.entries()) {
      const blob = await download(
        fromUrl,
        path.join(out, `${sessionId}.blob-${index}`),
      )
      storageBlobs.push({ ...blob, fromUrl })
    }
    const thumbnail =
      bundle.thumbnail !== null &&
      bundle.thumbnail.cacheVersion === sessionCacheVersion(bundle.session)
        ? {
            ...(await download(
              bundle.thumbnail.url,
              path.join(out, `${sessionId}.thumb`),
            )),
            contentType: bundle.thumbnail.contentType,
            cacheVersion: bundle.thumbnail.cacheVersion,
          }
        : null

    const entry: BundleEntry = { export: bundle, thumbnail, storageBlobs }
    await writeFile(
      path.join(out, `${sessionId}.json`),
      JSON.stringify(entry, null, 2),
    )
    manifest.sessionIds.push(sessionId)
    console.log(
      `✔ ${sessionId} pages=${bundle.modules.map((m) => m.moduleKey).join(',')} thumbnail=${thumbnail ? 'yes' : 'no (regenerates on first view)'} blobs=${storageBlobs.length}`,
    )
  }
  await writeFile(
    path.join(out, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
  )
  console.log(
    `exported ${manifest.sessionIds.length}, skipped ${manifest.skipped.length} → ${out}`,
  )
}

const importCommand = async () => {
  const dir = flag('in') ?? fail('--in <dir> is required')
  const dryRun = hasFlag('dry-run')
  const manifest = JSON.parse(
    await readFile(path.join(dir, 'manifest.json'), 'utf8'),
  ) as Manifest
  const only = new Set(listFlag('ids'))
  const ids = manifest.sessionIds.filter(
    (id) => only.size === 0 || only.has(id),
  )
  console.log(
    `${dryRun ? '[dry-run] ' : ''}${manifest.sourceDeployment} → ${deployment}: ${ids.length} session(s)`,
  )

  let failures = 0
  for (const sessionId of ids) {
    const entry = JSON.parse(
      await readFile(path.join(dir, `${sessionId}.json`), 'utf8'),
    ) as BundleEntry
    const bundle = entry.export
    const problems = collectShowcaseProblems(
      bundle,
      new Set(entry.storageBlobs.map((blob) => blob.fromUrl)),
    )
    if (problems.length > 0) {
      failures += 1
      console.log(`✖ ${sessionId} ${problems.join('; ')}`)
      continue
    }
    if (dryRun) {
      console.log(
        `✔ ${sessionId} valid — would import pages=${bundle.modules.map((m) => m.moduleKey).join(',')} thumbnail=${entry.thumbnail ? 'yes' : 'no'} blobs=${entry.storageBlobs.length}`,
      )
      continue
    }

    try {
      const storageUrlRewrites = []
      for (const blob of entry.storageBlobs) {
        storageUrlRewrites.push({
          fromUrl: blob.fromUrl,
          storageId: await upload(dir, blob),
        })
      }
      const thumbnail =
        entry.thumbnail === null
          ? null
          : {
              storageId: await upload(dir, entry.thumbnail),
              contentType: entry.thumbnail.contentType,
              size: entry.thumbnail.size,
              cacheVersion: entry.thumbnail.cacheVersion,
            }
      const result = await client.mutation(
        api.showcaseTransfer.importShowcaseSession,
        {
          secret,
          sourceDeployment: manifest.sourceDeployment,
          sourceSessionId: bundle.sourceSessionId,
          session: bundle.session,
          modules: bundle.modules,
          preview: bundle.preview,
          siteSpec: bundle.siteSpec,
          edits: bundle.edits,
          runCompleted: bundle.runCompleted,
          thumbnail,
          storageUrlRewrites,
        },
      )
      console.log(
        `✔ ${sessionId} → ${result.targetSessionId} (${result.created ? 'created' : 'refreshed'}, ${result.modules} pages)`,
      )
    } catch (error) {
      failures += 1
      console.log(`✖ ${sessionId} ${String(error)}`)
    }
  }
  if (failures > 0) fail(`${failures} session(s) failed`)
}

const listCommand = async () => {
  const rows = await client.query(api.showcaseTransfer.listShowcaseImports, {
    secret,
  })
  for (const row of rows)
    console.log(
      `${row.sourceDeployment}/${row.sourceSessionId} → ${row.targetSessionId} (imported ${new Date(row.importedAt).toISOString()})`,
    )
  console.log(`${rows.length} imported showcase session(s) on ${deployment}`)
}

const removeCommand = async () => {
  const sourceDeployment =
    flag('source-deployment') ?? fail('--source-deployment is required')
  const ids = listFlag('ids')
  if (ids.length === 0) fail('--ids id1,id2,... is required')
  for (const sourceSessionId of ids) {
    const result = await client.mutation(
      api.showcaseTransfer.removeShowcaseImport,
      { secret, sourceDeployment, sourceSessionId },
    )
    console.log(
      `${result.removed ? '✔ removed' : '– not imported'} ${sourceSessionId}`,
    )
  }
}

const commands: Record<string, () => Promise<void>> = {
  export: exportCommand,
  import: importCommand,
  list: listCommand,
  remove: removeCommand,
}
await (
  commands[command ?? ''] ??
  (() => fail('usage: showcase-transfer.ts export|import|list|remove …'))
)()
