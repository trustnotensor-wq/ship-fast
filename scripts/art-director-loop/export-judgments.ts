/**
 * export-judgments — read-only export of every stored LLM vision-judge verdict
 * (`llmVisionJudges`, formerly `imageCritiques`) from the Convex deployments,
 * joined with the session brief and the judged preview screenshot.
 *
 *   bun scripts/art-director-loop/export-judgments.ts --env=all
 *   bun scripts/art-director-loop/export-judgments.ts --env=staging
 *
 * Secrets come from Infisical (`infisical export --env=<env>`); nothing is
 * written to Convex (only `convex data` reads and public query functions).
 * Output: data/judgments.jsonl and data/images/<deployment>/<sessionId>.png.
 *
 * `imageMayDifferFromJudged` is true when the stored screenshot cannot be
 * proven to show what the judge saw: no image, the image was rendered from a
 * session revision newer than the judgement, or the session was edited since.
 */
import { ConvexHttpClient } from 'convex/browser'
import { anyApi } from 'convex/server'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'

const deployments = ['dev', 'staging', 'prod'] as const
type Deployment = (typeof deployments)[number]

const dataDir = resolve(dirname(new URL(import.meta.url).pathname), 'data')
const outPath = join(dataDir, 'judgments.jsonl')
const baselinePath = resolve(
  dirname(new URL(import.meta.url).pathname),
  '../bench/results/baseline-120.json',
)
const baselineImagesDir = join(homedir(), 'Downloads/ship-fast-images')
const judgeTables = ['llmVisionJudges', 'imageCritiques'] as const

const findingSchema = z.object({
  directive: z.string(),
  verdict: z.string(),
  detail: z.string(),
})
const judgeRowSchema = z.object({
  _id: z.string(),
  sessionId: z.string(),
  provider: z.string(),
  model: z.string(),
  score: z.number(),
  findings: z.array(findingSchema),
  suggestion: z.string(),
  createdAt: z.number(),
})
const sessionRowSchema = z.object({
  _id: z.string(),
  prompt: z.string().optional(),
  updatedAt: z.number().optional(),
  createdAt: z.number(),
})
const imageRowSchema = z.object({
  sessionId: z.string(),
  cacheVersion: z.string(),
  updatedAt: z.number(),
})
const hitSchema = z.object({ url: z.string() }).nullable()
const baselineSchema = z.object({
  results: z.array(
    z.object({
      file: z.string(),
      prompt: z.string(),
      result: z.object({
        status: z.string(),
        verdict: z
          .object({
            score: z.number(),
            findings: z.array(findingSchema),
            suggestion: z.string(),
          })
          .optional(),
      }),
    }),
  ),
})

type Judgment = {
  source: string
  deployment: Deployment | 'local'
  sessionId: string | null
  createdAt: number | null
  provider: string | null
  model: string | null
  score: number
  findings: z.infer<typeof findingSchema>[]
  suggestion: string
  prompt: string | null
  imagePath: string | null
  imageStatus: string
  imageMayDifferFromJudged: boolean
}

const parseDotenv = (text: string): Map<string, string> =>
  new Map(
    text
      .split('\n')
      .map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')] as const),
  )

const run = async (
  cmd: string[],
  env: Record<string, string | undefined>,
): Promise<string> => {
  const proc = Bun.spawn(cmd, {
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  if (code !== 0)
    throw new Error(`${cmd.slice(0, 4).join(' ')} failed: ${err.slice(0, 300)}`)
  return out
}

const readTable = async <T>(
  table: string,
  schema: z.ZodType<T>,
  env: Record<string, string | undefined>,
): Promise<T[]> => {
  const out = await run(
    ['bunx', 'convex', 'data', table, '--limit', '9999', '--format', 'jsonl'],
    env,
  )
  const rows = out
    .split('\n')
    .filter((l) => l.trim().startsWith('{'))
    .map((l): unknown => JSON.parse(l))
  if (rows.length >= 9999) throw new Error(`${table}: hit the 9999 row cap`)
  return rows.map((r) => schema.parse(r))
}

const exportDeployment = async (
  deployment: Deployment,
): Promise<Judgment[]> => {
  const secrets = parseDotenv(
    await run(
      ['infisical', 'export', `--env=${deployment}`, '--format=dotenv'],
      {},
    ),
  )
  const deployKey = secrets.get('CONVEX_DEPLOY_KEY')
  const url = secrets.get('CONVEX_URL')
  if (!deployKey || !url)
    throw new Error(`${deployment}: missing CONVEX_DEPLOY_KEY/CONVEX_URL`)
  const env = { CONVEX_DEPLOY_KEY: deployKey, CONVEX_DEPLOYMENT: undefined }

  const judgeRows = (
    await Promise.all(
      judgeTables.map(async (table) =>
        (await readTable(table, judgeRowSchema, env)).map((row) => ({
          table,
          row,
        })),
      ),
    )
  ).flat()
  const sessions = new Map(
    (await readTable('sessions', sessionRowSchema, env)).map((s) => [s._id, s]),
  )
  const images = new Map(
    (await readTable('galleryPreviewImages', imageRowSchema, env)).map((i) => [
      i.sessionId,
      i,
    ]),
  )

  const client = new ConvexHttpClient(url)
  const imageDir = join(dataDir, 'images', deployment)
  mkdirSync(imageDir, { recursive: true })
  const fetched = new Map<string, { path: string | null; status: string }>()
  const fetchImage = async (sessionId: string) => {
    const image = images.get(sessionId)
    if (!image) return { path: null, status: 'no_gallery_image_row' }
    try {
      const hit = hitSchema.parse(
        await client.query(anyApi.gallery_preview_images.get, {
          sessionId,
          cacheVersion: image.cacheVersion,
        }),
      )
      if (hit === null)
        return { path: null, status: 'storage_unavailable_or_private' }
      const res = await fetch(hit.url, { signal: AbortSignal.timeout(4000) })
      if (!res.ok) return { path: null, status: `http_${res.status}` }
      const path = join(imageDir, `${sessionId}.png`)
      writeFileSync(path, new Uint8Array(await res.arrayBuffer()))
      return { path, status: 'fetched' }
    } catch (error) {
      return {
        path: null,
        status: `error:${error instanceof Error ? error.message.slice(0, 80) : 'unknown'}`,
      }
    }
  }
  const sessionIds = [...new Set(judgeRows.map(({ row }) => row.sessionId))]
  for (let i = 0; i < sessionIds.length; i += 6) {
    await Promise.all(
      sessionIds
        .slice(i, i + 6)
        .map(async (id) => fetched.set(id, await fetchImage(id))),
    )
  }

  return judgeRows.map(({ table, row }) => {
    const session = sessions.get(row.sessionId)
    const image = images.get(row.sessionId)
    const file = fetched.get(row.sessionId) ?? {
      path: null,
      status: 'not_attempted',
    }
    const sessionVersion = String(
      session?.updatedAt ?? session?.createdAt ?? '',
    )
    const mayDiffer =
      file.path === null ||
      image === undefined ||
      Number(image.cacheVersion) > row.createdAt ||
      image.cacheVersion !== sessionVersion
    return {
      source: `convex:${table}`,
      deployment,
      sessionId: row.sessionId,
      createdAt: row.createdAt,
      provider: row.provider,
      model: row.model,
      score: row.score,
      findings: row.findings,
      suggestion: row.suggestion,
      prompt: session?.prompt ?? null,
      imagePath: file.path,
      imageStatus: file.status,
      imageMayDifferFromJudged: mayDiffer,
    }
  })
}

const readBaseline = (): Judgment[] =>
  baselineSchema
    .parse(JSON.parse(readFileSync(baselinePath, 'utf8')))
    .results.flatMap((r) =>
      r.result.status === 'judged' && r.result.verdict
        ? [
            {
              source: 'bench-baseline',
              deployment: 'local' as const,
              sessionId: null,
              createdAt: null,
              provider: null,
              model: null,
              score: r.result.verdict.score,
              findings: r.result.verdict.findings,
              suggestion: r.result.verdict.suggestion,
              prompt: r.prompt,
              imagePath: join(baselineImagesDir, r.file),
              imageStatus: 'local_reference',
              imageMayDifferFromJudged: false,
            },
          ]
        : [],
    )

const main = async () => {
  const envArg =
    process.argv.find((a) => a.startsWith('--env='))?.slice(6) ?? 'all'
  const targets =
    envArg === 'all' ? deployments : deployments.filter((d) => d === envArg)
  if (targets.length === 0)
    throw new Error('--env must be dev|staging|prod|all')
  mkdirSync(dataDir, { recursive: true })

  const results = await Promise.allSettled(targets.map(exportDeployment))
  const rows: Judgment[] = []
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') rows.push(...result.value)
    else console.error(`${targets[i]}: ${String(result.reason)}`)
  })
  if (envArg === 'all') rows.push(...readBaseline())
  rows.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
  writeFileSync(outPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')

  for (const d of [
    ...targets,
    ...(envArg === 'all' ? (['local'] as const) : []),
  ]) {
    const subset = rows.filter((r) => r.deployment === d)
    const mean = subset.reduce((s, r) => s + r.score, 0) / (subset.length || 1)
    console.log(
      `${d}: rows=${subset.length} images=${subset.filter((r) => r.imagePath).length} flagged=${subset.filter((r) => r.imageMayDifferFromJudged).length} mean=${mean.toFixed(2)}`,
    )
  }
}

await main()
