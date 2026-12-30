export type SiteCategory = {
  kind: string
  prompts: string[]
}

export const CATEGORIES: SiteCategory[] = [
  {
    kind: 'blog',
    prompts: [
      'A travel blog homepage with destination cards, trip itineraries, a world map, and an email subscribe banner',
      'A food blog with recipe cards, ingredient filters, cooking time badges, and a weekly newsletter signup',
      'A tech blog with article categories, author bios, code snippet previews, and a dark/light toggle',
      'A personal lifestyle blog with featured posts, Instagram feed embed, about section, and archive sidebar',
    ],
  },
  {
    kind: 'e-commerce',
    prompts: [
      'An e-commerce homepage for a sustainable fashion brand with hero video, featured collections, and customer testimonials',
      'A plant nursery e-commerce site with seasonal collections, care guides, subscription boxes, and a plant finder quiz',
      'A smart home products store with product comparison table, installation guides, bundle deals, and customer support chat',
      'A gourmet coffee e-commerce site with origin stories, roast profiles, subscription builder, and brewing guides',
    ],
  },
  {
    kind: 'saas',
    prompts: [
      'A premium SaaS landing page for an AI-powered writing assistant with dark mode, gradient accents, and a live demo section',
      'A project management SaaS landing page with feature grid, integration logos, team collaboration preview, and pricing toggle',
      'A cybersecurity company website with threat dashboard preview, service tiers, case studies, and a free audit CTA',
      'An analytics SaaS homepage with live dashboard mockup, metric highlights, API docs link, and enterprise contact form',
    ],
  },
  {
    kind: 'portfolio',
    prompts: [
      'A modern portfolio website for a freelance photographer with a masonry gallery, about section, and contact form',
      'An architecture firm portfolio with project case studies, design philosophy, awards, and a contact form',
      'A wedding planner portfolio site with past event galleries, service packages, vendor partnerships, and a consultation form',
      'A UX designer portfolio with case study cards, process timeline, skills radar chart, and availability status',
    ],
  },
  {
    kind: 'fintech',
    prompts: [
      'A fintech startup landing page with animated stats, trust badges, pricing tiers, and a newsletter signup',
      'A crypto exchange landing page with live price tickers, security features, trading volume stats, and a getting started guide',
      'A personal finance dashboard landing page with budget visualizations, savings goals, bank integrations, and security badges',
      'A neobank homepage with card preview, cashback features, peer-to-peer transfers, and a waitlist signup',
    ],
  },
  {
    kind: 'education',
    prompts: [
      'An online education platform homepage with course categories, instructor highlights, student reviews, and free trial CTA',
      'A kids coding academy website with course tracks by age, parent testimonials, free trial class, and summer camp info',
      'A language learning app homepage with supported languages, learning methodology, progress tracking demo, and family plans',
      'A music school website with instrument programs, recital schedule, teacher profiles, and enrollment form',
    ],
  },
  {
    kind: 'health & wellness',
    prompts: [
      'A fitness coaching website with trainer profiles, workout plans, transformation stories, and booking integration',
      'A meditation app landing page with guided session previews, streak stats, teacher profiles, and pricing plans',
      'A dental practice website with services, before/after gallery, insurance info, and online booking',
      'A veterinary clinic website with services list, team bios, pet care tips blog, and an appointment scheduler',
    ],
  },
  {
    kind: 'food & hospitality',
    prompts: [
      'A food delivery app landing page with menu categories, restaurant highlights, and a mobile app download CTA',
      'A craft brewery website with beer catalog, taproom info, brewing process timeline, and merchandise shop',
      'A luxury hotel website with room suites, dining options, spa services, and a virtual concierge chat',
      'A recipe sharing platform with trending dishes, chef profiles, meal planning tools, and a premium membership',
    ],
  },
  {
    kind: 'real estate',
    prompts: [
      'A real estate agency homepage with property search, featured listings, agent cards, and neighborhood guides',
      'A co-working space website with virtual tour, membership plans, amenities grid, and location map',
      'A property management platform with tenant portal preview, maintenance request flow, and landlord dashboard mockup',
    ],
  },
  {
    kind: 'entertainment & media',
    prompts: [
      'A music streaming platform landing page with playlist previews, artist spotlights, and subscription plans',
      'A podcast network landing page with show grid, latest episodes, host bios, and sponsorship inquiries',
      'A music festival website with lineup poster, stage schedule, ticket tiers, camping info, and FAQ accordion',
      'An indie game studio website with game trailers, dev blog, press kit, and community Discord link',
    ],
  },
  {
    kind: 'nonprofit',
    prompts: [
      'A nonprofit organization homepage with mission statement, impact metrics, volunteer signup, and donation tiers',
      'An animal rescue website with adoptable pets gallery, foster program, success stories, and donation thermometer',
      'An environmental NGO site with campaign updates, petition signature counter, event calendar, and monthly giving program',
    ],
  },
  {
    kind: 'automotive',
    prompts: [
      'A vintage car dealership website with inventory carousel, restoration services, auction calendar, and financing options',
      'An electric vehicle startup landing page with 3D car viewer, specs comparison, pre-order flow, and charging network map',
      'An auto repair shop website with services menu, online quote builder, technician profiles, and appointment booking',
    ],
  },
  {
    kind: 'agency',
    prompts: [
      'A digital marketing agency homepage with case studies, service packages, team grid, and a free strategy call CTA',
      'A creative agency website with reel showreel, client logos, capabilities accordion, and a project inquiry form',
      'A consulting firm homepage with industry expertise cards, thought leadership blog, partner bios, and contact form',
    ],
  },
  {
    kind: 'marketplace',
    prompts: [
      'A freelancer marketplace homepage with top-rated sellers, category browse, trust & safety info, and a post-a-job CTA',
      'A handmade crafts marketplace with artisan spotlights, curated collections, gift guides, and seller application form',
      'A local services marketplace with category search, provider ratings, instant booking, and neighborhood coverage map',
    ],
  },
]

let categoryIndex = 0
const promptIndexByCategory = new Map<string, number>()

export const getRandomPrompt = () => {
  const category = CATEGORIES[categoryIndex % CATEGORIES.length]
  categoryIndex++

  const promptIdx = promptIndexByCategory.get(category.kind) ?? 0
  promptIndexByCategory.set(category.kind, promptIdx + 1)

  return {
    kind: category.kind,
    prompt: category.prompts[promptIdx % category.prompts.length],
  }
}
