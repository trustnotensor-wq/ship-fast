import { useCallback, useRef, useState } from 'react'

import type { Id } from '../../../../convex/_generated/dataModel'
import type { WebsiteCategory } from '../../../routes/api/random-prompt'
import {
  createAnonymousOwnerSecret,
  persistAnonymousOwnerSecret,
} from '@/features/session/services/anonymous-owner-secret'
import {
  buildCreateSessionPayload,
  createAnonymousClientId,
  createSessionWorkspaceKey,
} from '@/features/session/services/session-create-payload'
import { createSessionFromHttp } from '@/features/session/services/launch-session'
import {
  getCustomSystemPrompt,
  getPromptStyle,
  getWirePromptStyle,
} from '@/lib/home/prompt-style'
import { fetchRandomPrompts } from '@/features/playground/lib/random-prompt-client'

export type CategorySlot = {
  id: string
  prompt: string
  category?: WebsiteCategory
  sessionId: Id<'sessions'> | null
  status: 'idle' | 'creating' | 'generating' | 'done' | 'error'
  error?: string
}

type RandomPromptResponse = {
  prompts?: string[]
  category?: WebsiteCategory | null
  label?: string | null
}

/**
 * Category intent prefixes that give the generation engine's intent router an
 * unambiguous signal about which page grammar to build. Without these, a vague
 * business description like "we sell skincare" can be misrouted to a SaaS/app
 * layout instead of a commerce catalog. The clean prompt is kept for display;
 * only the prompt sent to the engine gets the prefix.
 */
const CATEGORY_INTENT_PREFIX: Record<WebsiteCategory, string> = {
  saas: 'Build a SaaS product website — the actual working app interface with real UI: dashboards, panels, forms, data tables, interactive elements. No marketing copy, no landing page. The product: ',
  blog: 'Build a blog / publication website — editorial front page with masthead, topic navigation, one featured story, bylines/dates, and a chronological article grid or archive. No feature cards, no pricing, no generic CTA. The publication: ',
  ecommerce:
    'Build an e-commerce store — commerce catalog with product navigation, search or filters, product imagery, names, prices, and a visible cart affordance. The products are the page, not marketing features. No hero+features+pricing landing page. The shop: ',
  portfolio:
    'Build a portfolio website — work index with named projects, strong project imagery, disciplines, dates, and case-study entry points. Lead with the work, not service cards. The practice: ',
  newsletter:
    'Build a newsletter / publication website — editorial front page with masthead, featured story, bylines/dates, article grid, and a subscription affordance. No feature cards, no pricing, no generic CTA. The publication: ',
  podcast:
    'Build a podcast website — episode catalog with episode titles, descriptions, dates, play affordance, show info, and host details. No feature cards, no pricing, no generic CTA. The show: ',
}

/**
 * Drives the redesigned playground: a horizontal carousel of generated sites
 * scoped to a single website category. `generateOne` fetches a single
 * category-scoped random prompt, creates a real session, and appends a live
 * slot to the carousel. Slots are compatible with `BatchCarousel`.
 */
export const useCategoryGeneration = () => {
  const [slots, setSlots] = useState<CategorySlot[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const generateRef = useRef(false)

  const generateOne = useCallback(
    async (category: WebsiteCategory): Promise<void> => {
      if (generateRef.current) return
      generateRef.current = true
      setIsGenerating(true)

      // 1. Fetch one category-scoped prompt
      let prompt: string
      try {
        const res = await fetchRandomPrompts(`count=1&category=${category}`)
        if (!res.ok) throw new Error('Failed to fetch prompt')
        const data = (await res.json()) as RandomPromptResponse
        prompt = data.prompts?.[0]?.trim() ?? ''
        if (!prompt) throw new Error('No prompt returned')
      } catch (err) {
        generateRef.current = false
        setIsGenerating(false)
        throw err
      }

      // 2. Reserve a slot in creating state (clean prompt for display)
      const slotId = `cat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const initial: CategorySlot = {
        id: slotId,
        prompt,
        category,
        sessionId: null,
        status: 'creating',
      }
      setSlots((prev) => [...prev, initial])

      // 3. Create the session with the category-intent-augmented prompt
      const enginePrompt = `${CATEGORY_INTENT_PREFIX[category]}${prompt}`
      try {
        const anonymousClientId = createAnonymousClientId(window.localStorage)
        const secret = createAnonymousOwnerSecret()
        const workspace = createSessionWorkspaceKey()
        const promptStyle = getPromptStyle()
        const payload = buildCreateSessionPayload({
          prompt: enginePrompt,
          preferredLanguage: 'en',
          // Playground sessions are explicitly public so they render in the
          // gallery with working thumbnails. The preview-raw endpoint has no
          // auth context, so private sessions would show "Preview not found
          // or not public" instead of the generated site.
          makePrivate: false,
          anonymousOwnerSecret: secret,
          anonymousClientId,
          workspace,
          // Carry the current prompt-style + custom system prompt from the
          // shared module store so the playground panel actually controls the
          // engine. Without this, the hooks silently fall back to the
          // server default ('art-director') and the panel is a no-op.
          // 'default' sends undefined so the server uses its own default.
          promptStyle: getWirePromptStyle(),
          customSystemPrompt:
            promptStyle === 'custom' ? getCustomSystemPrompt() : undefined,
        })
        const result = await createSessionFromHttp(payload)
        const sessionId = result.sessionId as Id<'sessions'>
        persistAnonymousOwnerSecret(window.localStorage, sessionId, secret)
        setSlots((prev) =>
          prev.map((s) =>
            s.id === slotId ? { ...s, sessionId, status: 'generating' } : s,
          ),
        )
      } catch (err) {
        setSlots((prev) =>
          prev.map((s) =>
            s.id === slotId
              ? {
                  ...s,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Unknown error',
                }
              : s,
          ),
        )
      }

      generateRef.current = false
      setIsGenerating(false)
    },
    [],
  )

  const generateFromPrompt = useCallback(
    async (text: string): Promise<void> => {
      const trimmed = text.trim()
      if (!trimmed || generateRef.current) return
      generateRef.current = true
      setIsGenerating(true)

      // Reserve a slot in creating state (clean prompt for display)
      const slotId = `free-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const initial: CategorySlot = {
        id: slotId,
        prompt: trimmed,
        sessionId: null,
        status: 'creating',
      }
      setSlots((prev) => [...prev, initial])

      // Create the session with the user's free-text prompt verbatim — no
      // category intent prefix, so the engine's intent router handles it.
      try {
        const anonymousClientId = createAnonymousClientId(window.localStorage)
        const secret = createAnonymousOwnerSecret()
        const workspace = createSessionWorkspaceKey()
        const promptStyle = getPromptStyle()
        const payload = buildCreateSessionPayload({
          prompt: trimmed,
          preferredLanguage: 'en',
          // Playground sessions are explicitly public so they render in the
          // gallery with working thumbnails. The preview-raw endpoint has no
          // auth context, so private sessions would show "Preview not found
          // or not public" instead of the generated site.
          makePrivate: false,
          anonymousOwnerSecret: secret,
          anonymousClientId,
          workspace,
          promptStyle: getWirePromptStyle(),
          customSystemPrompt:
            promptStyle === 'custom' ? getCustomSystemPrompt() : undefined,
        })
        const result = await createSessionFromHttp(payload)
        const sessionId = result.sessionId as Id<'sessions'>
        persistAnonymousOwnerSecret(window.localStorage, sessionId, secret)
        setSlots((prev) =>
          prev.map((s) =>
            s.id === slotId ? { ...s, sessionId, status: 'generating' } : s,
          ),
        )
      } catch (err) {
        setSlots((prev) =>
          prev.map((s) =>
            s.id === slotId
              ? {
                  ...s,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Unknown error',
                }
              : s,
          ),
        )
      }

      generateRef.current = false
      setIsGenerating(false)
    },
    [],
  )

  const clear = useCallback(() => {
    setSlots([])
  }, [])

  return { slots, isGenerating, generateOne, generateFromPrompt, clear }
}
