import type { StoryMediaSelection } from '@/features/generation/server/story-media'
import type {
  StoryArtifact,
  StoryPlan,
} from '@/features/generation/server/story-contract'
import {
  buildSceneRenderer,
  type StoryScene,
} from '@/features/generation/server/story-scene'

const escapeText = (value: string): string =>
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

export const renderStoryNarrative = (value: string): string => {
  const paragraphs = value
    .split(/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/)
    .filter((paragraph) => paragraph.trim())
  if (paragraphs.length < 2)
    return `<p class="sf-story-narrative">${escapeText(value)}</p>`
  return `<div class="sf-story-narrative">${paragraphs.map((paragraph) => `<p>${escapeText(paragraph.trim())}</p>`).join('')}</div>`
}

const chapterNumber = (index: number): string =>
  String(index + 1).padStart(2, '0')

const hasWideCanvas = (scene: StoryScene): boolean => {
  if (scene.kind === 'media') return false
  const viewBox = scene.markup
    .match(/\bviewBox\s*=\s*["']([^"']+)["']/i)?.[1]
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  return Boolean(
    viewBox &&
    viewBox.length === 4 &&
    viewBox[3] > 0 &&
    viewBox[2] / viewBox[3] >= 2,
  )
}

const mediaFigure = ({
  chapterIndex,
  asset,
  alt,
  fit,
}: StoryMediaSelection): string => {
  const id = `sf-story-video-${chapterIndex}`
  const creditUrl = (value: string): string => {
    if (asset.provider !== 'unsplash') return value
    const url = new URL(value)
    url.searchParams.set('utm_source', 'ship_fast')
    url.searchParams.set('utm_medium', 'referral')
    return url.href
  }
  const credit =
    asset.creator && asset.creatorUrl
      ? `<a href="${escapeText(creditUrl(asset.creatorUrl))}" target="_blank" rel="noopener noreferrer">${escapeText(asset.creator)}</a> · `
      : ''
  return `<figure data-story-media="${chapterIndex}" class="sf-story-media-figure">
    ${
      asset.kind === 'video'
        ? `<video id="${id}" data-story-video muted loop playsinline preload="none" src="${escapeText(asset.url)}" poster="${escapeText(asset.posterUrl ?? '')}" aria-label="${escapeText(alt)}" style="object-fit:${fit}"></video><button type="button" data-story-video-toggle aria-controls="${id}">Play video</button>`
        : `<img src="${escapeText(asset.url)}" alt="${escapeText(alt)}" loading="${chapterIndex === 0 ? 'eager' : 'lazy'}" style="object-fit:${fit}">`
    }
    <figcaption>${credit}<a href="${escapeText(creditUrl(asset.providerUrl))}" target="_blank" rel="noopener noreferrer">${escapeText(asset.provider)}</a></figcaption>
  </figure>`
}

/** Narrative and layout stay deterministic; the scene contributes only its owned illustration. */
export const createStoryArtifact = (
  plan: StoryPlan,
  scene: StoryScene,
  composition: 'editorial' | 'technical' | 'immersive' = plan.composition,
): StoryArtifact => ({
  markup: `<section id="sf-story" data-story-composition="${composition}" data-story-scene="${scene.kind === 'media' ? 'media' : 'illustration'}" ${scene.kind === 'media' ? 'data-story-media-layout="sequence"' : ''} data-story-art-layout="${composition === 'immersive' && hasWideCanvas(scene) ? 'wide' : 'split'}" aria-labelledby="sf-story-title">
    <nav class="sf-story-index" aria-label="Story chapters">
      <span class="sf-story-index-title" data-story-current-chapter>01 / ${chapterNumber(plan.chapters.length - 1)} — ${escapeText(plan.chapters[0].heading)}</span>
      <ol>${plan.chapters.map((chapter, index) => `<li><a href="#${escapeText(chapter.id)}" data-story-chapter-link="${index}"${index === 0 ? ' aria-current="step"' : ''} aria-label="Chapter ${index + 1} of ${plan.chapters.length}: ${escapeText(chapter.heading)}"><span aria-hidden="true">${chapterNumber(index)}</span><span class="sf-story-link-label">${escapeText(chapter.heading)}</span></a></li>`).join('')}</ol>
    </nav>
    ${scene.kind === 'media' || (composition === 'immersive' && hasWideCanvas(scene)) ? `<header class="sf-story-opening"><h1 id="sf-story-title">${escapeText(scene.kind === 'media' ? scene.opening.title : plan.title)}</h1><p class="sf-story-premise">${escapeText(scene.kind === 'media' ? scene.opening.premise : plan.premise)}</p></header>` : ''}
    <div class="sf-story-layout"${scene.kind === 'media' ? ' data-story-protagonist' : ''}>
      ${
        scene.kind === 'media'
          ? ''
          : `<div class="sf-story-art-track"><figure class="sf-story-figure">
        <div class="sf-story-art" data-story-protagonist>${scene.markup}</div>
        <figcaption><span>${escapeText(plan.title)}</span><span aria-hidden="true">01 — ${chapterNumber(plan.chapters.length - 1)}</span></figcaption>
        <div class="sf-story-progress" aria-hidden="true"><span></span></div>
      </figure></div>`
      }
      <div class="sf-story-copy">
        ${plan.chapters
          .map(
            (
              chapter,
              index,
            ) => `<article id="${escapeText(chapter.id)}" class="sf-story-chapter" data-story-chapter${scene.kind === 'media' ? ` data-story-chapter-layout="${index === 0 || scene.selections[index].asset.kind === 'video' ? 'wide' : index % 2 ? 'inset' : 'reverse'}"` : ''}>
          <div class="sf-story-chapter-text">
          <span class="sf-story-chapter-number" aria-hidden="true">${chapterNumber(index)}<span> / ${chapterNumber(plan.chapters.length - 1)}</span></span>
          ${index === 0 && scene.kind !== 'media' && !(composition === 'immersive' && hasWideCanvas(scene)) ? `<h1 id="sf-story-title">${escapeText(plan.title)}</h1><p class="sf-story-premise">${escapeText(plan.premise)}</p>` : ''}
          <h2>${escapeText(chapter.heading)}</h2>${renderStoryNarrative(scene.kind === 'media' ? scene.selections[index].narrative : chapter.narrative)}</div>
          ${scene.kind === 'media' ? `<div data-story-media-home="${index}">${mediaFigure(scene.selections[index])}</div>` : ''}
        </article>`,
          )
          .join('')}
        <details class="sf-story-details" data-story-action><summary>${escapeText(plan.closingAction.label)}<span aria-hidden="true">↗</span></summary><p>${escapeText(plan.closingAction.detail)}</p></details>
      </div>
    </div>
  </section>`,
  css: `:scope{--sf-paper:${plan.palette.background};--sf-ink:${plan.palette.foreground};--sf-accent:${plan.palette.accent};--sf-rule:color-mix(in srgb,var(--sf-ink) 19%,transparent);--sf-muted:color-mix(in srgb,var(--sf-ink) 76%,var(--sf-paper));--sf-display:Georgia,'Times New Roman',serif;--sf-body:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;--sf-label:'SFMono-Regular',Consolas,'Liberation Mono',monospace;display:block;background:var(--sf-paper);color:var(--sf-ink);font:400 16px/1.6 var(--sf-body);padding:0 clamp(20px,5.5vw,96px) clamp(40px,7vw,100px);text-align:left;isolation:isolate}
  *,*::before,*::after{box-sizing:border-box}a{color:inherit}h1,h2,p,figure,ol{margin:0}h1,h2{font-family:var(--sf-display);font-weight:400;font-style:normal;overflow-wrap:anywhere;text-wrap:balance}p{overflow-wrap:anywhere}a:focus-visible,summary:focus-visible{outline:2px solid var(--sf-accent);outline-offset:5px}
  .sf-story-chapter-text{display:contents}.sf-story-index{display:flex;align-items:center;justify-content:space-between;gap:24px;min-height:76px;padding:16px 0;border-bottom:1px solid var(--sf-rule);font:500 11px/1.4 var(--sf-label);letter-spacing:.045em}.sf-story-index-title{max-width:40%;overflow-wrap:anywhere}.sf-story-index ol{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px 14px;padding:0;list-style:none}.sf-story-index a{display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;padding:10px;text-decoration:none;border:1px solid transparent;border-radius:6px}.sf-story-index a[aria-current="step"]{border-color:var(--sf-ink);background:var(--sf-ink);color:var(--sf-paper);font-weight:700}.sf-story-index a:focus-visible{outline:3px solid var(--sf-ink);outline-offset:3px}.sf-story-index a:hover{border-color:var(--sf-ink);text-decoration:underline}.sf-story-link-label{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .sf-story-layout{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);column-gap:clamp(30px,6vw,110px);position:relative}.sf-story-copy{grid-column:1;grid-row:1;min-width:0}.sf-story-art-track{grid-column:2;grid-row:1;min-width:0;padding-top:clamp(38px,7svh,80px)}.sf-story-figure{position:sticky;top:clamp(24px,7svh,76px);width:100%;margin:0}.sf-story-art{display:grid;align-items:center;overflow:clip;min-height:min(58svh,580px);width:100%;aspect-ratio:1/1;max-height:72svh;color:var(--sf-ink)}.sf-story-art>svg{display:block;width:100%;height:auto;max-height:65svh;overflow:visible}.sf-story-figure figcaption{display:flex;justify-content:space-between;gap:16px;padding:15px 0 12px;border-top:1px solid var(--sf-rule);font:400 10px/1.5 var(--sf-label);letter-spacing:.03em;color:var(--sf-muted)}.sf-story-figure figcaption span:first-child{max-width:75%;overflow-wrap:anywhere}.sf-story-figure figcaption span:last-child{white-space:nowrap}.sf-story-progress{height:2px;background:var(--sf-rule)}.sf-story-progress>span{display:block;height:100%;background:var(--sf-accent);transform:scaleX(var(--story-progress,0));transform-origin:left}
  .sf-story-chapter{display:flex;flex-direction:column;justify-content:center;min-height:76svh;padding:clamp(32px,6svh,72px) 0;border-bottom:1px solid var(--sf-rule);scroll-margin-top:24px;position:relative}.sf-story-chapter-number{display:block;margin-bottom:28px;font:500 11px/1.3 var(--sf-label);letter-spacing:.08em;color:var(--sf-accent)}.sf-story-chapter-number>span{color:var(--sf-muted)}h1{font-size:clamp(40px,4.4vw,76px);line-height:1.02;letter-spacing:-.045em;max-width:11ch;margin-bottom:24px}h2{font-size:clamp(30px,3vw,51px);line-height:1.1;letter-spacing:-.035em;max-width:18ch;margin-bottom:22px}.sf-story-chapter:first-child h2{font:600 clamp(15px,1.2vw,18px)/1.4 var(--sf-body);letter-spacing:0;max-width:34ch;margin-top:24px;margin-bottom:10px}.sf-story-premise{font-size:clamp(17px,1.5vw,21px);line-height:1.5;max-width:35ch;color:var(--sf-muted)}.sf-story-narrative{font-size:clamp(16px,1.25vw,19px);line-height:1.7;max-width:38ch;color:var(--sf-muted)}
  .sf-story-narrative>p+p{margin-top:1em}
  .sf-story-details{margin-top:40px;border-top:1px solid var(--sf-rule);border-bottom:1px solid var(--sf-rule);padding:0}.sf-story-details summary{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:24px 0;cursor:pointer;list-style:none;font:500 clamp(18px,1.8vw,25px)/1.3 var(--sf-body);overflow-wrap:anywhere}.sf-story-details summary::-webkit-details-marker{display:none}.sf-story-details summary>span{flex:none;color:var(--sf-accent);transition:transform .2s}.sf-story-details[open] summary>span{transform:rotate(90deg)}.sf-story-details>p{padding:0 0 28px;font-size:17px;white-space:pre-line;color:var(--sf-muted)}
  :scope[data-story-composition="technical"]{--sf-display:var(--sf-body)}:scope[data-story-composition="technical"] .sf-story-layout{grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);column-gap:clamp(24px,4vw,64px)}:scope[data-story-composition="technical"] h1{font-weight:650;letter-spacing:-.065em;font-size:clamp(38px,4vw,68px)}:scope[data-story-composition="technical"] h2{font-weight:550;letter-spacing:-.045em}:scope[data-story-composition="technical"] .sf-story-art{border:1px solid var(--sf-rule);padding:clamp(12px,2vw,30px);background:color-mix(in srgb,var(--sf-ink) 3%,var(--sf-paper));aspect-ratio:6/5}:scope[data-story-composition="technical"] .sf-story-chapter-number{font-size:12px}
  :scope[data-story-composition="immersive"] .sf-story-layout{grid-template-columns:minmax(0,.7fr) minmax(0,1.3fr);column-gap:clamp(24px,4vw,72px)}:scope[data-story-composition="immersive"] h1{font-size:clamp(42px,4.8vw,82px);line-height:.98}:scope[data-story-composition="immersive"] .sf-story-art{aspect-ratio:5/6;min-height:65svh;max-height:76svh}:scope[data-story-composition="immersive"] .sf-story-figure{top:3svh}:scope[data-story-composition="immersive"] .sf-story-art-track{padding-top:4svh}:scope[data-story-composition="immersive"] .sf-story-chapter{min-height:80svh}:scope[data-story-composition="immersive"] .sf-story-chapter:not(:first-child) h2{font-size:clamp(34px,3.7vw,62px)}
  .sf-story-opening{padding:clamp(24px,4vw,48px) 0}.sf-story-opening h1{max-width:22ch;margin-bottom:16px}.sf-story-opening .sf-story-premise{max-width:64ch}
  @media(min-width:701px) and (prefers-reduced-motion:no-preference){
    :scope[data-story-art-layout="wide"] .sf-story-layout{display:block}
    :scope[data-story-art-layout="wide"] .sf-story-art-track{position:sticky;top:0;z-index:2;padding:12px 0 0;background:var(--sf-paper);border-bottom:1px solid var(--sf-rule)}
    :scope[data-story-art-layout="wide"] .sf-story-figure{position:static;top:auto}
    :scope[data-story-art-layout="wide"] .sf-story-art{display:flex;justify-content:center;align-items:center;min-height:0;height:48svh;max-height:none;aspect-ratio:auto}
    :scope[data-story-art-layout="wide"] .sf-story-art>svg{width:auto;height:100%;max-width:100%;max-height:100%}
    :scope[data-story-art-layout="wide"] .sf-story-figure figcaption{padding:8px 0;border-top:0}
    :scope[data-story-art-layout="wide"] .sf-story-copy{width:100%}
    :scope[data-story-art-layout="wide"] .sf-story-chapter{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:clamp(32px,7vw,120px);row-gap:12px;align-content:start;align-items:start;min-height:0;padding:32px 0;scroll-margin-top:calc(48svh + 70px)}
    :scope[data-story-art-layout="wide"] .sf-story-chapter-number{grid-column:1/-1;margin-bottom:0}
    :scope[data-story-art-layout="wide"] .sf-story-chapter h2{grid-column:1;margin:0}
    :scope[data-story-art-layout="wide"] .sf-story-chapter .sf-story-narrative{grid-column:2;margin:0;max-width:52ch}
    :scope[data-story-art-layout="wide"] .sf-story-chapter:first-child h2{font:400 clamp(34px,3.7vw,62px)/1.1 var(--sf-display);letter-spacing:-.035em;max-width:18ch}
    :scope[data-story-art-layout="wide"] .sf-story-details{margin-top:0}
  }
  .sf-story-media-figure{margin:0;position:relative}.sf-story-media-figure[hidden]{display:none!important}.sf-story-media-figure img,.sf-story-media-figure video{display:block;width:100%;height:min(65svh,680px);background:var(--sf-paper);border:1px solid var(--sf-rule)}.sf-story-media-figure figcaption{padding:12px 0;font-size:13px;line-height:1.5}.sf-story-media-figure button{position:absolute;right:16px;bottom:58px;min-width:44px;min-height:44px;padding:12px 18px;border:1px solid #fff;background:#171717;color:#fff;border-radius:100px;font:600 14px/1.2 var(--sf-body);cursor:pointer}.sf-story-media-figure button:focus-visible{outline:3px solid #fff;outline-offset:3px;box-shadow:0 0 0 6px #171717}
  @media(max-width:700px),(prefers-reduced-motion:reduce){:scope[data-story-scene="media"] .sf-story-art-track{display:none}[data-story-media-home]{margin-top:28px}.sf-story-media-figure img,.sf-story-media-figure video{height:auto;aspect-ratio:4/3;max-height:65svh}}
  @media(max-width:700px){:scope{padding-inline:20px}.sf-story-index{min-height:64px;gap:12px}.sf-story-index-title{max-width:52%}.sf-story-index ol{gap:3px 8px}.sf-story-layout,:scope[data-story-composition] .sf-story-layout{display:flex;flex-direction:column;gap:0}.sf-story-art-track,:scope[data-story-composition="immersive"] .sf-story-art-track{padding-top:22px}.sf-story-figure,:scope[data-story-composition="immersive"] .sf-story-figure{position:static}.sf-story-art,:scope[data-story-composition] .sf-story-art{min-height:0;max-height:none;aspect-ratio:auto;padding-block:12px}.sf-story-art>svg{max-height:48svh;width:100%}.sf-story-figure figcaption{font-size:9px}.sf-story-progress{display:none}.sf-story-chapter,:scope[data-story-composition="immersive"] .sf-story-chapter{min-height:0;padding:40px 0;scroll-margin-top:20px}.sf-story-chapter-number{margin-bottom:20px}h1,:scope[data-story-composition] h1{font-size:clamp(36px,10.5vw,60px);max-width:14ch}h2,:scope[data-story-composition="immersive"] .sf-story-chapter:not(:first-child) h2{font-size:32px}.sf-story-chapter:first-child h2{font-size:17px}.sf-story-premise,.sf-story-narrative{max-width:100%}.sf-story-details{margin-top:28px}}
  @media(prefers-reduced-motion:reduce){.sf-story-layout,:scope[data-story-composition] .sf-story-layout{display:flex;flex-direction:column;gap:0}.sf-story-art-track,:scope[data-story-composition="immersive"] .sf-story-art-track{padding-top:30px}.sf-story-figure,:scope[data-story-composition="immersive"] .sf-story-figure{position:static;max-width:720px;margin-inline:auto}.sf-story-art,:scope[data-story-composition] .sf-story-art{min-height:0;max-height:none;aspect-ratio:auto}.sf-story-art>svg{max-height:55svh}.sf-story-progress{display:none}.sf-story-copy{width:100%;max-width:850px;margin-inline:auto}.sf-story-chapter,:scope[data-story-composition="immersive"] .sf-story-chapter{min-height:0;padding-block:40px}.sf-story-details summary>span{transition:none}}
  :scope[data-story-media-layout="sequence"]{--sf-story-index-height:76px;--sf-gutter:clamp(24px,5.5vw,96px);padding-inline:var(--sf-gutter)}
  :scope[data-story-media-layout="sequence"] .sf-story-index{position:sticky;top:0;z-index:10;background:var(--sf-paper);box-shadow:0 -1px 0 var(--sf-paper);min-height:72px}
  :scope[data-story-media-layout="sequence"] .sf-story-index::after{content:"";position:absolute;bottom:-1px;left:0;height:2px;width:100%;background:var(--sf-ink);transform:scaleX(var(--story-progress,0));transform-origin:left}
  :scope[data-story-media-layout="sequence"] .sf-story-index a{border-radius:0}
  :scope[data-story-media-layout="sequence"] .sf-story-opening{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,.8fr);align-items:end;gap:clamp(24px,4vw,64px);padding:clamp(28px,3.5vw,48px) 0}
  :scope[data-story-media-layout="sequence"] .sf-story-opening h1{grid-column:1;font-size:clamp(48px,6vw,96px);line-height:1.02;letter-spacing:-.045em;max-width:18ch;margin:0}
  :scope[data-story-media-layout="sequence"] .sf-story-opening .sf-story-premise{grid-column:2;font-size:clamp(16px,1.45vw,20px);line-height:1.5;max-width:32ch;padding-bottom:4px}
  :scope[data-story-media-layout="sequence"] .sf-story-layout{display:block}
  :scope[data-story-media-layout="sequence"] .sf-story-art-track{display:none}
  :scope[data-story-media-layout="sequence"] .sf-story-copy{width:100%;max-width:none}
  :scope[data-story-media-layout="sequence"] .sf-story-chapter{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);align-items:center;gap:clamp(32px,6vw,104px);min-height:0;padding:clamp(32px,4vw,64px) 0;scroll-margin-top:calc(var(--sf-story-index-height) + 24px - clamp(32px,4vw,64px))}
  :scope[data-story-media-layout="sequence"] .sf-story-chapter-text{display:block;max-width:40ch}
  :scope[data-story-media-layout="sequence"] .sf-story-chapter-number{margin-bottom:24px;color:var(--sf-muted)}
  :scope[data-story-media-layout="sequence"] .sf-story-chapter h2{font:400 clamp(36px,4.2vw,72px)/1.04 var(--sf-display);letter-spacing:-.045em;max-width:16ch;margin:0 0 24px}
  :scope[data-story-media-layout="sequence"] .sf-story-narrative{font-size:clamp(16px,1.4vw,20px);line-height:1.65;max-width:46ch}
  :scope[data-story-media-layout="sequence"] [data-story-media-home]{margin:0;min-width:0}
  :scope[data-story-media-layout="sequence"] .sf-story-media-figure img,:scope[data-story-media-layout="sequence"] .sf-story-media-figure video{height:auto;aspect-ratio:4/3;max-height:none;border:0}
  :scope[data-story-media-layout="sequence"] .sf-story-media-figure video{max-height:calc(100svh - var(--sf-story-index-height) - 112px)}
  :scope[data-story-media-layout="sequence"] .sf-story-media-figure figcaption{font:400 11px/1.5 var(--sf-body);color:var(--sf-muted);padding:12px 0 0;min-height:32px}
  :scope[data-story-media-layout="sequence"] .sf-story-media-figure button{bottom:52px}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"]{display:flex;flex-direction:column;align-items:stretch;gap:32px}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] [data-story-media-home]{order:-1}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] .sf-story-media-figure img,:scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] .sf-story-media-figure video{aspect-ratio:16/9}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] .sf-story-chapter-text{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:clamp(32px,6vw,104px);max-width:none}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] .sf-story-chapter-number{grid-column:1/-1;margin-bottom:16px}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] h2{grid-column:1;margin-bottom:0}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"] .sf-story-narrative{grid-column:2}
  :scope[data-story-media-layout="sequence"] .sf-story-chapter:first-child{padding-top:0;scroll-margin-top:calc(var(--sf-story-index-height) + 24px)}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="reverse"]{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="reverse"] [data-story-media-home]{grid-column:1;grid-row:1}
  :scope[data-story-media-layout="sequence"] [data-story-chapter-layout="reverse"] .sf-story-chapter-text{grid-column:2;grid-row:1}
  :scope[data-story-media-layout="sequence"] .sf-story-details{max-width:720px;margin:clamp(32px,5vw,80px) 0 0 auto}
  @media(max-width:700px){
    :scope[data-story-media-layout="sequence"]{--sf-gutter:20px}
    :scope[data-story-media-layout="sequence"] .sf-story-index{gap:8px;padding:8px 0;min-height:64px}
    :scope[data-story-media-layout="sequence"] .sf-story-index-title{max-width:45%;font-size:10px;letter-spacing:0}
    :scope[data-story-media-layout="sequence"] .sf-story-index ol{flex-wrap:nowrap;overflow-x:auto;max-width:55%;justify-content:flex-start;gap:0}
    :scope[data-story-media-layout="sequence"] .sf-story-opening{display:block;padding:28px 0 24px}
    :scope[data-story-media-layout="sequence"] .sf-story-opening h1{font-size:clamp(40px,10vw,60px);max-width:18ch;margin-bottom:20px}
    :scope[data-story-media-layout="sequence"] .sf-story-opening .sf-story-premise{font-size:16px;max-width:36ch}
    :scope[data-story-media-layout="sequence"] .sf-story-chapter,:scope[data-story-media-layout="sequence"] [data-story-chapter-layout="wide"]{display:flex;flex-direction:column;align-items:stretch;gap:24px;padding:40px 0;scroll-margin-top:calc(var(--sf-story-index-height) - 16px)}
    :scope[data-story-media-layout="sequence"] .sf-story-chapter:first-child{padding-top:0}
    :scope[data-story-media-layout="sequence"] .sf-story-chapter [data-story-media-home]{order:-1;margin-inline:calc(-1 * var(--sf-gutter))}
    :scope[data-story-media-layout="sequence"] .sf-story-media-figure figcaption{padding-inline:var(--sf-gutter)}
    :scope[data-story-media-layout="sequence"] .sf-story-chapter .sf-story-chapter-text{display:block;max-width:none}
    :scope[data-story-media-layout="sequence"] .sf-story-chapter h2{font-size:36px;margin-bottom:20px;max-width:18ch}
    :scope[data-story-media-layout="sequence"] .sf-story-narrative{font-size:16px;max-width:none}
    :scope[data-story-media-layout="sequence"] .sf-story-details{margin-top:32px}
  }
  `,
  script:
    scene.kind === 'media'
      ? `root.dataset.storyActiveChapter = String(chapterIndex); root.style.setProperty('--story-progress', String(progress));`
      : buildSceneRenderer(scene),
})
