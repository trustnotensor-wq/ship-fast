import { chat, fromSpecTokenUsage, maxIterations } from '@tanstack/ai'
import type {
  InferSchemaType,
  SchemaInput,
  Tool,
  TokenUsage,
} from '@tanstack/ai'
import { getProvider } from '../model-list.ts'
import { getAdapter } from '../model.ts'
import { talaasChat } from '../talaas.ts'
import { buildMessages, buildModelOptions } from './model-options.ts'
import type {
  GeneratedToolCall,
  GenerateWithToolsResult,
  ToolCallState,
} from './types.ts'

function parseToolInput(value: string): unknown {
  const trimmed = value.trim()
  if (!trimmed) return {}
  try {
    return JSON.parse(trimmed)
  } catch {
    return {}
  }
}

export async function once(
  modelId: string,
  system: string,
  user: string,
  signal: AbortSignal,
  maxTokens?: number,
  onUsage?: (usage: TokenUsage, modelId: string) => void,
  temperature?: number,
  useProviderSamplingDefaults?: boolean,
): Promise<string> {
  const ac = new AbortController()
  const onAbort = () => ac.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const provider = getProvider(modelId)
    const stream =
      provider === 'talaas'
        ? talaasChat(modelId, system, user, ac.signal)
        : chat({
            adapter: getAdapter(modelId),
            systemPrompts: [system],
            messages: buildMessages(modelId, user),
            modelOptions: buildModelOptions(
              modelId,
              maxTokens,
              temperature,
              useProviderSamplingDefaults,
            ),
            abortController: ac,
          })
    let text = ''
    let runError: string | null = null
    for await (const chunk of stream) {
      if (chunk.type === 'TEXT_MESSAGE_CONTENT' && chunk.delta)
        text += chunk.delta
      else if (chunk.type === 'RUN_FINISHED' && chunk.usage) {
        const usage = Array.isArray(chunk.usage)
          ? fromSpecTokenUsage(chunk.usage)
          : chunk.usage
        if (usage) onUsage?.(usage, modelId)
      } else if (chunk.type === 'RUN_ERROR')
        runError = chunk.message ?? 'run error'
    }
    if (runError && !text.trim()) throw new Error(runError)

    return text
  } catch (e) {
    console.error(e)
    throw e
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

export async function onceWithTools(
  modelId: string,
  system: string,
  user: string,
  tools: Tool[],
  signal: AbortSignal,
  onUsage?: (usage: TokenUsage, modelId: string) => void,
): Promise<GenerateWithToolsResult> {
  const provider = getProvider(modelId)
  if (provider === 'talaas') {
    return {
      text: await once(modelId, system, user, signal),
      toolCalls: [],
    }
  }

  const ac = new AbortController()
  const onAbort = () => ac.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const stream = chat({
      adapter: getAdapter(modelId),
      systemPrompts: [system],
      messages: buildMessages(modelId, user),
      tools,
      agentLoopStrategy: maxIterations(4),
      modelOptions: buildModelOptions(modelId),
      abortController: ac,
    })
    let text = ''
    let runError: string | null = null
    const activeToolCalls = new Map<string, ToolCallState>()
    const toolCalls: GeneratedToolCall[] = []

    for await (const chunk of stream) {
      const record = chunk as Record<string, unknown>
      if (chunk.type === 'TEXT_MESSAGE_CONTENT' && chunk.delta) {
        text += chunk.delta
      } else if (chunk.type === 'TOOL_CALL_START') {
        const id = String(record.toolCallId ?? '')
        const tool = String(record.toolCallName ?? record.toolName ?? '')
        if (id && tool) activeToolCalls.set(id, { id, tool, arguments: '' })
      } else if (chunk.type === 'TOOL_CALL_ARGS') {
        const id = String(record.toolCallId ?? '')
        const state = activeToolCalls.get(id)
        if (state) {
          state.arguments =
            typeof record.args === 'string'
              ? record.args
              : `${state.arguments}${String(record.delta ?? '')}`
        }
      } else if (chunk.type === 'TOOL_CALL_END') {
        const id = String(record.toolCallId ?? '')
        const state = activeToolCalls.get(id)
        const tool = String(
          record.toolCallName ?? record.toolName ?? state?.tool ?? '',
        )
        if (id && tool) {
          toolCalls.push({
            id,
            tool,
            input:
              record.input !== undefined
                ? record.input
                : parseToolInput(state?.arguments ?? ''),
          })
        }
        activeToolCalls.delete(id)
      } else if (chunk.type === 'RUN_ERROR') {
        runError = chunk.message ?? 'run error'
      } else if (chunk.type === 'RUN_FINISHED' && chunk.usage) {
        const usage = Array.isArray(chunk.usage)
          ? fromSpecTokenUsage(chunk.usage)
          : chunk.usage
        if (usage) onUsage?.(usage, modelId)
      }
    }
    if (runError && !text.trim() && toolCalls.length === 0) {
      throw new Error(runError)
    }

    return { text, toolCalls }
  } catch (e) {
    console.error(e)
    throw e
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

export async function onceStructuredWithTools<TSchema extends SchemaInput>(
  modelId: string,
  system: string,
  user: string,
  tools: Tool[],
  outputSchema: TSchema,
  signal: AbortSignal,
  maxTokens?: number,
): Promise<InferSchemaType<TSchema>> {
  const provider = getProvider(modelId)
  if (provider === 'talaas') {
    throw new Error('structured tool generation is not supported by talaas')
  }

  const ac = new AbortController()
  const onAbort = () => ac.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return (await chat({
      adapter: getAdapter(modelId),
      systemPrompts: [system],
      messages: buildMessages(modelId, user),
      tools,
      outputSchema,
      agentLoopStrategy: maxIterations(4),
      modelOptions: buildModelOptions(modelId, maxTokens),
      abortController: ac,
    })) as InferSchemaType<TSchema>
  } catch (e) {
    console.error(e)
    throw e
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

export async function onceStream(
  modelId: string,
  system: string,
  user: string,
  signal: AbortSignal,
  onLine: (line: string) => void,
): Promise<string> {
  const ac = new AbortController()
  const onAbort = () => ac.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const provider = getProvider(modelId)
    const stream =
      provider === 'talaas'
        ? talaasChat(modelId, system, user, ac.signal)
        : chat({
            adapter: getAdapter(modelId),
            systemPrompts: [system],
            messages: buildMessages(modelId, user),
            modelOptions: buildModelOptions(modelId),
            abortController: ac,
          })
    let text = ''
    let lineBuffer = ''
    let runError: string | null = null
    for await (const chunk of stream) {
      if (chunk.type === 'TEXT_MESSAGE_CONTENT' && chunk.delta) {
        text += chunk.delta
        lineBuffer += chunk.delta
        // Emit complete lines as they arrive
        let nl: number
        while ((nl = lineBuffer.indexOf('\n')) !== -1) {
          const line = lineBuffer.slice(0, nl)
          lineBuffer = lineBuffer.slice(nl + 1)
          onLine(line)
        }
      } else if (chunk.type === 'RUN_ERROR') {
        runError = chunk.message ?? 'run error'
      }
    }
    // Flush any remaining partial line
    if (lineBuffer.length > 0) {
      onLine(lineBuffer)
    }
    if (runError && !text.trim()) throw new Error(runError)

    return text
  } catch (e) {
    console.error(e)
    throw e
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}
