const escapeSvgText = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] ?? character,
  )

/** A reusable, brandable bottle silhouette for briefs without a true product asset. */
export const renderBottleHeroArt = (brandName: string): string => {
  const brand = escapeSvgText(
    brandName.trim().slice(0, 28).toUpperCase() || 'ATELIER',
  )
  const brandSize = brand.length > 14 ? 24 : brand.length > 9 ? 29 : 36
  return `<svg class="hero-bottle" data-sf-bottle-art viewBox="0 0 420 900" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${brand} bottle" preserveAspectRatio="xMidYMid meet">
  <defs>
    <linearGradient id="sf-glass" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0a2530" stop-opacity=".92"/>
      <stop offset=".12" stop-color="#a7d8cf" stop-opacity=".75"/>
      <stop offset=".28" stop-color="#e8f5ec" stop-opacity=".42"/>
      <stop offset=".57" stop-color="#6c9b94" stop-opacity=".67"/>
      <stop offset=".83" stop-color="#d3ede2" stop-opacity=".53"/>
      <stop offset="1" stop-color="#102d36" stop-opacity=".94"/>
    </linearGradient>
    <linearGradient id="sf-spirit" x1="0" y1="0" x2=".8" y2="1">
      <stop offset="0" stop-color="#b3cbb7" stop-opacity=".44"/>
      <stop offset=".45" stop-color="#78968e" stop-opacity=".73"/>
      <stop offset="1" stop-color="#29494a" stop-opacity=".88"/>
    </linearGradient>
    <linearGradient id="sf-metal" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#654f31"/>
      <stop offset=".16" stop-color="#dcc49a"/>
      <stop offset=".43" stop-color="#90704a"/>
      <stop offset=".72" stop-color="#e8d6b0"/>
      <stop offset="1" stop-color="#5e482e"/>
    </linearGradient>
    <linearGradient id="sf-paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f5edd8"/>
      <stop offset=".5" stop-color="#e5d8b7"/>
      <stop offset="1" stop-color="#c9b992"/>
    </linearGradient>
    <radialGradient id="sf-glow" cx="50%" cy="48%" r="48%">
      <stop offset="0" stop-color="#d9e9d4" stop-opacity=".42"/>
      <stop offset="1" stop-color="#d9e9d4" stop-opacity="0"/>
    </radialGradient>
    <filter id="sf-depth" x="-45%" y="-25%" width="190%" height="165%">
      <feDropShadow dx="0" dy="26" stdDeviation="21" flood-color="#010e15" flood-opacity=".48"/>
    </filter>
  </defs>
  <ellipse cx="210" cy="435" rx="198" ry="371" fill="url(#sf-glow)"/>
  <ellipse cx="211" cy="835" rx="142" ry="19" fill="#061923" opacity=".34"/>
  <g filter="url(#sf-depth)">
    <path d="M166 144h88v65c0 11 6 21 17 28l34 21c30 18 48 49 48 84v431c0 32-24 57-55 57H122c-31 0-55-25-55-57V342c0-35 18-66 48-84l34-21c11-7 17-17 17-28z" fill="url(#sf-glass)" stroke="#9fc9bf" stroke-width="3"/>
    <path d="M79 380h262v390c0 28-20 48-47 48H126c-27 0-47-20-47-48z" fill="url(#sf-spirit)" opacity=".83"/>
    <path d="M82 380c62-8 185-8 256 0" fill="none" stroke="#d9eada" stroke-opacity=".58" stroke-width="4"/>
    <path d="M96 325c0-25 10-40 34-55l35-21c19-12 25-24 25-43v-56" fill="none" stroke="#f2fff4" stroke-opacity=".61" stroke-width="11" stroke-linecap="round"/>
    <path d="M112 341v413c0 26 7 38 22 46" fill="none" stroke="#f1fff7" stroke-opacity=".35" stroke-width="9" stroke-linecap="round"/>
    <path d="M321 324v432c0 24-8 40-23 49" fill="none" stroke="#0b2b36" stroke-opacity=".45" stroke-width="15" stroke-linecap="round"/>
    <path d="M127 810h166" stroke="#f0ead5" stroke-opacity=".48" stroke-width="5" stroke-linecap="round"/>
    <path d="M166 138h88v91h-88z" fill="url(#sf-glass)" stroke="#b4d7ca" stroke-width="2"/>
    <path d="M157 108h106v45H157z" fill="url(#sf-metal)" stroke="#8f7755" stroke-width="2"/>
    <path d="M157 118h106M157 128h106M157 138h106" stroke="#f5e1b9" stroke-opacity=".38" stroke-width="2"/>
    <path d="M168 70h84v41h-84z" fill="url(#sf-metal)" stroke="#664d2f" stroke-width="2"/>
    <path d="M174 79h72" stroke="#f9e9ca" stroke-opacity=".58" stroke-width="2"/>
    <path d="M179 88h62" stroke="#705b39" stroke-opacity=".58" stroke-width="1"/>
    <path d="M177 106h66" stroke="#4f402d" stroke-width="3"/>
    <rect x="99" y="386" width="222" height="327" rx="4" fill="#132f3b" stroke="#d7c59f" stroke-width="4"/>
    <rect x="111" y="398" width="198" height="303" rx="2" fill="url(#sf-paper)"/>
    <path d="M129 420h162M129 678h162" stroke="#7f6846" stroke-width="1.4"/>
    <path d="M140 431h140M140 667h140" stroke="#9d8867" stroke-width=".8"/>
    <circle cx="210" cy="483" r="29" fill="none" stroke="#817051" stroke-width="1.4"/>
    <path d="M210 455v56M182 483h56M190 463l40 40M230 463l-40 40" stroke="#817051" stroke-width="1.2"/>
    <circle cx="210" cy="483" r="5" fill="#817051"/>
    <text x="210" y="544" text-anchor="middle" fill="#173541" font-family="Georgia,serif" font-size="${brandSize}" font-weight="700" letter-spacing="2">${brand}</text>
    <path d="M154 563h112" stroke="#867352" stroke-width="1.5"/>
    <text x="210" y="592" text-anchor="middle" fill="#4d554b" font-family="Arial,sans-serif" font-size="11" letter-spacing="4">SMALL BATCH</text>
    <text x="210" y="622" text-anchor="middle" fill="#4d554b" font-family="Georgia,serif" font-size="17" font-style="italic">No. 001 / Limited Release</text>
    <path d="M168 646c25-12 59-12 84 0" fill="none" stroke="#867352" stroke-width="1.1"/>
    <path d="M210 636v19M200 641l10 14 10-14" fill="none" stroke="#867352" stroke-width="1"/>
  </g>
</svg>`
}

/** Replace only a visibly crude model-authored bottle; retain richer artwork. */
export const enhancePinnedBottleHero = (
  html: string,
  brief: string,
  brandName: string,
): { html: string; enhanced: boolean } => {
  if (!/\bbottle\b/i.test(brief)) return { html, enhanced: false }
  const hero = /<[^>]*\bdata-hero-subject\b[^>]*>/i.exec(html)
  if (hero?.index === undefined) return { html, enhanced: false }
  const remaining = html.slice(hero.index + hero[0].length)
  const svg = /<svg\b[\s\S]*?<\/svg>/i.exec(remaining)
  if (svg?.index === undefined || svg.index > 8_000)
    return { html, enhanced: false }
  const detailCount = (
    svg[0].match(
      /<(?:path|rect|ellipse|circle|polygon|line|linearGradient|radialGradient)\b/gi,
    ) ?? []
  ).length
  if (detailCount >= 12) return { html, enhanced: false }
  const start = hero.index + hero[0].length + svg.index
  return {
    html:
      html.slice(0, start) +
      renderBottleHeroArt(brandName) +
      html.slice(start + svg[0].length),
    enhanced: true,
  }
}
