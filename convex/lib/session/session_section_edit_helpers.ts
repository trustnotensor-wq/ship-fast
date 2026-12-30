import { compilePageSource } from './site_navigation_helpers'
import { ConvexError } from 'convex/values'

import type { Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import {
  assertCanMutateSession,
  getUserId,
  isUserAdmin,
} from './session_access_helpers'
import { upsertSessionAiModule } from './session_ai_module_helpers'
import { insertPreviewWithIndex } from './session_preview_index_helpers'
import { editedPreviewArtifactFields } from '../edited_preview_artifact_fields'
import {
  applyVarReplace,
  applySectionHtmlReplace,
} from './session_edit_helpers'
import {
  areExportPaywallsDisabled,
  checkExportEntitlementReadOnly,
} from './session_export_helpers'
import { scheduleSiteCssCompile } from '../site_css_schedule'

export type ApplySectionEditInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  expectedPreviewVersion?: number
  /** For HTML sessions: the replacement HTML. Full-document replacement when
   *  `beforeHtml` is omitted (the caller is responsible for validating it is
   *  actually a complete document); a section-scoped splice via `beforeHtml`
   *  otherwise. */
  replacementHtml?: string
  /** Anchor for a section-scoped `replacementHtml`: the ORIGINAL selected
   *  element/section's outerHTML, used to splice the replacement into the
   *  existing document instead of overwriting the whole page. The
   *  sectionRewrite AI tool only ever sees the selected section, so its
   *  output must never be trusted as a full-page replacement. */
  beforeHtml?: string
  /** For Generated sessions: the patched generated source (with AI module reference). */
  replacementGeneratedSource?: string
  /** Anchor for a section-scoped `replacementGeneratedSource`: the Generated
   *  source variable name (e.g. "home_hero") whose assignment line should be
   *  replaced. Same rationale as `beforeHtml` — the sectionRewrite AI tool
   *  only sees the selected section, so its output must never be trusted as
   *  the entire document source. Omitted only by the AI-module path, which
   *  already computes a full, valid patched source. */
  sectionVarName?: string
  /** For Generated sessions: the AI module to store. */
  aiModule?: {
    moduleName: string
    parentModule: string
    compiledJs: string
    description: string
  }
  /** User's prompt for this edit. */
  instruction: string
}

/**
 * AI edits are Pro-only (like exports + translation). Callers run the
 * ownership check first; this verifies the owner has an active Pro
 * subscription or credits. Admin / paywall-disabled / auth-disabled bypass.
 */
export async function assertAiEditEntitlement(
  ctx: MutationCtx,
  sessionId: Id<'sessions'>,
) {
  if (areExportPaywallsDisabled()) return
  const isAdmin = await isUserAdmin(ctx)
  if (isAdmin) return
  const userId = await getUserId(ctx)
  // A free owner's refinement (anonymous or signed in) was admitted on the
  // site's one free refinement by `reserveInlineEditBudget`, which wrote the
  // active reservation this edit runs under. Ownership is asserted by the
  // caller (`assertCanMutateSession`).
  const reservations = await ctx.db
    .query('aiEditReservations')
    .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
    .order('desc')
    .take(5)
  if (reservations.some((reservation) => reservation.status === 'active')) {
    return
  }
  const entitlement = await checkExportEntitlementReadOnly(ctx, userId, isAdmin)
  if (entitlement.status !== 'ready') {
    throw new ConvexError({
      code: 'PAYMENT_REQUIRED',
      message:
        entitlement.message ?? 'Subscribe to Pro to use AI inline edits.',
    })
  }
}

/**
 * Apply an AI section edit to the session's artifacts: patch preview.html +
 * homeModule.source, bump previewVersion + updatedAt, record the edit, and
 * (for Generated) store the AI module.
 */
export async function applySectionEditToArtifacts(
  ctx: MutationCtx,
  args: ApplySectionEditInput,
  now = Date.now(),
) {
  const session = await ctx.db.get(args.sessionId)

  if (session === null) {
    throw new ConvexError({
      code: 'NOT_FOUND',
      message: 'Session not found',
    })
  }

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  await assertAiEditEntitlement(ctx, args.sessionId)

  // Fetch current artifacts
  const [homeModule, latestPreview] = await Promise.all([
    ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', args.sessionId).eq('moduleKey', 'home'),
      )
      .first(),
    ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .order('desc')
      .first(),
  ])

  if (latestPreview === null) {
    throw new ConvexError({
      code: 'PREVIEW_NOT_READY',
      message: 'Preview is not ready',
    })
  }

  if (
    args.expectedPreviewVersion !== undefined &&
    latestPreview.version !== args.expectedPreviewVersion
  ) {
    throw new ConvexError({
      code: 'STALE_EDIT',
      message: 'Preview changed before this validated edit could be saved.',
    })
  }

  const replacementIsCompleteHtmlDocument =
    args.replacementHtml !== undefined &&
    /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(args.replacementHtml)

  if (
    latestPreview.html?.trim() &&
    args.replacementHtml !== undefined &&
    (args.beforeHtml === undefined || replacementIsCompleteHtmlDocument)
  ) {
    throw new ConvexError({
      code: 'ARTIFACT_TYPE_MISMATCH',
      message:
        'generated artifacts cannot be replaced with a complete HTML document.',
    })
  }

  const nextPreviewVersion = latestPreview.version + 1

  // Determine the new generated source
  let newSource = homeModule?.source

  if (args.replacementHtml !== undefined && args.beforeHtml !== undefined) {
    // Section-scoped rewrite (e.g. the sectionRewrite AI tool): the model
    // only ever saw the selected section, so its output must be spliced into
    // the existing document at that anchor — never trusted as the full page.
    const spliced = applySectionHtmlReplace(
      homeModule?.source ?? '',
      args.beforeHtml,
      args.replacementHtml,
    )
    if (!spliced.replaced) {
      throw new ConvexError({
        code: 'SECTION_NOT_FOUND',
        message:
          'Selected section was not found in the current preview. Reselect the section and try again.',
      })
    }
    if (homeModule !== null) {
      const sourceSpliced = applySectionHtmlReplace(
        homeModule.source,
        args.beforeHtml,
        args.replacementHtml,
      )
      newSource = await compilePageSource(ctx, {
        sessionId: args.sessionId,
        moduleKey: 'home',
        before: homeModule.source,
        after: sourceSpliced.replaced ? sourceSpliced.html : homeModule.source,
        now,
        rejectIntroducedDeadLinks: true,
      })
      await ctx.db.patch(homeModule._id, {
        source: newSource,
        status: 'succeeded',
        errorMessage: undefined,
        updatedAt: now,
      })
      await scheduleSiteCssCompile(ctx, newSource)
    }
  } else if (args.replacementHtml !== undefined) {
    // HTML session: replacement is the full page HTML
    if (homeModule !== null) {
      newSource = await compilePageSource(ctx, {
        sessionId: args.sessionId,
        moduleKey: 'home',
        before: homeModule.source,
        after: args.replacementHtml,
        now,
        rejectIntroducedDeadLinks: true,
      })
      await ctx.db.patch(homeModule._id, {
        source: newSource,
        status: 'succeeded',
        errorMessage: undefined,
        updatedAt: now,
      })
      await scheduleSiteCssCompile(ctx, newSource)
    }
  } else if (
    args.replacementGeneratedSource !== undefined &&
    args.sectionVarName !== undefined
  ) {
    // Section-scoped rewrite (e.g. the sectionRewrite AI tool): splice the
    // replacement into the existing source at the named variable's
    // assignment line — never trust it as the entire document source.
    if (homeModule === null) {
      throw new ConvexError({
        code: 'SECTION_NOT_FOUND',
        message: 'No generated source to rewrite for this session.',
      })
    }
    const spliced = applyVarReplace(
      homeModule.source,
      args.sectionVarName,
      args.replacementGeneratedSource,
    )
    if (!spliced.replaced) {
      throw new ConvexError({
        code: 'SECTION_NOT_FOUND',
        message:
          'Selected section was not found in the current source. Reselect the section and try again.',
      })
    }
    newSource = await compilePageSource(ctx, {
      sessionId: args.sessionId,
      moduleKey: 'home',
      before: homeModule.source,
      after: spliced.source,
      now,
      rejectIntroducedDeadLinks: true,
    })
    await ctx.db.patch(homeModule._id, {
      source: newSource,
      status: 'succeeded',
      errorMessage: undefined,
      updatedAt: now,
    })
    await scheduleSiteCssCompile(ctx, newSource)
  } else if (args.replacementGeneratedSource !== undefined) {
    // Generated session: patch the source, keep preview.html as-is
    // (the GeneratedSourceViewer will re-render from source on remount)
    newSource = args.replacementGeneratedSource
    if (homeModule !== null) {
      newSource = await compilePageSource(ctx, {
        sessionId: args.sessionId,
        moduleKey: 'home',
        before: homeModule.source,
        after: args.replacementGeneratedSource,
        now,
        rejectIntroducedDeadLinks: true,
      })
      await ctx.db.patch(homeModule._id, {
        source: newSource,
        status: 'succeeded',
        errorMessage: undefined,
        updatedAt: now,
      })
      await scheduleSiteCssCompile(ctx, newSource)
    }
    // For Generated, the preview.html is regenerated by the client on remount.
    // We store the patched source as the preview's generatedSource for reference.
  }

  // Store the AI module (Generated sessions only)
  if (args.aiModule) {
    await upsertSessionAiModule(ctx, {
      sessionId: args.sessionId,
      moduleName: args.aiModule.moduleName,
      parentModule: args.aiModule.parentModule,
      compiledJs: args.aiModule.compiledJs,
      description: args.aiModule.description,
    })
  }

  // Insert new preview version
  await insertPreviewWithIndex(ctx, {
    sessionId: args.sessionId,
    version: nextPreviewVersion,
    ...editedPreviewArtifactFields(latestPreview, newSource),
    siteSpecJson: latestPreview.siteSpecJson,
    source: 'edit',
    createdAt: now,
  })

  // Bump session preview version
  await ctx.db.patch(args.sessionId, {
    previewVersion: nextPreviewVersion,
    updatedAt: now,
  })

  // Record edit
  await ctx.db.insert('edits', {
    sessionId: args.sessionId,
    previewVersion: nextPreviewVersion,
    editType: 'ai_rewrite',
    instruction: args.instruction,
    afterHtml: args.replacementHtml,
    createdAt: now,
    userId: session.userId,
  })

  // Emit preview reload event
  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'preview_reload',
    message: 'AI section edit applied',
    previewVersion: nextPreviewVersion,
    createdAt: now,
  })

  return {
    sessionId: args.sessionId,
    previewVersion: nextPreviewVersion,
    saved: true,
  }
}
