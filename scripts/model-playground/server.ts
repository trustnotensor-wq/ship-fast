/**
 * model-playground — same brief, same art-director prompt, two models side by side.
 *
 *   infisical run --env=dev -- bun scripts/model-playground/server.ts   → http://localhost:7440
 *
 * Calls the real sitegen writer (generateSite) per pane with an explicit `model`.
 * The routing decision (category) is made ONCE per brief and shared by both panes,
 * so the only variable is the writing model. Stock-photo/brand context is NOT
 * injected (the production runner does that), so both panes are equally photo-free.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  generateSite,
  prepareSiteGeneration,
  type SitegenPreparation,
} from '@/features/generation/sitegen/index'

const PORT = 7440

// ai.ts hardcodes `order: ['baseten']` for every call. Rewrite it per request
// (the pane's chosen provider, `only` = no silent fallback) without touching production code.
const GATEWAY_CHAT = 'https://ai-gateway.vercel.sh/v1/chat/completions'
const providerStore = new AsyncLocalStorage<string>()
const realFetch = globalThis.fetch
globalThis.fetch = ((
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
) => {
  const provider = providerStore.getStore()
  if (provider && input === GATEWAY_CHAT && typeof init?.body === 'string') {
    const body = JSON.parse(init.body)
    body.providerOptions = { gateway: { only: [provider] } }
    return realFetch(input, { ...init, body: JSON.stringify(body) })
  }
  return realFetch(input, init)
}) as typeof fetch
const DIR = import.meta.dir
const VOTES = join(DIR, 'votes.jsonl')

const preparations = new Map<string, Promise<SitegenPreparation>>()
const prepare = (prompt: string) => {
  const hit = preparations.get(prompt)
  if (hit) return hit
  const next = prepareSiteGeneration(prompt)
  preparations.set(prompt, next)
  return next
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

const readVotes = (): { winner: string; loser: string }[] =>
  existsSync(VOTES)
    ? readFileSync(VOTES, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : []

Bun.serve({
  port: PORT,
  idleTimeout: 255,
  routes: {
    '/': () =>
      new Response(Bun.file(join(DIR, 'index.html')), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    '/api/models': async () => {
      const res = await fetch('https://ai-gateway.vercel.sh/v1/models')
      const body = (await res.json()) as {
        data: { id: string; pricing?: { input?: string; output?: string } }[]
      }
      return json(
        body.data.map((m) => ({
          id: m.id,
          inUsd: Number(m.pricing?.input ?? 0) * 1e6,
          outUsd: Number(m.pricing?.output ?? 0) * 1e6,
        })),
      )
    },
    '/api/endpoints': async (req) => {
      const model = new URL(req.url).searchParams.get('model') ?? ''
      const res = await fetch(
        `https://ai-gateway.vercel.sh/v1/models/${model}/endpoints`,
      )
      const body = (await res.json()) as {
        data?: {
          endpoints?: {
            provider_name?: string
            tag?: string
            pricing?: { prompt?: string; completion?: string }
          }[]
        }
      }
      return json(
        (body.data?.endpoints ?? []).map((e) => ({
          provider: e.provider_name ?? e.tag,
          inUsd: Number(e.pricing?.prompt ?? 0) * 1e6,
          outUsd: Number(e.pricing?.completion ?? 0) * 1e6,
        })),
      )
    },
    '/api/generate': {
      POST: async (req) => {
        const { prompt, model, provider } = (await req.json()) as {
          prompt: string
          model: string
          provider: string
        }
        if (!prompt?.trim() || !model || !provider)
          return json({ error: 'prompt+model+provider' }, 400)
        const t0 = Date.now()
        try {
          const preparation = prepare(prompt.trim())
          const site = await providerStore.run(provider, () =>
            generateSite(prompt.trim(), { model, preparation }),
          )
          return json({
            html: site.html,
            sec: (Date.now() - t0) / 1000,
            category: site.meta.category,
            usage: site.usage,
          })
        } catch (error) {
          return json(
            {
              error: error instanceof Error ? error.message : String(error),
              sec: (Date.now() - t0) / 1000,
            },
            500,
          )
        }
      },
    },
    '/api/vote': {
      GET: () => json(readVotes()),
      POST: async (req) => {
        const vote = (await req.json()) as {
          winner: string
          loser: string
          prompt: string
        }
        appendFileSync(
          VOTES,
          `${JSON.stringify({ ...vote, at: Date.now() })}\n`,
        )
        return json(readVotes())
      },
    },
  },
})

console.log(`model-playground → http://localhost:${PORT}`)
