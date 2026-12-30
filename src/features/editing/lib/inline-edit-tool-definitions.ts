import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'

export const styleInputSchema = z.union([
  z.string(),
  z.record(z.string(), z.unknown()),
])
export const numberOrStringInputSchema = z.union([z.number(), z.string()])
export const booleanOrStringInputSchema = z.union([z.boolean(), z.string()])
export const targetScopeInputSchema = z.enum(['element', 'section', 'page'])
export const sectionMoveDirectionSchema = z.enum(['up', 'down'])

export const textRewriteInputSchema = z.object({
  beforeText: z.string().optional().meta({
    description: 'Exact current text to replace. Defaults to selected text.',
  }),
  afterText: z.string().meta({ description: 'Replacement text.' }),
  targetLabel: z.string().optional(),
  occurrenceIndex: numberOrStringInputSchema.optional(),
})

export const styleApplyInputSchema = z.object({
  sourceAnchor: z.string().optional(),
  className: z.string().optional(),
  selector: z.string().optional(),
  targetScope: targetScopeInputSchema.optional(),
  style: styleInputSchema,
  targetLabel: z.string().optional(),
  occurrenceIndex: numberOrStringInputSchema.optional(),
})

export const imageReplaceInputSchema = z
  .object({
    src: z.string().optional(),
    query: z.string().optional(),
    alt: z.string().optional(),
    width: numberOrStringInputSchema.optional(),
    height: numberOrStringInputSchema.optional(),
    sourceAnchor: z.string().optional(),
    targetScope: targetScopeInputSchema.optional(),
    occurrenceIndex: numberOrStringInputSchema.optional(),
  })
  .refine((input) => Boolean(input.src || input.query), {
    message: 'imageReplace requires src or query',
  })

export const imageRemoveInputSchema = z.object({
  sourceAnchor: z.string().optional(),
  targetScope: targetScopeInputSchema.optional(),
  alt: z.string().optional(),
  occurrenceIndex: numberOrStringInputSchema.optional(),
})

export const linkEditInputSchema = z.object({
  oldHref: z.string().optional(),
  href: z.string().optional(),
  label: z.string().optional(),
  target: z.union([z.string(), z.null()]).optional(),
  rel: z.string().optional(),
  openInNewTab: booleanOrStringInputSchema.optional(),
  noindex: booleanOrStringInputSchema.optional(),
  occurrenceIndex: numberOrStringInputSchema.optional(),
})

export const elementDeleteInputSchema = z.object({
  sourceAnchor: z.string().optional(),
  targetScope: targetScopeInputSchema.optional(),
  occurrenceIndex: numberOrStringInputSchema.optional(),
})

export const sectionMoveInputSchema = z.object({
  varName: z.string().optional(),
  direction: sectionMoveDirectionSchema,
})

export const sectionRewriteInputSchema = z
  .object({
    replacementHtml: z.string().optional(),
    replacementGeneratedSource: z.string().optional(),
    instruction: z.string().optional(),
  })
  .refine(
    (input) =>
      Boolean(input.replacementHtml || input.replacementGeneratedSource),
    {
      message:
        'sectionRewrite requires replacementHtml or replacementGeneratedSource',
    },
  )

export const elementInsertInputSchema = z.object({
  /** Component key from the insertable component registry (image, logo, heading, cta-button, etc.) */
  componentKey: z.string().meta({
    description:
      'Component key from the registry: image, logo, heading, paragraph, cta-button, badge, divider, spacer, icon-link',
  }),
  /** Direction to insert relative to the selected element */
  direction: z.enum(['left', 'right', 'above', 'below']).meta({
    description:
      'Where to place the new element relative to the selected element',
  }),
  /** Component props (e.g. src, alt, width for image; text for heading) */
  componentProps: z.record(z.string(), z.unknown()).optional().meta({
    description:
      'Props for the component — e.g. {src, alt, width, height} for image, {text, level} for heading',
  }),
  sourceAnchor: z.string().optional(),
  targetScope: targetScopeInputSchema.optional(),
  occurrenceIndex: numberOrStringInputSchema.optional(),
})

export const undoLastEditInputSchema = z.object({})

export const persistedInlineEditOutputSchema = z
  .object({
    sessionId: z.string(),
    previewVersion: z.number(),
    saved: z.boolean(),
    translatedEdit: z
      .object({
        locale: z.string(),
        sourceText: z.string(),
        translation: z.string(),
      })
      .optional(),
  })
  .passthrough()

// OpenAI-compatible structured-output providers reject union schemas after
// serializing them to JSON Schema `oneOf`. Keep the flexible schemas above for
// server-side parsing, but expose string-shaped scalar fields to the model.
// The command builders already normalize those string values into numbers and
// booleans where appropriate.
const toolScalarInputSchema = z.string()
const textRewriteToolInputSchema = textRewriteInputSchema.extend({
  occurrenceIndex: toolScalarInputSchema.optional(),
})
const styleApplyToolInputSchema = styleApplyInputSchema.extend({
  style: toolScalarInputSchema,
  occurrenceIndex: toolScalarInputSchema.optional(),
})
const imageReplaceToolInputSchema = imageReplaceInputSchema.safeExtend({
  width: toolScalarInputSchema.optional(),
  height: toolScalarInputSchema.optional(),
  occurrenceIndex: toolScalarInputSchema.optional(),
})
const imageRemoveToolInputSchema = imageRemoveInputSchema.extend({
  occurrenceIndex: toolScalarInputSchema.optional(),
})
const linkEditToolInputSchema = linkEditInputSchema.extend({
  target: toolScalarInputSchema.optional(),
  openInNewTab: toolScalarInputSchema.optional(),
  noindex: toolScalarInputSchema.optional(),
  occurrenceIndex: toolScalarInputSchema.optional(),
})
const elementDeleteToolInputSchema = elementDeleteInputSchema.extend({
  occurrenceIndex: toolScalarInputSchema.optional(),
})
const elementInsertToolInputSchema = elementInsertInputSchema.extend({
  occurrenceIndex: toolScalarInputSchema.optional(),
})

export const INLINE_EDIT_TOOL_INPUT_SCHEMAS = [
  textRewriteToolInputSchema,
  styleApplyToolInputSchema,
  imageReplaceToolInputSchema,
  imageRemoveToolInputSchema,
  linkEditToolInputSchema,
  elementDeleteToolInputSchema,
  sectionMoveInputSchema,
  sectionRewriteInputSchema,
  undoLastEditInputSchema,
  elementInsertToolInputSchema,
]

export const textRewriteToolDefinition = toolDefinition({
  name: 'textRewrite',
  description:
    'Rewrite selected text while preserving surrounding structure and icons.',
  inputSchema: textRewriteToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const styleApplyToolDefinition = toolDefinition({
  name: 'styleApply',
  description:
    'Apply CSS style changes to the selected element, enclosing section, or page. Put every declaration under style.',
  inputSchema: styleApplyToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const imageReplaceToolDefinition = toolDefinition({
  name: 'imageReplace',
  description:
    'Replace a selected image or selected background visual with a direct image URL or stock-image query.',
  inputSchema: imageReplaceToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const imageRemoveToolDefinition = toolDefinition({
  name: 'imageRemove',
  description:
    'Clear a selected image or background visual while keeping the element, section, or page in place.',
  inputSchema: imageRemoveToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const linkEditToolDefinition = toolDefinition({
  name: 'linkEdit',
  description:
    'Update a link href, label, target, rel, noindex, or new-tab behavior.',
  inputSchema: linkEditToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const elementDeleteToolDefinition = toolDefinition({
  name: 'elementDelete',
  description:
    'Hide the selected element when explicitly requested. Sets display:none — this does not remove the element from the page structure, only visually hides it.',
  inputSchema: elementDeleteToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const sectionMoveToolDefinition = toolDefinition({
  name: 'sectionMove',
  description: 'Move the selected generated section up or down.',
  inputSchema: sectionMoveInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const sectionRewriteToolDefinition = toolDefinition({
  name: 'sectionRewrite',
  description:
    'Replace the selected section with complete replacement HTML or Generated TSX only when smaller tools are insufficient.',
  inputSchema: sectionRewriteInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const undoLastEditToolDefinition = toolDefinition({
  name: 'undoLastEdit',
  description:
    "Revert the most recent edit on this page (yours or the user's manual edit), restoring the preview to the version immediately before it. Call this when the user asks to undo, revert, or go back to how a change looked before.",
  inputSchema: undoLastEditInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const elementInsertToolDefinition = toolDefinition({
  name: 'elementInsert',
  description:
    'Insert a new element (image, logo, heading, button, badge, etc.) to the left, right, above, or below the selected element. Use this when the user asks to add something next to or around the selected element.',
  inputSchema: elementInsertToolInputSchema,
  outputSchema: persistedInlineEditOutputSchema,
})

export const INLINE_EDIT_TOOL_DEFINITIONS = [
  textRewriteToolDefinition,
  styleApplyToolDefinition,
  imageReplaceToolDefinition,
  imageRemoveToolDefinition,
  linkEditToolDefinition,
  elementDeleteToolDefinition,
  sectionMoveToolDefinition,
  sectionRewriteToolDefinition,
  undoLastEditToolDefinition,
  elementInsertToolDefinition,
]
