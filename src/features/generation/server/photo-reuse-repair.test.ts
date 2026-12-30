import { describe, expect, test } from 'bun:test'

import { repairPhotoReuse } from './html-validation'

const px = (id: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg`
const photos = [1, 2, 3].map((id) => ({ url: px(id), alt: `photo ${id}` }))

describe('repairPhotoReuse', () => {
  test('gives a repeated <img> and a repeated script URL the unused photos', () => {
    const html = `<img src="${px(1)}?w=940" srcset="${px(1)}?w=400 400w" alt="bread">
<img src="${px(1)}?w=940" srcset="${px(1)}?w=400 400w" alt="bread">
<script>const items=[{img:'${px(1)}?w=600'}]</script>`
    const { html: out, replaced } = repairPhotoReuse(html, photos)
    expect(replaced).toBe(2)
    const [first, second] = out.split('\n')
    expect(first).toContain(px(1))
    expect(second).toBe(
      `<img src="${px(2)}?w=940" srcset="${px(2)}?w=400 400w" alt="photo 2">`,
    )
    expect(out).toContain(`{img:'${px(3)}?w=600'}`)
  })

  test('leaves the page alone when no spare photo is left', () => {
    const html = `<img src="${px(1)}" alt="a"><img src="${px(2)}" alt="b"><img src="${px(3)}" alt="c"><img src="${px(1)}" alt="a">`
    expect(repairPhotoReuse(html, photos)).toEqual({ html, replaced: 0 })
  })
})
