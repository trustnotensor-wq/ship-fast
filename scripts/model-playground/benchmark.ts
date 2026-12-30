import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { generateHomepage } from '../art-director-loop/generate'
import { CINEMATIC_MODEL } from '@/features/generation/sitegen/cinematic'
import { MODEL } from '@/features/generation/sitegen/ai'
import { NON_LATIN_SITEGEN_MODEL } from '@/features/generation/server/locale-contract'
import { buildFimCall } from '@/features/generation/sitegen/fim'

const GATEWAY_CHAT = 'https://ai-gateway.vercel.sh/v1/chat/completions'
const writerModels = new Set([MODEL, CINEMATIC_MODEL, NON_LATIN_SITEGEN_MODEL])
type Route = { provider: string; model: string; signal: AbortSignal }
type CallRecord = {
  startedAt: string
  elapsedMs: number
  phase: 'schema-call' | 'writer-call'
  requestHash: string
  request: Record<string, unknown>
  response: unknown
  status: number
  usage?: Record<string, unknown>
  costUsd?: number
  finalProvider?: string
}
const routeStore = new AsyncLocalStorage<Route>()
const calls: CallRecord[] = []
const nonGatewayLlmUrls = new Set<string>()
const realFetch = globalThis.fetch
const secretPattern =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{16,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?:Bearer\s+)[A-Za-z0-9._~+/-]{16,})\b/g
const sanitize = (value: unknown): unknown => {
  if (typeof value === 'string')
    return value.replace(secretPattern, '[REDACTED]')
  if (Array.isArray(value)) return value.map(sanitize)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, sanitize(item)]),
    )
  return value
}
const looksLikeLlm = (url: string) =>
  /\/(?:chat\/completions|responses|messages|completions|generateContent)(?:\?|$)/i.test(
    url,
  ) || /openrouter\.ai|api\.anthropic\.com|api\.openai\.com/i.test(url)

const overrideRoute = (
  body: Record<string, unknown>,
  route: Route,
): Record<string, unknown> => {
  const textOnlyMessages =
    Array.isArray(body.messages) &&
    body.messages.every(
      (message) =>
        typeof message === 'object' &&
        message !== null &&
        typeof Reflect.get(message, 'content') === 'string',
    )
  const isWriterCall =
    !body.response_format &&
    textOnlyMessages &&
    writerModels.has(String(body.model ?? ''))
  if (!isWriterCall) return body
  const providerOptions =
    body.providerOptions && typeof body.providerOptions === 'object'
      ? (body.providerOptions as Record<string, unknown>)
      : {}
  const gateway =
    providerOptions.gateway && typeof providerOptions.gateway === 'object'
      ? (providerOptions.gateway as Record<string, unknown>)
      : {}
  return {
    ...body,
    ...(isWriterCall ? { model: route.model } : {}),
    providerOptions: {
      ...providerOptions,
      gateway: { ...gateway, only: [route.provider] },
    },
  }
}

globalThis.fetch = (async (input, init) => {
  const route = routeStore.getStore()
  const url = input instanceof Request ? input.url : String(input)
  if (route && url !== GATEWAY_CHAT && looksLikeLlm(url)) {
    const safeUrl = String(sanitize(url.split('?')[0]))
    nonGatewayLlmUrls.add(safeUrl)
    throw new Error(`blocked non-Vercel LLM endpoint: ${safeUrl}`)
  }
  if (!route || url !== GATEWAY_CHAT || typeof init?.body !== 'string')
    return realFetch(input, init)

  const started = performance.now()
  const startedAt = new Date().toISOString()
  const original = JSON.parse(init.body) as Record<string, unknown>
  const request = overrideRoute(original, route)
  const signal = init.signal
    ? AbortSignal.any([init.signal, route.signal])
    : route.signal
  const serializedRequest = JSON.stringify(request)
  const requestHash = createHash('sha256')
    .update(serializedRequest)
    .digest('hex')
  let response: Response
  let responseBody: unknown
  try {
    response = await realFetch(input, {
      ...init,
      body: serializedRequest,
      signal,
    })
    const raw = await response.clone().text()
    try {
      responseBody = JSON.parse(raw)
    } catch {
      responseBody = raw
    }
  } catch (error) {
    calls.push({
      startedAt,
      elapsedMs: Math.round(performance.now() - started),
      phase: request.response_format ? 'schema-call' : 'writer-call',
      requestHash,
      request: sanitize(request) as Record<string, unknown>,
      response: {
        error: String(sanitize(error instanceof Error ? error.message : error)),
      },
      status: 0,
    })
    throw error
  }
  const { usage, choices } = (responseBody ?? {}) as {
    usage?: Record<string, unknown>
    choices?: {
      message?: {
        provider_metadata?: {
          gateway?: { routing?: { finalProvider?: string } }
        }
      }
    }[]
  }
  const finalProvider =
    choices?.[0]?.message?.provider_metadata?.gateway?.routing?.finalProvider
  calls.push({
    startedAt,
    elapsedMs: Math.round(performance.now() - started),
    phase: request.response_format ? 'schema-call' : 'writer-call',
    requestHash,
    request: sanitize(request) as Record<string, unknown>,
    response: sanitize(responseBody),
    status: response.status,
    usage,
    finalProvider,
    costUsd:
      usage?.cost !== undefined && Number.isFinite(Number(usage.cost))
        ? Number(usage.cost)
        : undefined,
  })
  return response
}) as typeof fetch

const selfCheck = () => {
  const fimRequest = buildFimCall('const left = ', '; return left;', 128)
  assert.equal(fimRequest.model, MODEL)
  assert.equal(fimRequest.maxTokens, 128)
  assert.ok(fimRequest.user.includes(JSON.stringify('const left = ')))
  assert.ok(fimRequest.user.includes(JSON.stringify('; return left;')))
  const input = {
    model: MODEL,
    max_tokens: 9,
    messages: [
      { role: 'system', content: 'write one page' },
      { role: 'user', content: 'make a product homepage' },
    ],
    providerOptions: {
      gateway: { order: ['old'], only: ['old'], trace: true },
      other: { keep: 1 },
    },
    reasoning: { enabled: false },
  }
  const output = overrideRoute(input, {
    provider: 'vercel-provider',
    model: 'candidate/model',
    signal: new AbortController().signal,
  })
  assert.equal(output.model, 'candidate/model')
  assert.deepEqual(output.providerOptions, {
    gateway: { order: ['old'], only: ['vercel-provider'], trace: true },
    other: { keep: 1 },
  })
  assert.equal(output.max_tokens, 9)
  assert.deepEqual(output.reasoning, { enabled: false })
  const schemaCall = { ...input, response_format: { type: 'json_schema' } }
  assert.deepEqual(
    overrideRoute(schemaCall, {
      provider: 'vercel-provider',
      model: 'candidate/model',
      signal: new AbortController().signal,
    }),
    schemaCall,
  )
  const stockVisionCall = {
    model: NON_LATIN_SITEGEN_MODEL,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'keep product photos' },
          {
            type: 'image_url',
            image_url: { url: 'https://example.com/photo.jpg' },
          },
        ],
      },
    ],
  }
  assert.deepEqual(
    overrideRoute(stockVisionCall, {
      provider: 'vercel-provider',
      model: 'candidate/model',
      signal: new AbortController().signal,
    }),
    stockVisionCall,
  )
  process.stdout.write('benchmark route self-check passed\n')
}

const options = Object.fromEntries(
  process.argv.slice(2).reduce<[string, string][]>((args, arg, index, all) => {
    if (arg === '--self-check') return args
    if (
      arg.startsWith('--') &&
      all[index + 1] &&
      !all[index + 1].startsWith('--')
    )
      args.push([arg.slice(2), all[index + 1]])
    return args
  }, []),
)
if (process.argv.includes('--self-check')) {
  selfCheck()
  process.exit(0)
}

for (const key of ['model', 'provider', 'brief', 'out'])
  if (!options[key]) throw new Error(`Missing --${key}`)
const repeat = Number(options.repeat ?? 1)
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 20)
  throw new Error('--repeat must be an integer from 1 to 20')
const briefPath = resolve(options.brief)
let brief = options.brief
try {
  brief = readFileSync(briefPath, 'utf8').trim()
} catch {
  brief = brief.trim()
}
if (!brief) throw new Error('--brief must contain text or name a readable file')
const outDir = resolve(options.out)
mkdirSync(outDir, { recursive: true })

const totalStarted = Date.now()
const safeName = (value: string) => value.replace(/[^a-zA-Z0-9._-]+/g, '_')
const cost = (records: CallRecord[]) => {
  let usd = 0
  let unknown = 0
  for (const call of records) {
    if (call.costUsd !== undefined) {
      usd += call.costUsd
      continue
    }
    unknown++
  }
  return { usd, unknown }
}
const totals = { costUsd: 0, unknownCostCalls: 0, elapsedMs: 0 }
const sourceFiles = [
  './benchmark.ts',
  '../art-director-loop/generate.ts',
  '../../src/features/generation/server/generation-runner.ts',
  '../../src/features/generation/server/locale-contract.ts',
  '../../src/features/generation/server/stock-vision-screen.ts',
  '../../src/features/generation/sitegen/ai.ts',
  '../../src/features/generation/sitegen/cinematic.ts',
  '../../src/features/generation/sitegen/fim.ts',
  '../../src/features/generation/sitegen/index.ts',
  '../../src/shared/narrow-viewport-runtime.ts',
]
const codeSha256 = Object.fromEntries(
  sourceFiles.map((file) => [
    file,
    createHash('sha256')
      .update(readFileSync(resolve(import.meta.dir, file)))
      .digest('hex'),
  ]),
)

for (let index = 1; index <= repeat; index++) {
  const iterationStarted = Date.now()
  const startCall = calls.length
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), 60_000)
  const originalRandom = Math.random
  let seed = [...brief].reduce(
    (sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0,
    7,
  )
  Math.random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x1_0000_0000
  }
  let html = ''
  let category = 'unknown'
  let error: string | undefined
  try {
    const result = await routeStore.run(
      {
        provider: options.provider,
        model: options.model,
        signal: controller.signal,
      },
      () =>
        generateHomepage(brief, { categoryOverrides: {} }, { maxRetries: 0 }),
    )
    if (!result.ok) throw new Error(result.error)
    html = result.html
    category = result.category
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
  } finally {
    Math.random = originalRandom
  }
  clearTimeout(deadline)
  const measuredCalls = calls.splice(startCall)
  const measuredCost = cost(measuredCalls)
  totals.costUsd += measuredCost.usd
  totals.unknownCostCalls += measuredCost.unknown
  const elapsedMs = Date.now() - iterationStarted
  totals.elapsedMs += elapsedMs
  const stem = `${safeName(basename(options.model))}-production-${String(index).padStart(2, '0')}`
  const record = {
    status: error ? 'failed' : 'complete',
    model: options.model,
    provider: options.provider,
    mode: 'production',
    repeat: index,
    brief,
    elapsedMs,
    under15Seconds: elapsedMs < 15_000,
    costUsd: measuredCost.unknown ? null : measuredCost.usd,
    knownCostUsd: measuredCost.usd,
    unknownCostCalls: measuredCost.unknown,
    costSource: 'Gateway response usage.cost only; unknown costs remain null',
    codeSha256,
    promptRepeatability:
      'brief plus seeded Math.random; preparation model output is regenerated per run and captured by request hash',
    completeDocument: /<\/html>/i.test(html) && /<body\b/i.test(html),
    category,
    error: error ? String(sanitize(error)) : null,
    nonGatewayLlmUrls: [...nonGatewayLlmUrls],
    callCount: measuredCalls.length,
    calls: measuredCalls,
    htmlBytes: new TextEncoder().encode(html).length,
  }
  writeFileSync(join(outDir, `${stem}.html`), html)
  writeFileSync(
    join(outDir, `${stem}.json`),
    `${JSON.stringify(record, null, 2)}\n`,
  )
  process.stdout.write(
    `${JSON.stringify({ file: stem, status: record.status, elapsedMs, costUsd: record.costUsd })}\n`,
  )
  if (controller.signal.aborted) break
}
writeFileSync(
  join(outDir, 'summary.json'),
  `${JSON.stringify({ model: options.model, provider: options.provider, mode: 'production', repeat, elapsedMs: Date.now() - totalStarted, totals, averageCostUsd: totals.unknownCostCalls ? null : totals.costUsd / repeat, codeSha256, nonGatewayLlmUrls: [...nonGatewayLlmUrls] }, null, 2)}\n`,
)
