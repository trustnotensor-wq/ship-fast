import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'

export type AiModuleRow = Doc<'aiModules'>

/**
 * The browser may use these identifiers to select a static parent-module
 * fallback, but must never receive executable module source. In particular,
 * this projection also quarantines `compiledJs` on rows created before the
 * sandbox boundary existed.
 */
export type AiModuleViewerRecord = Pick<
  AiModuleRow,
  'moduleName' | 'parentModule' | 'description'
>

export function serializeAiModuleForViewer(
  module: AiModuleRow,
): AiModuleViewerRecord {
  return {
    moduleName: module.moduleName,
    parentModule: module.parentModule,
    description: module.description,
  }
}

export type UpsertAiModuleInput = {
  sessionId: Id<'sessions'>
  moduleName: string
  parentModule: string
  compiledJs: string
  description: string
}

/**
 * List all AI-generated modules for a session. Used by the GeneratedSourceViewer to
 * dynamically register AI modules in the library before rendering.
 */
export async function listSessionAiModules(
  ctx: QueryCtx,
  sessionId: Id<'sessions'>,
): Promise<AiModuleViewerRecord[]> {
  const rows = await ctx.db
    .query('aiModules')
    .withIndex('by_sessionId', (q) => q.eq('sessionId', sessionId))
    .collect()
  return rows.map(serializeAiModuleForViewer)
}

/**
 * Insert or update an AI-generated module for a session. If a module with
 * the same sessionId + moduleName already exists (re-edit), update it in
 * place. Otherwise insert a new row.
 */
export async function upsertSessionAiModule(
  ctx: MutationCtx,
  input: UpsertAiModuleInput,
): Promise<Id<'aiModules'>> {
  const now = Date.now()
  const existing = await ctx.db
    .query('aiModules')
    .withIndex('by_sessionId_moduleName', (q) =>
      q.eq('sessionId', input.sessionId).eq('moduleName', input.moduleName),
    )
    .unique()

  if (existing) {
    await ctx.db.patch(existing._id, {
      compiledJs: input.compiledJs,
      description: input.description,
      updatedAt: now,
    })
    return existing._id
  }

  return await ctx.db.insert('aiModules', {
    sessionId: input.sessionId,
    moduleName: input.moduleName,
    parentModule: input.parentModule,
    compiledJs: input.compiledJs,
    description: input.description,
    createdAt: now,
    updatedAt: now,
  })
}
