import { describe, expect, test } from 'bun:test'

import { filterOffSubjectPhotos } from './stock-relevance'

const photo = (alt: string) => ({ url: `https://x/${alt.length}`, alt })

describe('filterOffSubjectPhotos', () => {
  test('drops green-screen mockup frames even when the brief is about phones', () => {
    const { photos } = filterOffSubjectPhotos(
      [
        photo(
          'Person holding smartphone with green screen while relaxing on a couch indoors.',
        ),
        photo(
          'Hands holding a smartphone with a green screen, ready for customization.',
        ),
        photo('Person holding a smartphone on a city street at night'),
      ],
      'mobile crypto wallet app smartphone',
    )
    expect(photos.map((p) => p.alt)).toEqual([
      'Person holding a smartphone on a city street at night',
    ])
  })

  test('drops photos of a third-party brand the brief does not name', () => {
    const { photos } = filterOffSubjectPhotos(
      [
        photo('Nike Air sneakers with Louis Vuitton design'),
        photo('white sneakers on a concrete step'),
        photo('Laptop showing a Blockchain logo'),
      ],
      'limited edition sneakers store',
    )
    expect(photos.map((p) => p.alt)).toEqual([
      'white sneakers on a concrete step',
    ])
  })

  test("drops photos naming another business's venue", () => {
    const { photos } = filterOffSubjectPhotos(
      [
        photo('Night facade of the Golden City Hotel with neon sign'),
        photo('Hotel room with linen bedding and a balcony'),
        photo('Sign reading Whimson Law Firm on a glass door'),
        photo('Cozy Café corner in Lisbon with tiled walls'),
      ],
      'boutique hotel lisbon rooms',
    )
    expect(photos.map((p) => p.alt)).toEqual([
      'Hotel room with linen bedding and a balcony',
      'Cozy Café corner in Lisbon with tiled walls',
    ])
  })

  test("drops numbered venue names and another maker's named product", () => {
    const { photos } = filterOffSubjectPhotos(
      [
        photo(
          'Elegant facade of The 7 Hotel with awnings in Lisbon, Portugal.',
        ),
        photo(
          'Elegant Cigar Oud 28 perfume bottle surrounded by citrus slices',
        ),
        photo('Elegant perfume bottle on a dark backdrop'),
        photo('3 perfume bottles on a marble tray'),
      ],
      'oud perfume house in dubai',
    )
    expect(photos.map((p) => p.alt)).toEqual([
      'Elegant perfume bottle on a dark backdrop',
      '3 perfume bottles on a marble tray',
    ])
  })

  test('keeps the brand when the brief is about it', () => {
    const { photos } = filterOffSubjectPhotos(
      [photo('Vintage Porsche 911 in a garage')],
      'porsche restoration workshop',
    )
    expect(photos).toHaveLength(1)
  })
})
