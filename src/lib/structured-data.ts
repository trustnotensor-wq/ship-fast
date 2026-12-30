import {
  HOME_DESCRIPTION,
  OG_IMAGE_PATH,
  SITE_NAME,
  SITE_URL,
} from './site-config'

/**
 * Structured data (JSON-LD) for the Ship Fast marketing site.
 *
 * Each entry is a standalone schema.org object. TanStack Router's head
 * serializer accepts a `'script:ld+json'` meta entry per object, so we expose
 * them as an array of plain objects rather than a pre-serialized string — the
 * router handles escaping and the `<script type="application/ld+json">` tag.
 *
 * `homeStructuredDataJson` is kept for callers/tests that want the serialized
 * form; it is a thin wrapper over {@link homeStructuredData}.
 */
export function homeStructuredData(descriptionOverride?: string) {
  const desc = descriptionOverride ?? HOME_DESCRIPTION
  const ogImage = `${SITE_URL}${OG_IMAGE_PATH}`
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: SITE_NAME,
      url: SITE_URL,
      operatingSystem: 'Web',
      applicationCategory: 'DeveloperApplication',
      description: desc,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      screenshot: ogImage,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_NAME,
      url: SITE_URL,
      description: desc,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/favicon-512x512.png`,
      sameAs: ['https://github.com/ShipFastAI'],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What is Ship Fast?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Ship Fast is an AI website generator: describe the site you want and it builds a real, editable, publishable website from a single prompt.',
          },
        },
        {
          '@type': 'Question',
          name: 'How much does Ship Fast cost?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Ship Fast is free to try. The Pro plan is ₹999 a month for 30 generations each month, unlimited sites, editing, publishing, and export.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I export the code Ship Fast generates?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Ship Fast exports clean HTML, React, or Next.js output for every site it generates.',
          },
        },
      ],
    },
  ]
}

export function homeStructuredDataJson(descriptionOverride?: string) {
  return JSON.stringify(homeStructuredData(descriptionOverride))
}

/**
 * Head meta entries that render one `<script type="application/ld+json">` tag
 * per schema object. Drop these into a route's `head().meta` array.
 */
export function homeStructuredDataMeta(
  descriptionOverride?: string,
): Array<Record<string, unknown>> {
  return homeStructuredData(descriptionOverride).map((entry) => ({
    'script:ld+json': entry,
  }))
}
