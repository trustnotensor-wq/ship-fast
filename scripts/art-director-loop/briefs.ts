/**
 * Real user briefs from scripts/bench/manifest-120.tsv, grouped by the
 * rubric category sitegen's own decision assigns them
 * (classify-briefs.ts, 2026-10-16: landing 38 · app 20 · commerce 19 ·
 * content 9 · viz3d 2 · form 1 · other 1 of 90 unique briefs).
 *
 * The loop edits ONE category's HERO PATTERN / DO / DON'T entry, so it trains
 * and holds out within that category. Mixed subjects and scripts on purpose —
 * an edit that only helps one vertical must not survive the holdout.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const BRIEF_FILES: Record<string, { train: string[]; holdout: string[] }> = {
  landing: {
    train: [
      'a-boutique-yoga-studio-ba0f.png',
      'a-neon-lit-ramen-6ad5.png',
      'build-a-professional-website.png', // construction company
      'build-a-trustworthy-and-b253.png', // specialist clinic
      'create-a-polished-b2b-d5b3.png', // B2B SaaS
      'generate-a-website-for-476d.png', // Kaveri restaurant
      'kh72ywzd7p4egttvwgs6.png', // Nepali lakeside boutique hotel
      'landing-page-94b8.png', // Bengali gold-loan NBFC
    ],
    holdout: [
      'a-surf-school-in.png',
      'cr-e-un-site.png', // French: Italian restaurant
      'create-a-futuristic-website-82b5.png', // EV brand
      'kh75hgfhvgkhw3tkax89.png', // Hindi: chartered accountant practice
      'create-a-premium-website-87e5.png', // architecture studio
      'generate-website-for-jharkhand-f90e.png', // regional tourism
    ],
  },
}

export type Brief = { id: string; prompt: string }

const manifest = new Map(
  readFileSync(resolve('scripts/bench/manifest-120.tsv'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf('\t')
      return [line.slice(0, tab), line.slice(tab + 1).trim()] as const
    }),
)

const load = (files: string[]): Brief[] =>
  files.map((file) => {
    const prompt = manifest.get(file)
    if (!prompt) throw new Error(`brief not in manifest: ${file}`)
    return { id: file.replace(/\.png$/, ''), prompt }
  })

export const briefsFor = (
  category: string,
): { train: Brief[]; holdout: Brief[] } => {
  const files = BRIEF_FILES[category]
  if (!files) {
    throw new Error(
      `no brief set for category "${category}" — have: ${Object.keys(BRIEF_FILES).join(', ')}`,
    )
  }
  return { train: load(files.train), holdout: load(files.holdout) }
}
