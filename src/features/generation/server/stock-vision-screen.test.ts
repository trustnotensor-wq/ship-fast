import { describe, expect, test } from 'bun:test'

import { screenStockPhotos } from './stock-vision-screen'

const photos = ['a', 'b', 'c', 'd'].map((id) => ({
  url: `https://images.pexels.com/${id}.jpg`,
}))
const reply = (content: string, status = 200): typeof fetch =>
  (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status,
    })) as unknown as typeof fetch

describe('screenStockPhotos', () => {
  test('drops the sold object and the wrong kind of business, ignores an unknown reason', async () => {
    const kept = await screenStockPhotos(photos, 'a desk lamp maker', {
      apiKey: 'k',
      fetch: reply(
        '{"drop":[{"i":0,"kind":"offering","seen":"a desk lamp"},{"i":1,"kind":"business","seen":"a clothing store"},{"i":2,"kind":"banner","seen":"SALE"}]}',
      ),
    })
    expect(kept.map((p) => p.url)).toEqual([photos[2].url, photos[3].url])
  })

  test('fails open on an HTTP error', async () => {
    const kept = await screenStockPhotos(photos, 'brief', {
      apiKey: 'k',
      fetch: reply('', 500),
    })
    expect(kept).toHaveLength(4)
  })
})
