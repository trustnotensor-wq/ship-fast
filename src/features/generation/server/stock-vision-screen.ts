/**
 * Vision screen for stock photo candidates (user decision 2026-10-26, after
 * breadth runs 47–53 kept failing stock_role on what alt text never says):
 * another firm's signage painted in a staged shoot ("WHIMSON LAW FIRM"),
 * labelled perfume bottles of other brands, phones running someone else's app,
 * a scene that is plainly not the place the brief names. One batched call to a
 * small vision model drops those before the writer sees the list.
 *
 * Fail-open: no key, a timeout, an HTTP error or an unreadable reply returns
 * the candidates unchanged — the screen can only remove photos, never block a
 * generation.
 */
import { createLogger } from '@/lib/logger'

const log = createLogger('stock-vision-screen')

// already used for the flywheel vision score (src/routes/api/flywheel/screen.ts); image input confirmed in the
// OpenRouter catalog 2026-10-26
const STOCK_SCREEN_MODEL = 'google/gemini-3.1-flash-lite'
const STOCK_SCREEN_TIMEOUT_MS = 6_000
const MAX_SCREENED = 12

const prompt = (brief: string, count: number) =>
  `You screen stock photos before they go on a website built from this brief:
"""${brief.slice(0, 600)}"""

The ${count} images are numbered 0 to ${count - 1} in order. Drop an image ONLY for something you can actually see in it:
- the readable name or logo of another business or product that a visitor would take for this site's own: a shop or firm sign, a company name on a wall or glass door, the label on the bottle, box or product the photo shows, the logo on the shoe, garment or device it features;
- a phone, laptop, tablet or monitor whose screen shows an app, website or interface;
- visible proof it is somewhere else than a place the brief names: a known landmark, or street signs in another script;
- a manufactured object of the kind this business makes or sells as the photo's main subject (a lamp for a lamp maker, a perfume bottle for a perfumer, a sneaker for a shoe brand, a garment for a fashion label): it would pose as the business's own product;
- plainly a different kind of business or audience than the brief: a clothing store for a perfume shop, young children for an exam-coaching institute, a car showroom for a bakery.
Ignore incidental text: equipment makers' logos on gear in the scene (amplifiers, instruments, cameras), traffic and street signs, banners, menus, numbers, short or partial words.
Keep every other image. Food, drinks, plants, rooms, places, people and textures are mood and stay, as does a product that is small or in use in a wider scene; generic offices, classrooms and interiors stay. When unsure, keep.
Reply with JSON only: {"drop":[{"i":index,"kind":"brand"|"screen"|"place"|"offering"|"business","seen":"what you see that makes it so"}]}`

const parseDrop = (text: string, count: number): Set<number> | null => {
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return null
  try {
    const drop = (JSON.parse(match[0]) as { drop?: unknown }).drop
    if (!Array.isArray(drop)) return null
    return new Set(
      drop
        // a drop must name one of the three reasons: a traffic sign or a banner the model still
        // listed fits none of them (real estate, church; audit 2026-10-26)
        .map((d: unknown) => {
          const { i, kind } = (
            typeof d === 'object' && d !== null ? d : {}
          ) as {
            i?: unknown
            kind?: unknown
          }
          return kind === 'brand' ||
            kind === 'screen' ||
            kind === 'place' ||
            kind === 'offering' ||
            kind === 'business'
            ? i
            : undefined
        })
        .filter(
          (i): i is number =>
            typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < count,
        ),
    )
  } catch {
    return null
  }
}

export const screenStockPhotos = async <T extends { url: string }>(
  photos: readonly T[],
  brief: string,
  {
    signal,
    fetch: runtimeFetch = fetch,
    apiKey = process.env.AI_GATEWAY_API_KEY,
  }: { signal?: AbortSignal; fetch?: typeof fetch; apiKey?: string } = {},
): Promise<T[]> => {
  const screened = photos.slice(0, MAX_SCREENED)
  if (!apiKey?.trim() || screened.length === 0 || signal?.aborted)
    return [...photos]
  const started = Date.now()
  try {
    const timeout = AbortSignal.timeout(STOCK_SCREEN_TIMEOUT_MS)
    const res = await runtimeFetch(
      'https://ai-gateway.vercel.sh/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: STOCK_SCREEN_MODEL,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt(brief, screened.length) },
                ...screened.map((photo) => ({
                  type: 'image_url',
                  image_url: { url: photo.url },
                })),
              ],
            },
          ],
          temperature: 0,
          max_tokens: 400,
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      },
    )
    if (!res.ok) {
      log.warn('stock_screen_skipped', { reason: `http_${res.status}` })
      return [...photos]
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const drop = parseDrop(
      String(data.choices?.[0]?.message?.content ?? ''),
      screened.length,
    )
    if (!drop) {
      log.warn('stock_screen_skipped', { reason: 'unparsed' })
      return [...photos]
    }
    log.info('stock_screen', {
      screened: screened.length,
      dropped: drop.size,
      ms: Date.now() - started,
    })
    return [
      ...screened.filter((_, i) => !drop.has(i)),
      ...photos.slice(MAX_SCREENED),
    ]
  } catch (error) {
    log.warn('stock_screen_skipped', {
      reason: error instanceof DOMException ? error.name : 'error',
    })
    return [...photos]
  }
}
