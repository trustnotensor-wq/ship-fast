import { api } from '../../../../../convex/_generated/api'
import type { Id } from '../../../../../convex/_generated/dataModel'
import { hashSource } from '../../../../../convex/lib/source_hash'
import type { SitePageModule } from '@ship-fast/engine/site-model.js'
import { createLogger } from '@/lib/logger'
import type { SectionEditClient } from '../section-edit/types.ts'
import { runSiteEdit, type SiteEditModel } from './run-site-edit.ts'

const logger = createLogger('site-edit')

export type SiteEditHttpResult = {
  status: number
  body: Record<string, unknown>
  appliedUnits: number
}

const isHtmlDocument = (source: string) =>
  /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(source)

/** Every page module of the session; home-only sessions still work. */
export const loadSitePages = async (
  client: SectionEditClient,
  sessionId: string,
  homeSource: string | undefined,
): Promise<SitePageModule[]> => {
  const pages = (await client.query(api.sessions.getSitePages, {
    sessionId: sessionId as Id<'sessions'>,
  })) as Array<{ moduleKey: string; source: string }> | null
  const modules = (pages ?? []).filter((page) => isHtmlDocument(page.source))
  if (modules.length > 0) return modules
  return homeSource && isHtmlDocument(homeSource)
    ? [{ moduleKey: 'home', source: homeSource }]
    : []
}

/**
 * Site-scope (and non-home page) AI edit: run the unit engine on every page
 * module, then persist the changed pages atomically as one preview version.
 */
export const runAndPersistSiteEdit = async ({
  anonymousOwnerSecret,
  client,
  expectedPreviewVersion,
  homeSource,
  instruction,
  model,
  activeRoute,
  recentInstructions,
  selectionText,
  sessionId,
  modules: loadedModules,
}: {
  anonymousOwnerSecret: string | undefined
  client: SectionEditClient
  /** Page modules already loaded by the caller. */
  modules?: SitePageModule[]
  expectedPreviewVersion: number | undefined
  homeSource: string | undefined
  instruction: string
  model: SiteEditModel
  activeRoute?: string
  recentInstructions?: readonly string[]
  selectionText?: string
  sessionId: string
}): Promise<SiteEditHttpResult> => {
  const modules =
    loadedModules ?? (await loadSitePages(client, sessionId, homeSource))
  if (modules.length === 0 || expectedPreviewVersion === undefined) {
    return {
      status: 422,
      body: {
        code: 'site_edit_unsupported',
        error: 'This site has no editable pages yet.',
      },
      appliedUnits: 0,
    }
  }
  const startedAt = Date.now()
  const outcome = await runSiteEdit({
    modules,
    instruction,
    activeRoute,
    selectionText,
    recentInstructions,
    model,
  })
  const trace = {
    sessionId,
    mode: outcome.mode,
    recipe: outcome.recipe,
    modelCalls: outcome.modelCalls,
    // "token" keys are redacted by the logger; this is a size estimate.
    contextSizeEstimate: outcome.contextTokens,
    batches: outcome.batches,
    targets: outcome.scope.targets
      .filter((target) => target.tier === 'P0')
      .map((target) => target.unitId)
      .slice(0, 12),
    elapsedMs: Date.now() - startedAt,
  }
  if (!outcome.ok) {
    logger.warn('site edit not applied', {
      ...trace,
      reason: outcome.reason,
      errors: outcome.errors.slice(0, 5),
    })
    return {
      status: 422,
      body: {
        code: 'site_edit_unsupported',
        error:
          outcome.reason === 'declined'
            ? outcome.message
            : 'The requested site edit could not be applied safely.',
      },
      appliedUnits: 0,
    }
  }
  const result = (await client.mutation(api.sessions.applySitePageEdits, {
    sessionId: sessionId as Id<'sessions'>,
    anonymousOwnerSecret,
    serverSecret: process.env.SHARE_BONUS_MUTATION_SECRET,
    expectedPreviewVersion,
    instruction,
    targetLabel: outcome.unitIds.join(', ').slice(0, 300),
    pages: outcome.pages.map((page) => ({
      moduleKey: page.moduleKey,
      baseSourceHash: hashSource(page.before),
      source: page.after,
    })),
  })) as { previewVersion: number; saved: boolean; changedModuleKeys: string[] }
  logger.info('site edit applied', {
    ...trace,
    units: outcome.unitIds,
    pages: result.changedModuleKeys,
    previewVersion: result.previewVersion,
  })
  return {
    status: 200,
    body: {
      mode: 'site-units',
      applied: outcome.edits.length,
      previewVersion: result.previewVersion,
      activeRoute,
      pages: result.changedModuleKeys,
      units: outcome.unitIds,
      results: [
        {
          tool: outcome.recipe ? `recipe:${outcome.recipe}` : 'siteUnitEdit',
          sessionId,
          previewVersion: result.previewVersion,
          saved: result.saved,
          ...(activeRoute ? { activeRoute } : {}),
        },
      ],
    },
    appliedUnits: outcome.unitIds.length,
  }
}
