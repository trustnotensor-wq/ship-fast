/**
 * journey-mock-llm.ts — OpenAI-compatible stub for journey tests.
 *
 * Journey tests must exercise the real generation pipeline without paying a
 * provider on every run. The app already routes every outbound provider call
 * through a `*_HOST` value (GROQ_HOST, OPENROUTER_HOST, CEREBRAS_HOST,
 * NVIDIA_HOST, POLLINATIONS_HOST), so pointing those at this server swaps the
 * socket and nothing else: the engine still runs its one real code path, the
 * moderation gate still runs, the structural validator still runs.
 *
 * It answers the two shapes the money path uses:
 *   - the moderation classifier  (Groq   `/openai/v1/chat/completions`)
 *   - homepage generation        (OpenRouter `/api/v1/chat/completions`)
 * plus the generic `/v1/chat/completions` used by Cerebras/NVIDIA/Pollinations.
 *
 * Scenarios let a flow drive the unhappy paths (blocked content, provider
 * failure, slow provider) without special-casing anything in the product.
 *
 *   bun scripts/journey/journey-mock-llm.ts --port 4010
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const MODERATION_MODEL = 'openai/gpt-oss-safeguard-20b'

const goldenHtml = readFileSync(
  fileURLToPath(
    new URL(
      '../../__fixtures__/journey/llm/homepage.golden.html',
      import.meta.url,
    ),
  ),
  'utf8',
)

type ModerationScenario = 'safe' | 'blocked' | 'unavailable'
type GenerationScenario = 'ok' | 'error' | 'slow' | 'invalid'

type Scenario = {
  moderation: ModerationScenario
  generation: GenerationScenario
  category: string
  slowMs: number
}

function defaultScenario(): Scenario {
  return {
    moderation: 'safe',
    generation: 'ok',
    category: 'other_policy_violation',
    slowMs: 5_000,
  }
}

let scenario = defaultScenario()
const calls: Array<{ kind: string; model: string; at: string }> = []

function parseArgPort(): number {
  const index = process.argv.indexOf('--port')
  if (index !== -1 && process.argv[index + 1])
    return Number(process.argv[index + 1])
  return Number(process.env.JOURNEY_MOCK_PORT ?? 4010)
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function chatCompletion(content: string, finishReason = 'stop') {
  return {
    id: 'journey-mock',
    object: 'chat.completion',
    created: 0,
    model: 'journey-mock',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content },
        finish_reason: finishReason,
      },
    ],
    usage: {
      prompt_tokens: 1200,
      completion_tokens: 3400,
      total_tokens: 4600,
      cost: 0,
    },
  }
}

/**
 * The classifier sends "surface: x\n<field>: <value>". A blocked verdict is
 * only accepted when matchedField is one of the fields actually supplied, so
 * echo the first one back rather than guessing a name.
 */
function firstSuppliedField(userContent: string): string {
  for (const line of userContent.split('\n')) {
    if (line.startsWith('surface:')) continue
    const field = line.slice(0, line.indexOf(':')).trim()
    if (field.length > 0) return field
  }
  return 'prompt'
}

function moderationResponse(userContent: string): Response {
  if (scenario.moderation === 'unavailable')
    return new Response('mock provider unavailable', { status: 503 })

  const decision =
    scenario.moderation === 'blocked'
      ? {
          decision: 'blocked',
          category: scenario.category,
          matchedField: firstSuppliedField(userContent),
        }
      : { decision: 'safe', category: null, matchedField: null }

  return json(chatCompletion(JSON.stringify(decision)))
}

async function generationResponse(): Promise<Response> {
  if (scenario.generation === 'error')
    return new Response('mock provider error', { status: 500 })
  if (scenario.generation === 'invalid')
    return json(chatCompletion('<p>not a document</p>'))
  if (scenario.generation === 'slow')
    await new Promise((resolve) => setTimeout(resolve, scenario.slowMs))
  return json(chatCompletion(goldenHtml))
}

const port = parseArgPort()

Bun.serve({
  port,
  idleTimeout: 120,
  async fetch(request: Request) {
    const url = new URL(request.url)

    if (url.pathname === '/__health') return json({ ok: true, scenario })
    if (url.pathname === '/__calls') return json({ calls })
    if (url.pathname === '/__reset') {
      scenario = defaultScenario()
      calls.length = 0
      return json({ ok: true, scenario })
    }
    if (url.pathname === '/__control' && request.method === 'POST') {
      const patch: Partial<Scenario> = await request.json()
      scenario = { ...scenario, ...patch }
      return json({ ok: true, scenario })
    }

    if (!url.pathname.endsWith('/chat/completions'))
      return json({ error: `journey-mock-llm: unhandled ${url.pathname}` }, 404)

    const body: {
      model?: string
      models?: string[]
      messages?: Array<{ role: string; content: string }>
    } = await request.json()
    // The moderation classifier sends `models` (plural array, for OpenRouter
    // fallback) rather than `model` (singular). Accept both so the mock still
    // routes moderation calls correctly after commit 4f87f9bcb.
    const model = body.model ?? body.models?.[0] ?? 'unknown'
    const isModeration =
      model === MODERATION_MODEL ||
      (body.models?.includes(MODERATION_MODEL) ?? false)
    calls.push({
      kind: isModeration ? 'moderation' : 'generation',
      model,
      at: new Date().toISOString(),
    })

    if (isModeration) {
      const userContent =
        body.messages?.find((message) => message.role === 'user')?.content ?? ''
      return moderationResponse(userContent)
    }
    return generationResponse()
  },
})

console.log(`[journey-mock-llm] listening on http://127.0.0.1:${port}`)
console.log(`[journey-mock-llm] GROQ_HOST=http://127.0.0.1:${port}`)
console.log(`[journey-mock-llm] OPENROUTER_HOST=http://127.0.0.1:${port}/api`)
