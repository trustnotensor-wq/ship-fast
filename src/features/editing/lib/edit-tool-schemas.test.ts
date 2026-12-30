import { convertSchemaToJsonSchema } from '@tanstack/ai'
import { createCodeMode } from '@tanstack/ai-code-mode'
import { expect, test } from 'bun:test'
import { z } from 'zod'

import {
  INLINE_EDIT_TOOL_DEFINITIONS,
  INLINE_EDIT_TOOL_INPUT_SCHEMAS,
} from './inline-edit-tool-definitions.ts'

const codeModePrompt = () =>
  createCodeMode({
    // The driver is only used to execute code; the prompt is built without it.
    driver: {} as Parameters<typeof createCodeMode>[0]['driver'],
    tools: INLINE_EDIT_TOOL_DEFINITIONS.map((tool) =>
      tool.server(async () => ({})),
    ),
  }).systemPrompt

test('uses OpenAI-compatible schemas for every selected-element edit tool', () => {
  for (const schema of INLINE_EDIT_TOOL_INPUT_SCHEMAS) {
    const jsonSchema = z.toJSONSchema(schema)
    expect(JSON.stringify(jsonSchema)).not.toContain('oneOf')
    expect(JSON.stringify(jsonSchema)).not.toContain('anyOf')
  }
})

// Code mode shows the model TypeScript stubs generated from these schemas. The
// upstream generator rendered every enum as `string`, so the model guessed
// values (fixed by patches/@tanstack%2Fai-code-mode@0.4.19.patch). The stubs
// must carry the allowed values.
test('code-mode type stubs list the allowed enum values for edit tools', () => {
  expect(codeModePrompt()).toContain(
    'targetScope?: "element" | "section" | "page";',
  )
})

// A tool whose outputSchema is an open record renders as `Promise<{}>` (or
// `unknown`): the model then guesses the result shape and crashes reading it
// ("Cannot read properties of undefined (reading '0')" on staging). Every
// code-mode tool must declare its result fields.
test('every code-mode tool declares a typed result the model can read', () => {
  const prompt = codeModePrompt()
  for (const tool of INLINE_EDIT_TOOL_DEFINITIONS) {
    const output = convertSchemaToJsonSchema(tool.outputSchema) as {
      type?: string
      properties?: Record<string, unknown>
    }
    expect(output.type).toBe('object')
    expect(Object.keys(output.properties ?? {}).length).toBeGreaterThan(0)
    const outputType = `External_${tool.name}Output`
    expect(prompt).toContain(`interface ${outputType} {`)
    expect(prompt).toContain(`Promise<${outputType}>`)
  }
})

test('sends no union schema through the runtime tool converter', () => {
  for (const tool of INLINE_EDIT_TOOL_DEFINITIONS) {
    for (const schema of [tool.inputSchema, tool.outputSchema]) {
      const serialized = JSON.stringify(convertSchemaToJsonSchema(schema))
      expect(serialized).not.toContain('oneOf')
      expect(serialized).not.toContain('anyOf')
    }
  }
})
