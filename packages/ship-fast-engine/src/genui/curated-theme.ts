/**
 * Curated theme — picks the best preset for a design direction.
 *
 * The system already generates nice themes by default. This module just maps
 * the design direction (aesthetic, industry, mood) to the best existing preset.
 * No LLM call needed — pure deterministic mapping.
 *
 * Users can still switch to any preset via the ThemePicker.
 */

import type { ThemeStyles } from '../theme-presets.ts'
import { defaultPresets } from '../theme-presets.ts'

export interface DesignDirectionForTheme {
  aesthetic?: string
  industry?: string
  mood?: string
}

/**
 * Pick the best preset theme for a design direction.
 */
export function pickCuratedPreset(direction: DesignDirectionForTheme): string {
  const { aesthetic, industry, mood } = direction

  const aestheticMap: Record<string, string> = {
    'neo-brutalist': 'neo-brutalism',
    brutalist: 'neo-brutalism',
    'editorial-serif': 'vintage-paper',
    editorial: 'vintage-paper',
    'warm-playful': 'bubblegum',
    playful: 'bubblegum',
    'luxury-minimal': 'elegant-luxury',
    luxury: 'elegant-luxury',
    'terminal-mono': 'mono',
    terminal: 'mono',
    cyberpunk: 'cyberpunk',
    'dark-tech': 'darkmatter',
    minimal: 'vercel',
    modern: 'modern-minimal',
    corporate: 'corporate',
    organic: 'sage-garden',
    natural: 'nature',
    cozy: 'caffeine',
    warm: 'mocha-mousse',
    cool: 'clean-slate',
    vibrant: 'quantum-rose',
    calm: 'sage-garden',
  }

  if (aesthetic && aestheticMap[aesthetic]) return aestheticMap[aesthetic]

  const industryMap: Record<string, string> = {
    saas: 'modern-minimal',
    startup: 'violet-bloom',
    devtool: 'darkmatter',
    developer: 'darkmatter',
    infra: 'perpetuity',
    restaurant: 'mocha-mousse',
    cafe: 'caffeine',
    coffee: 'caffeine',
    law: 'vintage-paper',
    legal: 'vintage-paper',
    finance: 'amber-minimal',
    banking: 'corporate',
    healthcare: 'ocean-breeze',
    wellness: 'sage-garden',
    fashion: 'elegant-luxury',
    beauty: 'quantum-rose',
    gaming: 'retro-arcade',
    retail: 't3-chat',
    ecommerce: 't3-chat',
    education: 'clean-slate',
    agency: 'vercel',
    portfolio: 'vercel',
    photography: 'starry-night',
    travel: 'sunset-horizon',
    realestate: 'amber-minimal',
    government: 'corporate',
  }

  if (industry) {
    const key = industry.toLowerCase()
    for (const [k, v] of Object.entries(industryMap)) {
      if (key.includes(k)) return v
    }
  }

  if (mood) {
    const m = mood.toLowerCase()
    if (m.includes('warm')) return 'mocha-mousse'
    if (m.includes('cool')) return 'clean-slate'
    if (m.includes('mono')) return 'mono'
    if (m.includes('vibrant')) return 'quantum-rose'
    if (m.includes('calm')) return 'sage-garden'
    if (m.includes('dark')) return 'darkmatter'
  }

  return 'violet-bloom'
}

/**
 * Deterministic curated theme — picks a preset and returns its styles.
 */
export function deterministicCuratedTheme(
  direction: DesignDirectionForTheme,
): ThemeStyles {
  const presetName = pickCuratedPreset(direction)
  return defaultPresets[presetName].styles
}
