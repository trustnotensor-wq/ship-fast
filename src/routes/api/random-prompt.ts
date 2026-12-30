import { createFileRoute } from '@tanstack/react-router'

import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'
import { admitModelCall, modelSpendBlockedResponse } from '@/lib/spend-cap'
import {
  generationDisabledResponse,
  isGenerationEnabledHttp,
} from '@/lib/generation-enabled'

const OPENROUTER_HOST =
  process.env.OPENROUTER_HOST ?? 'https://openrouter.ai/api'
const OPENROUTER_URL = `${OPENROUTER_HOST}/v1/chat/completions`
const MODEL = 'openai/gpt-oss-20b'
const MAX_BATCH = 20

// Categories gathered from common website-type taxonomies on the web.
// Each category maps to a pool of concrete business/site descriptions that
// the prompt generator uses as seeds. Selecting a category on the playground
// scopes random generation to that category only.
const CATEGORIES = {
  saas: [
    'a SaaS tool for managing remote teams',
    'an AI-powered writing assistant startup',
    'a project management app for freelancers',
    'a no-code form builder SaaS',
    'a time-tracking tool for agencies',
    'a CRM for small businesses',
    'an API monitoring service',
    'a password manager startup',
    'an email automation SaaS',
    'a data visualization platform',
    'a team chat app for developers',
    'a CI/CD pipeline tool',
    'a feature flag management SaaS',
    'a customer feedback tool',
    'an invoice generator for freelancers',
    'a headless CMS startup',
    'a log aggregation platform',
    'a session replay analytics tool',
    'an AI code review tool',
    'a developer documentation generator',
    'a low-code database builder',
    'a webhook testing tool',
    'a cloud cost monitoring dashboard',
    'an uptime monitoring SaaS',
    'a user onboarding flow builder',
  ],
  blog: [
    'a personal tech blog',
    'a food recipe blog',
    'a travel blog',
    'a film review blog',
    'a gaming news site',
    'a personal finance blog',
    'a maker/DIY craft blog',
    'a fashion inspiration blog',
    'a startup founder personal blog',
    'a language learning blog',
    'a sci-fi short story publication',
    'a vintage film photography magazine',
    'a vinyl record collecting blog',
    'a remote work tips blog',
    'a coffee brewing enthusiast blog',
  ],
  ecommerce: [
    'an online plant shop',
    'a handmade jewelry store',
    'a vintage clothing store',
    'a specialty coffee roaster shop',
    'a board game store',
    'a sustainable skincare brand',
    'a gourmet hot sauce shop',
    'an art print store',
    'a craft candle shop',
    'a minimalist watch brand',
    'a tea subscription box service',
    'a record store',
    'a sneaker reseller shop',
    'an artisanal chocolate shop',
    'a pottery and ceramics shop',
    'a home brewing supplies store',
    'a retro poster shop',
    'a natural beauty products store',
    'a curated gift box shop',
    'a Japanese knife shop',
    'a fountain pen and ink store',
    'a cycling gear shop',
    'a climbing and outdoor gear store',
    'a modular synth shop',
    'a secondhand books store',
  ],
  portfolio: [
    'a photography portfolio',
    'a design portfolio',
    'a music producer portfolio',
    'a freelance writer portfolio',
    'a YouTube tutorial channel site',
  ],
  newsletter: [
    'a marketing newsletter',
    'a productivity tips newsletter',
    'a book review newsletter',
    'a minimal living newsletter',
  ],
  podcast: ['a podcast about startups', 'a true crime podcast site'],
} as const

export type WebsiteCategory = keyof typeof CATEGORIES

const CATEGORY_LABELS: Record<WebsiteCategory, string> = {
  saas: 'SaaS',
  blog: 'Blog',
  ecommerce: 'E-commerce',
  portfolio: 'Portfolio',
  newsletter: 'Newsletter',
  podcast: 'Podcast',
}

const VALID_CATEGORIES = Object.keys(CATEGORIES) as WebsiteCategory[]

// Flat list used when no category is specified (back-compat for callers
// that don't pass ?category=).
const WEBSITE_TYPES = VALID_CATEGORIES.flatMap((c) => [...CATEGORIES[c]])

const SYSTEM_PROMPT = `You generate realistic website prompts that someone would type into an AI website builder. The person could be a startup founder, indie hacker, content creator, blogger, or small shop owner. The prompt should be:
- 1-2 sentences, casual and vague
- Describe the PRODUCT, BUSINESS, or PURPOSE, not the layout or design
- No mention of sections, components, color schemes, or UI elements
- Sound like how someone would describe their idea to a friend
- Include a specific detail that makes it feel real (a niche, a target audience, a vibe)

Examples of good output:
- "I'm building a SaaS that lets freelancers send invoices in one click, mostly targeting devs and designers"
- "I run a blog about specialty coffee in Berlin, want to share brewing guides and reviews"
- "We sell handmade ceramic mugs online, mostly to people who care about craft and slow living"

Bad output (too specific about design):
- "A modern SaaS landing page with hero section, feature grid, and pricing toggle"

Return ONLY the prompt text, no quotes, no explanation.`

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
}

function pickType(category: WebsiteCategory | null): string {
  const pool = category ? CATEGORIES[category] : WEBSITE_TYPES
  return pool[Math.floor(Math.random() * pool.length)]
}

async function generateOnePrompt(
  apiKey: string,
  category: WebsiteCategory | null,
): Promise<string | null> {
  const res = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: `Generate a realistic website prompt for ${pickType(category)}. Make it sound like a real person describing their business. Keep it under 25 words.`,
        },
      ],
      temperature: 1.0,
      max_tokens: 300,
      stream: false,
      reasoning: { effort: 'minimal' },
    }),
  })
  if (!res.ok) return null
  const data = await res.json()
  const content = data.choices?.[0]?.message?.content?.trim()
  return content || null
}

/**
 * Admin-only: this route spends model budget and only backs the playground
 * (#311). Anyone without a verified admin Clerk token gets the same stealth
 * 404 as `/api/admin/roles`, so the route does not advertise itself.
 */
async function isAdminRequest(request: Request): Promise<boolean> {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  const token = match?.[1]?.trim()
  if (!token) return false
  const identity = await verifyClerkJwtAndGetAdminIdentity(token)
  return identity?.isAdmin === true
}

async function getRandomPromptResponse(request: Request) {
  if (!(await isAdminRequest(request))) {
    return json({ error: 'Not found' }, { status: 404 })
  }

  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    return json({ error: 'OPENROUTER_API_KEY not configured' }, { status: 500 })
  }

  const url = new URL(request.url)
  const count = Math.min(
    Math.max(1, Number(url.searchParams.get('count')) || 1),
    MAX_BATCH,
  )
  const rawCategory = url.searchParams.get('category')
  const category: WebsiteCategory | null =
    rawCategory && (VALID_CATEGORIES as string[]).includes(rawCategory)
      ? (rawCategory as WebsiteCategory)
      : null

  // `generation.enabled` kill-switch, then global model-spend admission,
  // immediately before dispatch. Each prompt in the batch is its own model
  // call, so each one is charged against the daily allowance; a partially
  // admitted batch fires only the admitted count.
  if (!(await isGenerationEnabledHttp())) return generationDisabledResponse()
  const firstSpend = admitModelCall()
  if (!firstSpend.allowed) return modelSpendBlockedResponse()
  let admittedCount = 1
  while (admittedCount < count && admitModelCall().allowed) {
    admittedCount += 1
  }

  try {
    // Fire all requests in parallel — gpt-oss-20b is fast (~1-2s each)
    const results = await Promise.allSettled(
      Array.from({ length: admittedCount }, () =>
        generateOnePrompt(apiKey, category),
      ),
    )
    const prompts = results
      .filter(
        (r): r is PromiseFulfilledResult<string> =>
          r.status === 'fulfilled' && r.value !== null,
      )
      .map((r) => r.value)

    if (prompts.length === 0) {
      return json({ error: 'Empty response from model' }, { status: 502 })
    }

    return json({
      prompts,
      category,
      label: category ? CATEGORY_LABELS[category] : null,
    })
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 },
    )
  }
}

export const Route = createFileRoute('/api/random-prompt')({
  server: {
    handlers: {
      GET: async ({ request }) => getRandomPromptResponse(request),
    },
  },
})
