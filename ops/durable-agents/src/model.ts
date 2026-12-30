import {
  createModels,
  createProvider,
  type Model,
  type Models,
} from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { JUDGE_MODEL, MODEL, MODEL_FOR, type JobKind } from './config.ts'

type WaferModelConfig = typeof MODEL | typeof JUDGE_MODEL

function declare(config: WaferModelConfig): Model<'openai-completions'> {
  return {
    id: config.id,
    name: `${config.id} (Wafer)`,
    api: 'openai-completions',
    provider: config.provider,
    baseUrl: config.baseUrl,
    reasoning: true,
    input: ['text', 'image'],
    cost: { ...config.cost },
    contextWindow: config.contextWindow,
    maxTokens: config.maxTokens,
    compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
  }
}

/**
 * Wafer speaks the OpenAI chat-completions dialect. Neither Qwen3.8-27B
 * (reports, fixes) nor Kimi-K3 (verify, review) is in pi-ai's catalogue, so
 * both are declared here, on one provider with one key.
 */
export function createWaferModels(apiKey: string): Models {
  const models = createModels()
  models.setProvider(
    createProvider({
      id: MODEL.provider,
      name: 'Wafer',
      baseUrl: MODEL.baseUrl,
      auth: {
        apiKey: {
          name: 'Wafer API key',
          resolve: async () => ({ auth: { apiKey } }),
        },
      },
      models: [declare(MODEL), declare(JUDGE_MODEL)],
      api: openAICompletionsApi(),
    }),
  )
  return models
}

/** The pi-durable model reference for a run kind. */
export function agentModel(kind: JobKind) {
  const config = MODEL_FOR[kind]
  return { provider: config.provider, modelId: config.id } as const
}

/** Default model (reports, fixes), shown on `/health`. */
export const AGENT_MODEL = agentModel('debugall')
