import { writeFileSync } from 'node:fs'
import { runPlaygroundGeneration } from '../src/features/generation/server/generation-runner'
import type {
  GenerationPersistence,
  PersistCompleteGenerationInput,
} from '../src/features/generation/server/generation-runner'

let captured: PersistCompleteGenerationInput | null = null
const persistence: GenerationPersistence = {
  completeGeneration: async (input) => {
    captured = input
    return { previewVersion: 1 }
  },
  failGeneration: async (input) => {
    console.log('FAIL:', (input as { message?: string }).message)
    return null
  },
  persistSubpage: async () => null,
}

const t0 = Date.now()
const result = await runPlaygroundGeneration({
  sessionId: 'smoke-restored-1',
  prompt:
    'Build a premium landing page for "Solis", an artisan coffee subscription brand. Warm editorial design, product story, pricing, footer.',
  persistence,
})
const done = captured as PersistCompleteGenerationInput | null
console.log(
  JSON.stringify(
    {
      status: result.status,
      elapsedMs: Date.now() - t0,
      bytes: done?.source?.length ?? 0,
      model: done?.usage?.model,
      outputTokens: done?.usage?.outputTokens,
      cost: done?.cost,
    },
    null,
    2,
  ),
)
if (done?.source) writeFileSync('/tmp/smoke-restored.html', done.source)
