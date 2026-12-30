/**
 * VPS-side generation handler — runs the Ship Fast engine in the warm VPS
 * Node process and writes results back to Convex via public mutations.
 *
 * The client subscribes to `getGenerationView` on Convex and separately
 * hits the VPS API route to start generation. All data flows VPS ↔ Convex
 * (server-to-server, fast network), not through the client.
 */
import type { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import type { Doc, Id } from '../../../../convex/_generated/dataModel'
import {
  generationDoneEvent,
  sendSharedNotification,
  buildPayload,
  llmVisionJudgeEvent,
  uploadSlackImageFile,
} from '../../../../convex/lib/slack_notifications_shared'
import { judgeGeneratedPreview } from './llm-vision-judge'
import {
  captureSiteScreens,
  type SiteScreens,
} from '@/features/gallery/server/html-ssr-capture'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { buildSlackSessionUrls } from '@/features/notifications/slack-links'
import { generateGalleryPreviewImage } from '@/features/gallery/server/gallery-preview-image-generation'
import { getModelConfigurationFailure } from '../../../../convex/generationConfig'
import { runPlaygroundGeneration } from './generation-runner'
import { classifyProviderError } from '@ship-fast/engine/llm/retry-policy.js'
import { resolveGenerationPreviewRevision } from './preview-revision'
import { createLogger } from '@/lib/logger'
import { formatMoodboardPromptBlock } from '@/features/session/services/moodboard'
import {
  analyzeDesignReference,
  formatDesignReferencePromptBlock,
} from '@/features/generation/server/design-reference-extractor'
import {
  readServerMutationSecret,
  SERVER_MUTATION_SECRET_ENV,
} from '@/lib/serverMutationSecret'

/**
 * Maps a thrown generation error onto a dead-letter classification. Exhausted
 * transient failures and quota exhaustion are worth replaying once the cause
 * clears; the rest are not.
 */
const classifyTerminalGenerationFailure = (error: unknown): string => {
  const classification = classifyProviderError(error)
  return classification === 'transient' ? 'transient_exhausted' : classification
}

async function buildGenerationPrompt(
  session: Doc<'sessions'>,
  log: ReturnType<typeof createLogger>,
): Promise<{ prompt: string; colorConstraint: string | null }> {
  if (session.cloneBrief && session.cloneBrief.trim().length > 0) {
    return { prompt: session.cloneBrief, colorConstraint: null }
  }

  const contextLines: string[] = []
  const moodboardLines = formatMoodboardPromptBlock(session.moodboard)
  // Collect all design reference URLs — both the singular
  // designReferenceUrl (from the moodboard URL input) and the plural
  // designReferenceUrls array.
  const designReferenceUrls = [
    ...(session.designReferenceUrls ?? []),
    ...(session.designReferenceUrl ? [session.designReferenceUrl] : []),
  ]
  const designReferenceNotes = session.designReferenceNotes?.trim()

  // Capture and analyze design reference URLs — extract actual colors
  // and fonts from the live site so the LLM can "see" the reference
  // instead of just getting a URL string it can't visit.
  // The analysis is returned as a separate colorConstraint so it can be
  // injected into the SYSTEM prompt as a hard rule, not buried in the
  // user message where the system prompt's own color philosophy overrides it.
  let colorConstraint: string | null = null
  for (const refUrl of designReferenceUrls) {
    try {
      log.info('design_reference_capture', { url: refUrl })
      const analysis = await analyzeDesignReference(refUrl)
      colorConstraint = formatDesignReferencePromptBlock(analysis)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      log.warn('design_reference_capture_failed', { url: refUrl, error: msg })
      // Fall back to just the URL string if capture fails
      contextLines.push(`Design reference URL: ${refUrl}`)
    }
  }

  if (session.cloneUrl !== undefined) {
    contextLines.push(`Clone/reference URL: ${session.cloneUrl}`)
  }

  if (designReferenceNotes !== undefined && designReferenceNotes.length > 0) {
    contextLines.push(`Design reference notes: ${designReferenceNotes}`)
  }

  contextLines.push(...moodboardLines)

  if (contextLines.length === 0) {
    return { prompt: session.prompt, colorConstraint }
  }

  const prompt = [
    session.prompt,
    '',
    'Generation context:',
    ...contextLines,
    'Use these references as aesthetic, content, and layout guidance. Preserve the user brief as the source of truth and do not copy protected text verbatim.',
  ].join('\n')

  return { prompt, colorConstraint }
}

export type StartVpsGenerationInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  /** Bearer token for Convex auth (Clerk JWT) */
  bearerToken?: string | null
  /** Prompt style for the generation engine (art-director default). */
  promptStyle?: 'simple' | 'art-director' | 'custom'
  /** Snapshot of the custom system prompt when promptStyle is 'custom'. */
  customSystemPrompt?: string
  /** Origin the request arrived on — accepted for caller compat; the
      restored pre-sitegen runner has no heal pass that would use it. */
  appOrigin?: string
  /** Optional client override for testing */
  clientOverride?: ConvexHttpClient
}

export type StartVpsGenerationResult = {
  status: 'started' | 'skipped' | 'failed'
  reason?: string
  message?: string
}

export async function startVpsGeneration(
  input: StartVpsGenerationInput,
): Promise<StartVpsGenerationResult> {
  const startedAt = Date.now()
  const stepTimings: Record<string, number> = {}
  let engineModel: string | undefined
  let generationCost: number | undefined
  const client = input.clientOverride ?? createRuntimeConvexHttpClient(120_000)
  if (input.bearerToken) client.setAuth?.(input.bearerToken)

  const log = createLogger('vps-gen', { sessionId: input.sessionId })

  let session: Doc<'sessions'> | null = null

  try {
    // 1. Load session from Convex
    const t_session_load = Date.now()
    session = (await client.query(api.sessions.getGenerationSessionPublic, {
      sessionId: input.sessionId,
      // The worker needs the unredacted document (owner email, IP bucket).
      secret: process.env.SHARE_BONUS_MUTATION_SECRET,
    })) as Doc<'sessions'> | null

    stepTimings.session_load = Date.now() - t_session_load
    log.info('session_load', { durationMs: stepTimings.session_load })

    if (session === null || session.deletedAt !== undefined) {
      log.info('skipped', { reason: 'session_not_found' })
      return { status: 'skipped', reason: 'session_not_found' }
    }

    if (session.cloneMode === true) {
      log.info('skipped', { reason: 'clone_mode' })
      return { status: 'skipped', reason: 'clone_mode' }
    }

    if ((session.previewVersion ?? 0) > 0) {
      log.info('skipped', { reason: 'preview_already_exists' })
      return { status: 'skipped', reason: 'preview_already_exists' }
    }

    // 2. Mark generation started
    const t_mark_started = Date.now()
    const startResult = await client.mutation(
      api.sessions.markGenerationStartedPublic,
      {
        sessionId: input.sessionId,
        anonymousOwnerSecret: input.anonymousOwnerSecret,
      },
    )
    stepTimings.mark_started = Date.now() - t_mark_started
    log.info('mark_started', { durationMs: stepTimings.mark_started })

    if (startResult?.started === false) {
      log.info('skipped', {
        reason: startResult.reason ?? 'generation_not_started',
      })
      return {
        status: 'skipped',
        reason: startResult.reason ?? 'generation_not_started',
      }
    }

    // 3. Check model config
    const modelConfigurationFailure = getModelConfigurationFailure()
    if (modelConfigurationFailure !== null) {
      throw new Error(modelConfigurationFailure)
    }

    // 4. Add status event (fire-and-forget — it only feeds the activity
    //    feed and must not block the engine start on a Convex round-trip).
    //    ConvexHttpClient queues mutations by default: bypass that queue so
    //    a slow telemetry request cannot hold homepage persistence behind it.
    void client
      .mutation(
        api.sessions.addGenerationEventPublic,
        {
          sessionId: input.sessionId,
          eventType: 'status',
          message: 'Running Ship Fast composition engine (VPS)',
          anonymousOwnerSecret: input.anonymousOwnerSecret,
        },
        { skipQueue: true },
      )
      .catch((err: unknown) => {
        log.warn('status_event_persist_failed', {
          error: err instanceof Error ? err.message : String(err),
        })
      })

    // 5. Run the generation engine (single-pass raw HTML,
    //    subpages are generated in the background after the homepage is
    //    visible to the user.
    const t_engine = Date.now()
    const { prompt: generationPrompt, colorConstraint } =
      await buildGenerationPrompt(session, log)
    const result = await runPlaygroundGeneration({
      sessionId: input.sessionId,
      prompt: generationPrompt,
      colorConstraint,
      preferredLanguage: session.preferredLanguage,
      anonymousOwnerSecret: input.anonymousOwnerSecret,
      promptStyle: input.promptStyle,
      customSystemPrompt: input.customSystemPrompt,
      persistence: {
        completeGeneration: async (completeInput) => {
          if (completeInput.usage?.model) {
            engineModel = completeInput.usage.model
          }
          const cost = completeInput.cost ?? completeInput.usage?.estimatedCost
          if (cost !== undefined) {
            generationCost = cost
          }
          const completed = await client.mutation(
            api.sessions.completeGenerationPublic,
            {
              sessionId: input.sessionId,
              anonymousOwnerSecret: input.anonymousOwnerSecret,
              siteSpecJson: completeInput.siteSpecJson,
              generatedSource: completeInput.source,
              compositionSpecJson: completeInput.compositionSpecJson,
              pendingSiteRoutes: completeInput.pendingSiteRoutes,
              tasks: completeInput.tasks,
              usage: completeInput.usage,
              cost: completeInput.cost,
              elapsed: Date.now() - startedAt,
              provider: engineModel ?? 'html-vps',
            },
          )
          return {
            previewVersion: completed.previewVersion ?? 1,
          }
        },
        failGeneration: async (failInput) => {
          await client.mutation(api.sessions.failGenerationPublic, {
            sessionId: input.sessionId,
            anonymousOwnerSecret: input.anonymousOwnerSecret,
            message: failInput.message,
            elapsed: Date.now() - startedAt,
          })
        },
        // Reconcile the cost once subpages/heal settle. completeGeneration
        // fires while they are still running, so the figure Slack first sees
        // covers the homepage only; this folds in the rest of the spend.
        finalizeCost: async (costInput) => {
          await client.mutation(api.sessions.finalizeGenerationCostPublic, {
            sessionId: input.sessionId,
            anonymousOwnerSecret: input.anonymousOwnerSecret,
            settledCost: costInput.settledCost,
            model: costInput.model,
            provider: costInput.provider,
            inputTokens: costInput.inputTokens,
            outputTokens: costInput.outputTokens,
            cachedInputTokens: costInput.cachedInputTokens,
            reasoningTokens: costInput.reasoningTokens,
            usageSource: costInput.usageSource,
          })
        },
        // Publish the stock photos retrieved before the homepage LLM call so
        // the intro loader shows real imagery while generation is still running.
        publishIntroImages: async ({ imageUrls }) => {
          await client.mutation(api.sessions.setGenerationIntroImagesPublic, {
            sessionId: input.sessionId,
            anonymousOwnerSecret: input.anonymousOwnerSecret,
            imageUrls,
          })
        },
        persistSubpage: async (subpageInput) => {
          await client.mutation(api.sessions.persistSubpagePublic, {
            sessionId: input.sessionId,
            anonymousOwnerSecret: input.anonymousOwnerSecret,
            moduleKey: subpageInput.moduleKey,
            source: subpageInput.source,
          })
        },
        settleSiteNavigation: async () =>
          await client.mutation(api.sessions.settleSiteNavigationPublic, {
            sessionId: input.sessionId,
            anonymousOwnerSecret: input.anonymousOwnerSecret,
          }),
      },
    })

    stepTimings.engine = Date.now() - t_engine
    log.info('engine_total', { durationMs: stepTimings.engine })

    if (result.status === 'failed') {
      log.warn('engine_failed', { message: result.message })
      return {
        status: 'failed',
        message: result.message,
      }
    }

    // 7. Add completion event (non-blocking — a failure here must not
    // mark the run as failed after completeGeneration already succeeded)
    void client
      .mutation(
        api.sessions.addGenerationEventPublic,
        {
          sessionId: input.sessionId,
          eventType: 'completed',
          message: 'Generation complete',
          anonymousOwnerSecret: input.anonymousOwnerSecret,
        },
        { skipQueue: true },
      )
      .catch((error: unknown) => {
        log.error('completion_event_failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      })
    stepTimings.total = Date.now() - startedAt
    log.info('generation_complete', {
      durationMs: stepTimings.total,
      model: engineModel,
      stepTimings,
    })

    // Keep the established Slack body. The locally captured PNG is first
    // cached in Convex, then its public storage URL is used by the existing
    // Block Kit image block. Slack never needs to reach localhost.
    const urls = buildSlackSessionUrls(input.sessionId)
    void (async () => {
      const event = generationDoneEvent({
        sessionId: input.sessionId,
        userId: session.userId,
        userName: session.ownerName,
        userEmail: session.ownerEmail,
        ipHash: session.anonymousClientIdHash,
        elapsedMs: stepTimings.total,
        provider: 'world',
        prompt: session.prompt,
        publicUrl: urls.publicUrl,
        privateUrl: urls.privateUrl,
        language: session.preferredLanguage,
        cost: generationCost,
        model: engineModel,
        sarvamConsumption: session.sarvamConsumption
          ? `${session.sarvamConsumption.charsProcessed} chars, ${session.sarvamConsumption.requestCount} requests, ₹${session.sarvamConsumption.costInr.toFixed(2)}`
          : undefined,
      })

      // Use the stable /api/images/:sessionId?v=:revision URL for the Slack
      // image — NOT the raw Convex storage URL. Slack caches the URL it
      // receives; a raw storage URL becomes 404 when the thumbnail is
      // regenerated and the old storage blob is deleted. The stable endpoint
      // always serves the current image bytes (200) regardless of regeneration.
      // The notification is sent even if thumbnail generation fails — without
      // the image — so the team always knows a generation happened.
      let imageUrl: string | undefined
      // ONE settled capture per generation (`captureSiteScreens`): its
      // thumbnail is the stored preview image (gallery + Slack) and its
      // full-width screens are what the vision judge scores — the same
      // moment of the same page, after the loader left.
      let screens: SiteScreens | null = null
      let previewPng: Uint8Array | null = null
      try {
        const revision = await resolveGenerationPreviewRevision(
          async (sessionId) =>
            await client.query(api.sessions.getGenerationSessionPublic, {
              secret: process.env.SHARE_BONUS_MUTATION_SECRET,
              sessionId,
            }),
          input.sessionId,
          session,
        )
        screens = await captureSiteScreens(input.sessionId)
        if (screens === null) {
          throw new Error('Browserless site capture unavailable')
        }
        previewPng = screens.thumbnail
        const previewImage = await generateGalleryPreviewImage(
          {
            anonymousOwnerSecret: input.anonymousOwnerSecret,
            cacheVersion: revision,
            sessionId: input.sessionId,
          },
          {
            // Bytes were already captured above — store them, never a
            // second Browserless capture per generation.
            capturePng: async () => {
              if (previewPng === null) {
                throw new Error('preview capture raced with upload')
              }
              return previewPng
            },
          },
        )
        if (previewImage.status === 'stored') {
          const baseUrl = (
            process.env.APP_BASE_URL ?? 'https://ship-fast.ai'
          ).replace(/\/+$/, '')
          // Slack fetches `image_url` attachments from ITS servers — a
          // localhost base URL can never render. Locally we skip the URL and
          // upload the captured bytes into the notification thread instead.
          const isLocalBase =
            /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[?::1\]?)/.test(baseUrl)
          if (!isLocalBase) {
            imageUrl = `${baseUrl}/api/images/${input.sessionId}?v=${revision}`
          }
        } else {
          log.warn('slack_image_cache_failed', {
            error: `Preview image status: ${previewImage.status}`,
          })
        }
      } catch (error) {
        log.warn('slack_image_cache_failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      }

      // Send the Slack notification and capture the message timestamp.
      // The ts is passed to the render server so it can reply directly
      // to this specific notification thread — no need to search for it.
      let slackTs: string | undefined
      try {
        const sent = imageUrl ? { ...event, imageUrl } : event
        const result = await sendSharedNotification(sent)
        if (result.sent && result.ts) {
          slackTs = result.ts
          // Persist the exact payload that was sent. When subpages and heal
          // settle, the settled cost is written back into THESE blocks in
          // place — the notification is never rebuilt or redesigned, so the
          // correction cannot degrade its layout.
          try {
            await client.mutation(
              api.sessions.storeGenerationSlackNotification,
              {
                sessionId: input.sessionId,
                anonymousOwnerSecret: input.anonymousOwnerSecret,
                ts: result.ts,
                blocks: buildPayload(sent, process.env).attachments ?? [],
              },
            )
          } catch (error) {
            log.warn('slack_notification_store_failed', {
              error: error instanceof Error ? error.message : String(error),
            })
          }
        }
      } catch (error) {
        log.warn('slack_notification_failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      }

      // Local dev: the image_url path was skipped because Slack cannot fetch
      // a localhost URL. Upload the captured PNG as a top-level message — a
      // threaded reply is collapsed and invisible on the notification, while
      // a top-level file share renders the screenshot in the channel like
      // production's inline image_url does.
      if (!imageUrl && previewPng && previewPng.byteLength > 0 && slackTs) {
        try {
          const uploaded = await uploadSlackImageFile({
            png: previewPng,
            filename: `preview-${input.sessionId}.jpg`,
            title: 'Generation preview',
          })
          if (!uploaded.sent) {
            log.warn('slack_image_upload_failed', {
              sessionId: input.sessionId,
              reason: uploaded.reason,
            })
          }
        } catch (error) {
          log.warn('slack_image_upload_failed', {
            sessionId: input.sessionId,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }

      // Trigger the render server to auto-generate the showcase video.
      // Non-blocking — a failure here must not affect the generation result.
      // Calls our own TanStack Start API route (/api/video/trigger), which
      // forwards to the render server via RENDER_SERVER_URL env var.
      // The slackTs lets the render server reply directly to the
      // "Generation Completed" notification without searching for it.
      try {
        const baseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3000'
        // Read through the shared helper (computed member access). A literal
        // `process.env.SHARE_BONUS_MUTATION_SECRET` here was baked to an empty
        // string by a build-time `define`, so this call shipped an empty secret
        // and /api/video/trigger answered 403 for every generation.
        const serverSecret = readServerMutationSecret()
        if (!serverSecret) {
          log.error('video_render_trigger_failed', {
            error: `${SERVER_MUTATION_SECRET_ENV} is not set in this deployment`,
          })
        }
        await fetch(`${baseUrl}/api/video/trigger`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(serverSecret
              ? { 'x-server-mutation-secret': serverSecret }
              : {}),
          },
          body: JSON.stringify({ sessionId: input.sessionId, slackTs }),
        })
        log.info('video_render_triggered', {
          sessionId: input.sessionId,
          slackTs,
        })
      } catch (error) {
        log.warn('video_render_trigger_failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      }

      // LLM vision judge — judge full-page screens of the generated site,
      // persist the verdict and its cost, and reply in the notification thread.
      // Analysis only: any failure here is logged and swallowed, never
      // affects the generation result.
      if (slackTs && previewPng && previewPng.byteLength > 0) {
        try {
          const serverSecret = readServerMutationSecret()
          if (!serverSecret) {
            throw new Error(`${SERVER_MUTATION_SECRET_ENV} is not set`)
          }
          const config = await client.query(
            api.featureFlags.getLlmVisionJudgeConfigQuery,
            { secret: serverSecret },
          )
          if (!config.enabled) {
            log.info('vision_judge_skipped', {
              sessionId: input.sessionId,
              reason: 'disabled',
            })
          } else {
            // Full-width screens of the whole page from the same settled
            // capture as the thumbnail (scroll-reveal painted, loader gone).
            const frames = screens?.frames ?? []
            const judged = await judgeGeneratedPreview({
              sessionId: input.sessionId,
              prompt: session.prompt,
              png: frames[0] ?? previewPng,
              belowFold: frames.slice(1),
              config,
            })
            if (judged.status === 'judged') {
              const stored = await client.mutation(
                api.sessions.storeLlmVisionJudge,
                {
                  sessionId: input.sessionId,
                  anonymousOwnerSecret: input.anonymousOwnerSecret,
                  provider: config.provider,
                  model: config.model,
                  score: judged.verdict.score,
                  findings: judged.verdict.findings,
                  suggestion: judged.verdict.suggestion,
                  promptTokens: judged.verdict.promptTokens,
                  completionTokens: judged.verdict.completionTokens,
                },
              )
              const posted = await sendSharedNotification(
                llmVisionJudgeEvent({
                  sessionId: input.sessionId,
                  provider: config.provider,
                  model: config.model,
                  score: judged.verdict.score,
                  findings: judged.verdict.findings,
                  suggestion: judged.verdict.suggestion,
                  costUsd: stored.costUsd,
                }),
                process.env,
                fetch,
                slackTs,
                // Broadcast: the verdict lands in the thread AND the channel,
                // so the score is visible without expanding the thread.
                true,
              )
              if (!posted.sent) {
                log.warn('vision_judge_post_failed', {
                  sessionId: input.sessionId,
                  reason: posted.reason,
                })
              }
            } else {
              log.warn('vision_judge_skipped', {
                sessionId: input.sessionId,
                reason: judged.reason,
              })
            }
          }
        } catch (error) {
          log.warn('vision_judge_failed', {
            sessionId: input.sessionId,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }
    })().catch((error: unknown) => {
      log.warn('slack_notification_failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })

    return { status: 'started' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Generation failed'
    const elapsed = Date.now() - startedAt

    try {
      await client.mutation(api.sessions.failGenerationPublic, {
        sessionId: input.sessionId,
        anonymousOwnerSecret: input.anonymousOwnerSecret,
        message,
        elapsed,
      })
    } catch (failErr) {
      log.error('fail_generation_persist_failed', {
        error: failErr instanceof Error ? failErr.message : String(failErr),
      })
    }

    try {
      await client.mutation(api.sessions.addGenerationEventPublic, {
        sessionId: input.sessionId,
        eventType: 'failed',
        message,
        anonymousOwnerSecret: input.anonymousOwnerSecret,
      })
    } catch (eventErr) {
      log.error('fail_event_persist_failed', {
        error: eventErr instanceof Error ? eventErr.message : String(eventErr),
      })
    }

    log.error('generation_failed', {
      durationMs: elapsed,
      message,
      classification: classifyTerminalGenerationFailure(error),
    })

    // The run is over and nothing else will retry it. Without this the failure
    // existed only in a log line and a session status — there was no queue an
    // operator could look at, and the dead-letter table had no producers at all.
    try {
      await client.mutation(api.dead_letter_queue.recordTerminalFailure, {
        secret: process.env.SHARE_BONUS_MUTATION_SECRET ?? '',
        source: 'generation',
        operation: 'generation.run',
        dedupeKey: input.sessionId,
        // Identifiers only. The prompt stays on the session row, where it is
        // subject to that session's own deletion.
        payloadJson: JSON.stringify({ sessionId: input.sessionId }),
        attemptCount: 1,
        classification: classifyTerminalGenerationFailure(error),
        error: message,
        failedAt: Date.now(),
      })
    } catch (dlqErr) {
      log.error('dead_letter_persist_failed', {
        error: dlqErr instanceof Error ? dlqErr.message : String(dlqErr),
      })
    }

    // Slack failure notification is now sent by Convex via the unified
    // sendGenerationFailedNotification internalAction — same code path for
    // prod and staging.

    return { status: 'failed', message }
  }
}
