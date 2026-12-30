/**
 * Test ranking with Needle 2 (compact metadata only) and OpenRouter models.
 * Pulls real sessions from staging Convex.
 */
import { ConvexHttpClient } from 'convex/browser'

const CONVEX_URL = 'https://lovable-lark-258.convex.cloud'
const SECRET = process.env.SHARE_BONUS_MUTATION_SECRET ?? ''
const client = new ConvexHttpClient(CONVEX_URL)

console.log('Fetching recent sessions from staging...')
const sessions = (await client.query(
  'telemetry:getRecentSessionsForRanking' as never,
  {
    limit: 50,
    secret: SECRET,
  } as never,
)) as unknown as Array<{
  sessionId: string
  prompt: string
  brandName: string
  generationMs: number
  deploymentSlug: string
  deploymentUrl: string
  htmlLength: number
  htmlSnippet: string
}>
console.log(`Got ${sessions.length} sessions with HTML\n`)

if (sessions.length === 0) {
  console.error('No sessions found.')
  process.exit(1)
}

// Build compact candidate representations — NO raw HTML, just extracted signals
const candidates = sessions.map((s, i) => ({
  id: i,
  prompt: s.prompt.slice(0, 150),
  brand: s.brandName,
  htmlChars: s.htmlLength,
  genSec: Math.round((s.generationMs / 1000) * 10) / 10,
  sections: (s.htmlSnippet.match(/<section/gi) ?? []).length,
  hasHero: /hero|<header/i.test(s.htmlSnippet),
  hasPricing: /pricing|price/i.test(s.htmlSnippet),
  hasTestimonials: /testimonial|review/i.test(s.htmlSnippet),
  hasGallery: /gallery|grid/i.test(s.htmlSnippet),
  hasContact: /contact|form/i.test(s.htmlSnippet),
  hasFooter: /<footer/i.test(s.htmlSnippet),
  hasNav: /<nav/i.test(s.htmlSnippet),
  colorCount: new Set(
    (s.htmlSnippet.match(/#[0-9a-f]{3,6}/gi) ?? []).map((c) => c.toLowerCase()),
  ).size,
  imageCount: (s.htmlSnippet.match(/<img/gi) ?? []).length,
  hasAnimation: /animation|transition|@keyframes/i.test(s.htmlSnippet),
  hasGradient: /gradient/i.test(s.htmlSnippet),
}))

// ─── Test 1: Needle 2 (compact metadata only) ───
console.log('=== Needle 2 Ranking (compact) ===')
console.log(`Sending ${candidates.length} compact candidates to Needle 2...`)

const needleBody = JSON.stringify({
  model: 'needle-2',
  messages: [
    {
      role: 'system',
      content:
        'You are a social media content curator. Rank website generations by scroll-stopping potential for TikTok/Reels. Consider: prompt novelty, content variety (sections, pricing, testimonials), visual richness (colors, images, gradients, animations). Return top 3 IDs with reasons.',
    },
    {
      role: 'user',
      content: JSON.stringify(candidates),
    },
  ],
  tools: [
    {
      type: 'function',
      function: {
        name: 'rank_generations',
        description:
          'Rank website generations by social media scroll-stopping potential',
        parameters: {
          type: 'object',
          properties: {
            top_3: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'number' },
                  reason: { type: 'string' },
                },
                required: ['id', 'reason'],
              },
            },
          },
          required: ['top_3'],
        },
      },
    },
  ],
  tool_choice: { type: 'function', function: { name: 'rank_generations' } },
})

const needleRes = await fetch('http://localhost:8000/v1/chat/completions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: needleBody,
})
const needleData = await needleRes.json()

if (needleData.error) {
  console.log('Needle 2 error:', needleData.error.message)
} else {
  // Extract tool call result
  const toolCalls = needleData.choices?.[0]?.message?.tool_calls
  if (toolCalls && toolCalls.length > 0) {
    const args = JSON.parse(toolCalls[0].function.arguments)
    console.log('\nNeedle 2 Top 3:')
    for (const pick of args.top_3) {
      const s = sessions[pick.id]
      console.log(`  #${pick.id}: ${s.prompt.slice(0, 60)}...`)
      console.log(`    Reason: ${pick.reason}`)
      console.log(
        `    Sections: ${candidates[pick.id].sections}, Colors: ${candidates[pick.id].colorCount}, Images: ${candidates[pick.id].imageCount}`,
      )
    }
  } else {
    console.log('Needle 2 response:', JSON.stringify(needleData, null, 2))
  }
}

// ─── Test 2: OpenRouter (multiple models) ───
const openrouterKey = process.env.OPENROUTER_API_KEY ?? ''
if (openrouterKey) {
  const models = [
    'google/gemini-flash-1.5',
    'meta-llama/llama-3.1-8b-instruct',
    'qwen/qwen-2.5-7b-instruct',
  ]

  for (const model of models) {
    console.log(`\n=== OpenRouter (${model}) ===`)
    try {
      const orRes = await fetch(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openrouterKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: 'system',
                content:
                  'You are a social media content curator. Rank website generations by scroll-stopping potential for TikTok/Reels. Consider: prompt novelty, content variety, visual richness. Return ONLY JSON: {"top_3":[{"id":number,"reason":"string"}]}',
              },
              {
                role: 'user',
                content: `Pick the top 3 most scroll-stopping website generations from these ${candidates.length} candidates:\n\n${JSON.stringify(candidates)}`,
              },
            ],
            response_format: { type: 'json_object' },
          }),
        },
      )
      const orData = await orRes.json()

      if (orData.error) {
        console.log(
          `Error: ${orData.error.message ?? JSON.stringify(orData.error)}`,
        )
      } else {
        const content = orData.choices?.[0]?.message?.content
        if (content) {
          try {
            const parsed = JSON.parse(content)
            console.log('Top 3:')
            for (const pick of parsed.top_3) {
              const s = sessions[pick.id]
              console.log(`  #${pick.id}: ${s.prompt.slice(0, 60)}...`)
              console.log(`    Reason: ${pick.reason}`)
            }
          } catch {
            console.log('Raw:', content.slice(0, 500))
          }
        }
      }
    } catch (e) {
      console.log(`Failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
} else {
  console.log('\nOPENROUTER_API_KEY not set — skipping')
}

// Save for manual review
const fs = await import('node:fs/promises')
await fs.writeFile(
  '/tmp/ranking-candidates.json',
  JSON.stringify(
    sessions.map((s, i) => ({
      id: i,
      prompt: s.prompt,
      brand: s.brandName,
      htmlLength: s.htmlLength,
      signals: candidates[i],
    })),
    null,
    2,
  ),
)
console.log('\nFull data saved to /tmp/ranking-candidates.json')
