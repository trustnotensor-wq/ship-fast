/**
 * Design Reference Analysis Methodology
 *
 * Parses a reference URL via agent-browser and extracts a structured
 * design DNA profile — not just colors, but the full visual language:
 *
 * 1. COLOR RATIO — dominant/secondary/accent with area-weighted ratios
 * 2. TYPOGRAPHY — display + body fonts, heading scale, weight contrast
 * 3. LAYOUT — grid type, column structure, spacing rhythm, asymmetry
 * 4. COMPONENTS — nav style, card style, button style, section patterns
 * 5. VISUAL STYLE — classification (minimal/editorial/bold/playful/premium)
 * 6. IMAGERY — photographic/illustrated/abstract, treatment, prominence
 * 7. MOTION HINTS — transitions, hover patterns, scroll behavior
 *
 * This structured brief is injected into the system prompt as a
 * MANDATORY DESIGN CONTRACT so the LLM reproduces the visual direction
 * without copying protected brand assets.
 */

import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import * as os from 'node:os'
import { assertPublicUrl } from '@ship-fast/engine/clone/security.ts'

export type DesignReferenceAnalysis = {
  url: string
  title: string
  // Color
  dominantColors: string[]
  backgroundColor: string
  accentColor: string
  textColor: string
  colorRatio: { dominant: string; secondary: string; accent: string }
  // Typography
  fontFamilies: string[]
  displayFont: string
  bodyFont: string
  headingScale: string
  // Layout
  layoutPattern: string
  columnStructure: string
  spacingRhythm: string
  // Components
  navStyle: string
  cardStyle: string
  buttonStyle: string
  // Visual
  visualStyle: string
  imageryStyle: string
  // Full brief
  designBrief: string
}

const SESSION_PREFIX = 'design-ref'

function agentBrowser(
  command: string[],
  options: { timeoutMs?: number; session?: string } = {},
): string {
  const session = options.session ?? `${SESSION_PREFIX}-${process.pid}`
  const fullCommand = ['--session', session, ...command]
  // argv array, no shell: the URL is attacker-controlled and must never be
  // interpreted by /bin/sh.
  return execFileSync('agent-browser', fullCommand, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: options.timeoutMs ?? 30_000,
  }).trim()
}

/**
 * Analyze a design reference URL by opening it in agent-browser,
 * running a comprehensive design extraction eval, taking a screenshot
 * for pixel-level color analysis, and assembling a structured brief.
 */
export async function analyzeDesignReference(
  url: string,
): Promise<DesignReferenceAnalysis> {
  // SSRF guard (http/https only, DNS-resolved, no private/loopback/metadata
  // hosts) — the browser below would otherwise fetch any URL we are handed.
  await assertPublicUrl(url)

  const session = `${SESSION_PREFIX}-${Date.now()}`

  try {
    try {
      agentBrowser(['close', '--all'], { session })
    } catch {
      // Ignore — no stale sessions
    }

    agentBrowser(['open', url], { session, timeoutMs: 30_000 })
    await new Promise((r) => setTimeout(r, 3000))

    // ── Phase 1: Computed style extraction ──────────────────────
    // Extract colors, fonts, layout, spacing, component patterns
    // from the live rendered page in one comprehensive eval.
    // Script is base64-encoded to avoid shell escaping issues.
    const extractionScript = `(() => {
      const results = {
        title: document.title,
        colors: { bg: [], text: [], border: [], accent: [] },
        fonts: { display: [], body: [], all: [] },
        layout: {
          maxWidths: [],
          sectionCount: 0,
          gridColumns: [],
          hasHero: false,
          hasStickyNav: false,
          hasSidebar: false,
          hasFullbleed: false,
          paddingValues: [],
        },
        components: {
          nav: { style: '', position: '', items: 0 },
          cards: { count: 0, style: '', hasImage: false },
          buttons: { count: 0, styles: '', hasRadius: false },
          headings: { h1: [], h2: [], h3: [] },
        },
        imagery: { imgCount: 0, hasObjectFit: false, bgImages: 0 },
        motion: { hasTransition: false, hasTransform: false, hasAnimation: false },
      };

      const sampleEls = document.querySelectorAll('body, header, nav, section, footer, h1, h2, h3, p, a, button, [class*="hero"], [class*="card"], [class*="btn"], [class*="button"], [class*="primary"], [class*="cta"]');
      for (const el of Array.from(sampleEls).slice(0, 80)) {
        const c = getComputedStyle(el);
        if (c.backgroundColor && c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent') {
          results.colors.bg.push(c.backgroundColor);
        }
        if (c.color) results.colors.text.push(c.color);
        if (c.borderColor && c.borderColor !== 'rgba(0, 0, 0, 0)' && c.borderColor !== 'transparent') {
          results.colors.border.push(c.borderColor);
        }
        if (el.tagName === 'A' || el.tagName === 'BUTTON' || (el.className && (el.className.includes('btn') || el.className.includes('button') || el.className.includes('primary')))) {
          if (c.backgroundColor && c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent') {
            results.colors.accent.push(c.backgroundColor);
          }
          if (c.color && c.color !== 'rgb(0, 0, 255)') results.colors.accent.push(c.color);
        }
        if (c.fontFamily) {
          const first = c.fontFamily.split(',')[0].trim().replace(/['\u0022']/g, '');
          results.fonts.all.push(first);
          if (el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'H3') {
            results.fonts.display.push(first);
          } else {
            results.fonts.body.push(first);
          }
        }
      }

      results.layout.sectionCount = document.querySelectorAll('section, [class*="section"], header, footer').length;
      const nav = document.querySelector('nav, header');
      if (nav) {
        const navStyle = getComputedStyle(nav);
        results.components.nav.position = navStyle.position;
        results.layout.hasStickyNav = navStyle.position === 'fixed' || navStyle.position === 'sticky';
        results.components.nav.items = nav.querySelectorAll('a, button').length;
      }
      const hero = document.querySelector('[class*="hero"], header h1, section h1');
      results.layout.hasHero = !!hero;
      const fullbleed = document.querySelector('[class*="full-bleed"], [class*="fullbleed"], [style*="width: 100vw"], [style*="width:100vw"]');
      results.layout.hasFullbleed = !!fullbleed;
      const sidebar = document.querySelector('[class*="sidebar"], aside, [class*="aside"]');
      results.layout.hasSidebar = !!sidebar;

      for (const el of Array.from(document.querySelectorAll('section, [class*="grid"], [class*="cards"], [class*="features"]')).slice(0, 10)) {
        const c = getComputedStyle(el);
        if (c.display === 'grid') {
          const cols = c.gridTemplateColumns.split(' ').length;
          results.layout.gridColumns.push(cols);
        }
        const maxW = c.maxWidth;
        if (maxW && maxW !== 'none') results.layout.maxWidths.push(maxW);
        const pad = c.padding;
        if (pad && pad !== '0px') results.layout.paddingValues.push(pad);
      }

      const cards = document.querySelectorAll('[class*="card"], [class*="feature"], article');
      results.components.cards.count = cards.length;
      if (cards.length > 0) {
        const cardStyle = getComputedStyle(cards[0]);
        results.components.cards.style = 'radius:' + cardStyle.borderRadius + '; border:' + cardStyle.borderWidth + '; shadow:' + (cardStyle.boxShadow !== 'none' ? 'yes' : 'no');
        results.components.cards.hasImage = !!cards[0].querySelector('img');
      }

      const buttons = document.querySelectorAll('button, [class*="btn"], a[class*="button"]');
      results.components.buttons.count = buttons.length;
      if (buttons.length > 0) {
        const btnStyle = getComputedStyle(buttons[0]);
        results.components.buttons.styles = 'bg:' + btnStyle.backgroundColor + '; color:' + btnStyle.color + '; radius:' + btnStyle.borderRadius + '; padding:' + btnStyle.padding + '; weight:' + btnStyle.fontWeight;
        results.components.buttons.hasRadius = parseFloat(btnStyle.borderRadius) > 0;
      }

      for (const tag of ['h1', 'h2', 'h3']) {
        const el = document.querySelector(tag);
        if (el) {
          const c = getComputedStyle(el);
          results.components.headings[tag].push('size:' + c.fontSize + '; weight:' + c.fontWeight + '; family:' + c.fontFamily.split(',')[0].trim().replace(/['\u0022']/g, ''));
        }
      }

      const imgs = document.querySelectorAll('img');
      results.imagery.imgCount = imgs.length;
      results.imagery.hasObjectFit = Array.from(imgs).some(img => getComputedStyle(img).objectFit !== 'fill');
      results.imagery.bgImages = Array.from(document.querySelectorAll('*')).filter(el => getComputedStyle(el).backgroundImage !== 'none').length;

      for (const el of Array.from(document.querySelectorAll('*')).slice(0, 100)) {
        const c = getComputedStyle(el);
        if (c.transition && c.transition !== 'all 0s ease 0s') results.motion.hasTransition = true;
        if (c.transform && c.transform !== 'none') results.motion.hasTransform = true;
        if (c.animation && c.animation !== 'none') results.motion.hasAnimation = true;
      }

      return JSON.stringify(results);
    })()`

    const extractionRaw = agentBrowser(['eval', extractionScript], {
      session,
      timeoutMs: 15_000,
    })
    const parsed = JSON.parse(extractionRaw)
    const data = typeof parsed === 'string' ? JSON.parse(parsed) : parsed

    // ── Phase 2: Screenshot pixel analysis ───────────────────────
    const screenshotPath = path.join(
      os.tmpdir(),
      `design-ref-${Date.now()}.png`,
    )
    agentBrowser(['screenshot', screenshotPath], { session })
    const screenshotBuffer = await fs.readFile(screenshotPath)
    const pixelColors = await extractDominantColors(screenshotBuffer)
    await fs.unlink(screenshotPath).catch(() => {})

    // ── Phase 3: Assemble structured analysis ────────────────────
    const bgColor = mostCommon(data.colors.bg) ?? '#ffffff'
    const textColor = mostCommon(data.colors.text) ?? '#000000'
    const accentColor =
      mostCommon(data.colors.accent) ?? pixelColors[0] ?? '#000000'
    const displayFont = mostCommon(data.fonts.display) ?? 'unknown'
    const bodyFont = mostCommon(data.fonts.body) ?? 'unknown'
    const fontFamilies = deduplicate([
      ...data.fonts.display,
      ...data.fonts.body,
    ]).slice(0, 4)

    // Color ratio: dominant = most common bg, secondary = text, accent = buttons
    const colorRatio = {
      dominant: bgColor,
      secondary: textColor,
      accent: accentColor,
    }

    // Layout pattern classification
    const gridCols = data.layout.gridColumns ?? []
    const layoutPattern = classifyLayout(data.layout, gridCols)
    const columnStructure =
      gridCols.length > 0
        ? `${mostCommon(gridCols.map(String))}-column grid`
        : 'single column'
    const spacingRhythm = classifySpacing(data.layout.paddingValues ?? [])

    // Component styles
    const navStyle = classifyNav(data.components.nav)
    const cardStyle = classifyCards(data.components.cards)
    const buttonStyle = classifyButtons(data.components.buttons)

    // Visual style classification
    const visualStyle = classifyVisualStyle(data, pixelColors)
    const imageryStyle = classifyImagery(data.imagery)

    // Heading scale
    const headingScale = formatHeadingScale(data.components.headings)

    // ── Phase 4: Build the design brief ──────────────────────────
    const designBrief = buildDesignBrief({
      url,
      title: data.title,
      colorRatio,
      dominantColors: pixelColors.slice(0, 6),
      displayFont,
      bodyFont,
      headingScale,
      layoutPattern,
      columnStructure,
      spacingRhythm,
      navStyle,
      cardStyle,
      buttonStyle,
      visualStyle,
      imageryStyle,
    })

    return {
      url,
      title: data.title,
      dominantColors: pixelColors.slice(0, 6),
      backgroundColor: bgColor,
      accentColor,
      textColor,
      colorRatio,
      fontFamilies,
      displayFont,
      bodyFont,
      headingScale,
      layoutPattern,
      columnStructure,
      spacingRhythm,
      navStyle,
      cardStyle,
      buttonStyle,
      visualStyle,
      imageryStyle,
      designBrief,
    }
  } finally {
    try {
      agentBrowser(['close', '--all'], { session })
    } catch {
      // Ignore
    }
  }
}

// ── Pixel color extraction ──────────────────────────────────────

async function extractDominantColors(pngBuffer: Buffer): Promise<string[]> {
  const { PNG } = await import('pngjs')
  const png = PNG.sync.read(pngBuffer)

  const colorBuckets = new Map<string, number>()
  const step = 20

  for (let y = 0; y < png.height; y += step) {
    for (let x = 0; x < png.width; x += step) {
      const idx = (png.width * y + x) << 2
      const r = png.data[idx]
      const g = png.data[idx + 1]
      const b = png.data[idx + 2]
      const a = png.data[idx + 3]

      if (a < 128) continue
      const brightness = (r + g + b) / 3
      if (brightness > 245 || brightness < 10) continue

      const qr = (r >> 4) << 4
      const qg = (g >> 4) << 4
      const qb = (b >> 4) << 4
      const key = `${qr},${qg},${qb}`
      colorBuckets.set(key, (colorBuckets.get(key) ?? 0) + 1)
    }
  }

  return [...colorBuckets.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([key]) => {
      const [r, g, b] = key.split(',').map(Number)
      return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
    })
}

// ── Classification helpers ──────────────────────────────────────

function mostCommon(arr: string[]): string | undefined {
  if (!arr || arr.length === 0) return undefined
  const counts = new Map<string, number>()
  for (const v of arr) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

function deduplicate(arr: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const v of arr) {
    if (v && !seen.has(v)) {
      seen.add(v)
      result.push(v)
    }
  }
  return result
}

function classifyLayout(
  layout: Record<string, unknown>,
  gridCols: number[],
): string {
  const hasHero = layout.hasHero
  const hasSidebar = layout.hasSidebar
  const hasFullbleed = layout.hasFullbleed
  const sectionCount = layout.sectionCount as number

  if (hasSidebar) return 'sidebar + main content area'
  if (hasFullbleed && hasHero) return 'full-bleed cinematic with hero'
  if (gridCols.length > 0) {
    const cols = mostCommon(gridCols.map(String))
    return `${cols}-column grid layout${hasHero ? ' with hero header' : ''}`
  }
  if (sectionCount > 5)
    return 'vertical narrative scroll with multiple sections'
  if (hasHero) return 'hero-led single-page layout'
  return 'single-column stacked layout'
}

function classifySpacing(paddingValues: string[]): string {
  if (paddingValues.length === 0) return 'standard'
  const hasLarge = paddingValues.some((p) => {
    const match = p.match(/(\d+)px/)
    return match && parseInt(match[1]) > 40
  })
  const hasSmall = paddingValues.some((p) => {
    const match = p.match(/(\d+)px/)
    return match && parseInt(match[1]) < 16
  })
  if (hasLarge && !hasSmall) return 'generous, airy spacing'
  if (hasSmall && !hasLarge) return 'compact, dense spacing'
  return 'balanced spacing rhythm'
}

function classifyNav(nav: {
  style: string
  position: string
  items: number
}): string {
  if (!nav || nav.items === 0) return 'minimal or no navigation'
  if (nav.position === 'fixed' || nav.position === 'sticky')
    return `sticky ${nav.items}-item navigation bar`
  return `${nav.items}-item top navigation bar`
}

function classifyCards(cards: {
  count: number
  style: string
  hasImage: boolean
}): string {
  if (cards.count === 0) return 'no card components'
  const parts: string[] = [`${cards.count} cards`]
  if (cards.hasImage) parts.push('with images')
  if (cards.style) parts.push(`(${cards.style})`)
  return parts.join(' ')
}

function classifyButtons(buttons: {
  count: number
  styles: string
  hasRadius: boolean
}): string {
  if (buttons.count === 0) return 'no buttons detected'
  const parts: string[] = [`${buttons.count} buttons`]
  if (buttons.hasRadius) parts.push('rounded')
  else parts.push('sharp/square')
  if (buttons.styles) parts.push(`(${buttons.styles})`)
  return parts.join(' ')
}

function classifyVisualStyle(
  data: Record<string, unknown>,
  pixelColors: string[],
): string {
  const darkPixels = pixelColors.filter((c) => {
    const r = parseInt(c.slice(1, 3), 16)
    const g = parseInt(c.slice(3, 5), 16)
    const b = parseInt(c.slice(5, 7), 16)
    return (r + g + b) / 3 < 80
  }).length
  const isDark = darkPixels > pixelColors.length / 2

  const sectionCount = (data.layout as Record<string, unknown>)
    .sectionCount as number
  const cardCount = (data.components as Record<string, unknown>).cards as {
    count: number
  }
  const hasGrid = (data.layout as Record<string, unknown>)
    .gridColumns as number[]

  const traits: string[] = []
  if (isDark) traits.push('dark mode')
  else traits.push('light mode')

  if (sectionCount > 6) traits.push('content-rich')
  else if (sectionCount <= 3) traits.push('minimal')

  if (cardCount && cardCount.count > 4) traits.push('card-heavy')
  if (hasGrid && hasGrid.length > 0) traits.push('grid-based')

  return traits.join(', ')
}

function classifyImagery(imagery: {
  imgCount: number
  hasObjectFit: boolean
  bgImages: number
}): string {
  if (imagery.imgCount === 0 && imagery.bgImages === 0)
    return 'no imagery — text/typography-driven'
  const parts: string[] = []
  if (imagery.imgCount > 5) parts.push('image-heavy')
  else if (imagery.imgCount > 0) parts.push(`${imagery.imgCount} images`)
  if (imagery.bgImages > 3) parts.push('background-image layers')
  if (imagery.hasObjectFit) parts.push('properly cropped (object-fit)')
  return parts.join(', ') || 'minimal imagery'
}

function formatHeadingScale(headings: Record<string, string[]>): string {
  const parts: string[] = []
  for (const tag of ['h1', 'h2', 'h3']) {
    if (headings[tag] && headings[tag].length > 0) {
      parts.push(`${tag}: ${headings[tag][0]}`)
    }
  }
  return parts.join(' | ') || 'standard heading scale'
}

// ── Design brief assembly ───────────────────────────────────────

function buildDesignBrief(analysis: {
  url: string
  title: string
  colorRatio: { dominant: string; secondary: string; accent: string }
  dominantColors: string[]
  displayFont: string
  bodyFont: string
  headingScale: string
  layoutPattern: string
  columnStructure: string
  spacingRhythm: string
  navStyle: string
  cardStyle: string
  buttonStyle: string
  visualStyle: string
  imageryStyle: string
}): string {
  return [
    `REFERENCE: "${analysis.title}" (${analysis.url})`,
    '',
    'COLOR CONTRACT (60-30-10 ratio — use these EXACT values as CSS custom properties on :root):',
    `- Dominant 60%: ${analysis.colorRatio.dominant}`,
    `- Secondary 30%: ${analysis.colorRatio.secondary}`,
    `- Accent 10%: ${analysis.colorRatio.accent}`,
    `- Palette: ${analysis.dominantColors.join(', ')}`,
    `- Do NOT use Tailwind blue, purple gradients, or any default SaaS palette`,
    '',
    'TYPOGRAPHY:',
    `- Display font: ${analysis.displayFont}`,
    `- Body font: ${analysis.bodyFont}`,
    `- ${analysis.headingScale}`,
    '',
    'LAYOUT:',
    `- Pattern: ${analysis.layoutPattern}`,
    `- Structure: ${analysis.columnStructure}`,
    `- Spacing: ${analysis.spacingRhythm}`,
    '',
    'COMPONENTS:',
    `- Navigation: ${analysis.navStyle}`,
    `- Cards: ${analysis.cardStyle}`,
    `- Buttons: ${analysis.buttonStyle}`,
    '',
    'VISUAL DIRECTION:',
    `- Style: ${analysis.visualStyle}`,
    `- Imagery: ${analysis.imageryStyle}`,
    '',
    'Do not copy text, logos, brand names, or page structure from the reference. Use ONLY the colors, typography, layout patterns, and visual direction as aesthetic guidance for an original design.',
  ].join('\n')
}

/**
 * Format the design reference analysis as a system prompt block.
 * Injected as a MANDATORY DESIGN CONTRACT in the system prompt.
 */
export function formatDesignReferencePromptBlock(
  analysis: DesignReferenceAnalysis,
): string {
  return analysis.designBrief
}
