import {
  applyImageSwap,
  applyPreviewTextEdit,
  applySectionHtmlReplace,
  applyStyleEdit,
  applyVarReplace,
} from '../../../../../convex/lib/session/session_edit_helpers'
import type { InspectorSelection } from '@/features/editing/element-path'
import {
  buildElementDeleteCommand,
  buildElementInsertCommand,
  buildImageRemoveCommand,
  buildImageReplaceCommand,
  buildLinkEditCommand,
  buildSectionMoveCommand,
  buildSectionRewriteCommand,
  buildStyleApplyCommand,
  buildTextRewriteCommand,
  buildUndoCommand,
  type InlineEditPersistenceCommand,
} from '@/features/editing/lib/inline-edit-commands'
import {
  selectionElementVar,
  selectionHasAnchor,
  selectionImageAltAnchor,
  selectionImageSrcAnchor,
  selectionLinkHref,
  selectionScopedAnchor,
  selectionSectionAnchor,
  selectionStyleAnchor,
} from './prompts.ts'
import type {
  InlineEditBatchCommand,
  ResolveInlineStockImage,
} from './types.ts'

export class UnsafeInlineEditError extends Error {}

export function normalizeStyleApplyInput(
  input: Parameters<typeof buildStyleApplyCommand>[0],
  selection: InspectorSelection,
): Parameters<typeof buildStyleApplyCommand>[0] {
  if (input.targetScope && input.targetScope !== 'element') {
    const scopedAnchor = selectionScopedAnchor(selection, input.targetScope)
    if (scopedAnchor) {
      return {
        ...input,
        sourceAnchor: scopedAnchor,
        className: undefined,
        selector: undefined,
        targetLabel: input.targetLabel ?? scopedAnchor,
      }
    }
  }

  const selectedAnchor = selectionStyleAnchor(selection)
  const requestedAnchor =
    input.sourceAnchor ?? input.className ?? input.selector
  if (!requestedAnchor || selectionHasAnchor(selection, requestedAnchor)) {
    return input
  }
  return {
    ...input,
    sourceAnchor: selectedAnchor || input.sourceAnchor,
    className: undefined,
    selector: undefined,
    targetLabel:
      input.targetLabel === requestedAnchor
        ? selectedAnchor
        : input.targetLabel,
  }
}

export function normalizeElementDeleteInput(
  input: Parameters<typeof buildElementDeleteCommand>[0],
  selection: InspectorSelection,
): Parameters<typeof buildElementDeleteCommand>[0] {
  if (input.targetScope && input.targetScope !== 'element') {
    const scopedAnchor = selectionScopedAnchor(selection, input.targetScope)
    if (scopedAnchor) {
      return {
        ...input,
        sourceAnchor: scopedAnchor,
      }
    }
  }
  return input
}

export function normalizeImageReplaceInput(
  input: Parameters<typeof buildImageReplaceCommand>[0],
  selection: InspectorSelection,
): Parameters<typeof buildImageReplaceCommand>[0] {
  if (input.targetScope && input.targetScope !== 'element') {
    const scopedAnchor = selectionScopedAnchor(selection, input.targetScope)
    if (scopedAnchor) {
      return {
        ...input,
        sourceAnchor: scopedAnchor,
      }
    }
  }
  return input
}

export function normalizeImageRemoveInput(
  input: Parameters<typeof buildImageRemoveCommand>[0],
  selection: InspectorSelection,
): Parameters<typeof buildImageRemoveCommand>[0] {
  if (input.targetScope && input.targetScope !== 'element') {
    const scopedAnchor = selectionScopedAnchor(selection, input.targetScope)
    if (scopedAnchor) {
      return {
        ...input,
        sourceAnchor: scopedAnchor,
      }
    }
  }
  return input
}

function stockDimension(
  value: number | string | undefined,
  fallback: number,
): number {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.trim())
        : undefined
  return numeric !== undefined && Number.isFinite(numeric) && numeric > 0
    ? Math.round(numeric)
    : fallback
}

export function getStockImageDimensions(
  input: {
    width?: number | string
    height?: number | string
    targetScope?: 'element' | 'section' | 'page'
  },
  selection: InspectorSelection,
): { w: number; h: number } {
  const selectedWidth = Math.round(selection.boundingBox.width) || 800
  const selectedHeight = Math.round(selection.boundingBox.height) || 600

  if (input.targetScope && input.targetScope !== 'element') {
    const fallbackWidth = Math.max(selectedWidth, 1200)
    const fallbackHeight = Math.max(selectedHeight, 600)
    return {
      w: stockDimension(input.width, fallbackWidth),
      h: stockDimension(input.height, fallbackHeight),
    }
  }

  return {
    w: stockDimension(input.width, selectedWidth),
    h: stockDimension(input.height, selectedHeight),
  }
}

export const serializeInlineEditCommand = (
  command: InlineEditPersistenceCommand,
): InlineEditBatchCommand => {
  if (command.kind === 'createEdit') {
    return { kind: command.kind, args: command.args }
  }
  if (command.kind === 'applySectionEdit') {
    return { kind: command.kind, args: command.args }
  }
  throw new UnsafeInlineEditError(
    'Undo cannot be combined with another prompt edit.',
  )
}

export const candidateSourceForInlineCommand = (
  currentSource: string,
  command: InlineEditPersistenceCommand,
): string | undefined => {
  if (command.kind === 'restorePreviewVersion') return undefined

  if (command.kind === 'applySectionEdit') {
    if (command.args.replacementHtml !== undefined) {
      if (
        /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(
          command.args.replacementHtml,
        )
      ) {
        throw new UnsafeInlineEditError(
          'generated artifacts cannot be replaced with a complete HTML document.',
        )
      }
      if (command.args.beforeHtml === undefined) {
        if (command.args.replacementHtml === currentSource) {
          throw new UnsafeInlineEditError(
            'Generated edit did not change the current source.',
          )
        }
        return command.args.replacementHtml
      }
      const result = applySectionHtmlReplace(
        currentSource,
        command.args.beforeHtml,
        command.args.replacementHtml,
      )
      if (!result.replaced) {
        throw new UnsafeInlineEditError(
          'Selected section was not found in the current source.',
        )
      }
      if (result.html === currentSource) {
        throw new UnsafeInlineEditError(
          'Generated edit did not change the current source.',
        )
      }
      return result.html
    }

    if (command.args.replacementGeneratedSource !== undefined) {
      if (command.args.sectionVarName === undefined) {
        if (command.args.replacementGeneratedSource === currentSource) {
          throw new UnsafeInlineEditError(
            'Generated edit did not change the current source.',
          )
        }
        return command.args.replacementGeneratedSource
      }
      const result = applyVarReplace(
        currentSource,
        command.args.sectionVarName,
        command.args.replacementGeneratedSource,
      )
      if (!result.replaced) {
        throw new UnsafeInlineEditError(
          'Selected section was not found in the current source.',
        )
      }
      if (result.source === currentSource) {
        throw new UnsafeInlineEditError(
          'Generated edit did not change the current source.',
        )
      }
      return result.source
    }

    return currentSource
  }

  if (command.args.editType === 'style') {
    const result = applyStyleEdit(
      currentSource,
      command.args.beforeText,
      command.args.afterText,
      command.args.occurrenceIndex,
    )
    if (!result.replaced || result.html === currentSource) {
      throw new UnsafeInlineEditError(
        'Selected style target was not found in the current source.',
      )
    }
    return result.html
  }
  if (command.args.editType === 'image') {
    const result = applyImageSwap(
      currentSource,
      command.args.beforeText,
      command.args.afterText,
      command.args.occurrenceIndex,
    )
    if (!result.replaced || result.html === currentSource) {
      throw new UnsafeInlineEditError(
        'Selected image target was not found in the current source.',
      )
    }
    return result.html
  }
  if (
    command.args.beforeText === undefined ||
    command.args.afterText === undefined
  ) {
    throw new UnsafeInlineEditError(
      'Generated edit is missing a source target or replacement.',
    )
  }
  if (
    command.args.editType === 'ai_rewrite' &&
    command.args.afterHtml !== undefined
  ) {
    if (!currentSource.includes(command.args.beforeText)) {
      return currentSource
    }
    const candidate = currentSource
      .split(command.args.beforeText)
      .join(command.args.afterText)
    if (candidate === currentSource) {
      throw new UnsafeInlineEditError(
        'Generated edit did not change the current source.',
      )
    }
    return candidate
  }

  const result = applyPreviewTextEdit(
    currentSource,
    command.args.beforeText,
    command.args.afterText,
    command.args.occurrenceIndex,
  )
  if (!result.replaced) {
    return currentSource
  }
  if (result.html === currentSource) {
    throw new UnsafeInlineEditError(
      'Selected text was not changed in the current source.',
    )
  }
  return result.html
}

export async function buildServerInlineEditCommand({
  anonymousOwnerSecret,
  currentPreviewVersion,
  currentSource,
  input,
  instruction,
  resolveStockImage,
  selection,
  sessionId,
  toolName,
}: {
  anonymousOwnerSecret: string | undefined
  currentPreviewVersion?: number
  currentSource?: string
  input: unknown
  instruction: string
  resolveStockImage: ResolveInlineStockImage
  selection: InspectorSelection
  sessionId: string
  toolName: string
}): Promise<InlineEditPersistenceCommand> {
  const sourceAnchor =
    toolName === 'styleApply'
      ? selectionStyleAnchor(selection) ||
        selectionSectionAnchor(selection) ||
        selectionImageAltAnchor(selection) ||
        selectionImageSrcAnchor(selection) ||
        selection.textContent
      : toolName === 'imageReplace' || toolName === 'imageRemove'
        ? selectionImageAltAnchor(selection) ||
          selectionImageSrcAnchor(selection) ||
          selectionStyleAnchor(selection) ||
          selectionSectionAnchor(selection) ||
          selection.textContent
        : selectionStyleAnchor(selection) ||
          selectionImageAltAnchor(selection) ||
          selectionImageSrcAnchor(selection) ||
          selectionSectionAnchor(selection) ||
          selection.textContent
  const commandContext = {
    sessionId,
    anonymousOwnerSecret,
    currentSource,
    instruction,
    elementVar: selectionElementVar(selection) || undefined,
    linkHref: selectionLinkHref(selection) || undefined,
    selectedText: selection.textContent,
    sourceAnchor,
    selectionHtml: selection.outerHTML || undefined,
    selectedTag: selection.tag || undefined,
    currentPreviewVersion,
  }

  if (toolName === 'textRewrite') {
    return buildTextRewriteCommand(
      input as Parameters<typeof buildTextRewriteCommand>[0],
      commandContext,
    )
  }
  if (toolName === 'styleApply') {
    return buildStyleApplyCommand(
      normalizeStyleApplyInput(
        input as Parameters<typeof buildStyleApplyCommand>[0],
        selection,
      ),
      commandContext,
    )
  }
  if (toolName === 'imageReplace') {
    const imageInput = normalizeImageReplaceInput(
      input as Parameters<typeof buildImageReplaceCommand>[0],
      selection,
    )
    if (!imageInput.src && imageInput.query) {
      const dimensions = getStockImageDimensions(imageInput, selection)
      const resolved = await resolveStockImage({
        query: imageInput.query,
        alt: imageInput.alt ?? imageInput.query,
        ...dimensions,
      })
      return buildImageReplaceCommand(
        { ...imageInput, src: resolved.imageUrl },
        commandContext,
      )
    }
    return buildImageReplaceCommand(imageInput, commandContext)
  }
  if (toolName === 'imageRemove') {
    return buildImageRemoveCommand(
      normalizeImageRemoveInput(
        input as Parameters<typeof buildImageRemoveCommand>[0],
        selection,
      ),
      commandContext,
    )
  }
  if (toolName === 'linkEdit') {
    return buildLinkEditCommand(
      input as Parameters<typeof buildLinkEditCommand>[0],
      commandContext,
    )
  }
  if (toolName === 'elementDelete') {
    return buildElementDeleteCommand(
      normalizeElementDeleteInput(
        input as Parameters<typeof buildElementDeleteCommand>[0],
        selection,
      ),
      commandContext,
    )
  }
  if (toolName === 'sectionMove') {
    return buildSectionMoveCommand(
      input as Parameters<typeof buildSectionMoveCommand>[0],
      commandContext,
    )
  }
  if (toolName === 'sectionRewrite') {
    return buildSectionRewriteCommand(
      input as Parameters<typeof buildSectionRewriteCommand>[0],
      commandContext,
    )
  }
  if (toolName === 'undoLastEdit') {
    return buildUndoCommand(
      input as Parameters<typeof buildUndoCommand>[0],
      commandContext,
    )
  }
  if (toolName === 'elementInsert') {
    return buildElementInsertCommand(
      input as Parameters<typeof buildElementInsertCommand>[0],
      commandContext,
    )
  }
  throw new Error(`Unsupported inline editor tool: ${toolName}`)
}
