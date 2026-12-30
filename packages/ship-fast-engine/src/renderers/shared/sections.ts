import { renderAeoSectionHtml } from '@ship-fast/aeo'
import { shouldUseSwiper } from '../../lib/swiper-policy'
import { SHIP_FAST_SITE_URL, shipFastFooterLogoMarkup } from '../../marketing'

import { escapeHtml } from './utils'

function renderActionLink(action: any = {}, className = 'button'): string {
  const href = escapeHtml(action.href || '#')
  const label = escapeHtml(action.label || 'Learn More')
  const tone =
    action.style === 'primary'
      ? `${className} ${className}--primary`
      : className
  return `<a class="${tone}" href="${href}">${label}</a>`
}

function renderItemList(
  items: any[] = [],
  itemRenderer: (item: any, idx: number) => string,
): string {
  return items.map((item, idx) => itemRenderer(item, idx)).join('')
}

function retailProductCategoryHtml(item: any): string {
  const cat = item.category || item.collection || item.catalogLabel
  if (!cat) return ''
  return `<span class="product-card__category">${escapeHtml(String(cat))}</span>`
}

function retailProductRatingHtml(item: any): string {
  const raw = item.rating
  if (raw == null || raw === '') return ''
  const n = Number(raw)
  if (Number.isNaN(n)) return ''
  const clamped = Math.max(0, Math.min(5, n))
  const full = Math.round(clamped)
  const stars = `${'\u2605'.repeat(full)}${'\u2606'.repeat(5 - full)}`
  return `<div class="product-card__rating"><span class="product-stars" aria-hidden="true">${stars}</span><span class="product-card__rating-num">${clamped.toFixed(1)}</span></div>`
}

function retailProductPriceRowHtml(item: any): string {
  const price =
    item.price != null && item.price !== ''
      ? `<span class="product-price">${escapeHtml(String(item.price))}</span>`
      : ''
  const was = item.compareAt ?? item.compare_at
  const wasStr =
    was != null && was !== ''
      ? `<span class="product-price product-price--compare">${escapeHtml(String(was))}</span>`
      : ''
  if (!price && !wasStr) return ''
  return `<div class="product-card__price-row">${price}${wasStr}</div>`
}

function retailProductCardInnerHtml(item: any): string {
  const excerpt = item.body ? String(item.body).slice(0, 180) : ''
  const excerptHtml = excerpt
    ? `<p class="product-card__excerpt">${escapeHtml(excerpt)}${String(item.body).length > 180 ? '\u2026' : ''}</p>`
    : ''
  const cta = item.ctaLabel ? escapeHtml(String(item.ctaLabel)) : 'Add to cart'
  return `<div class="product-card__content">
      ${retailProductCategoryHtml(item)}
      <h3>${escapeHtml(item.title || '')}</h3>
      ${retailProductRatingHtml(item)}
      ${retailProductPriceRowHtml(item)}
      ${excerptHtml}
      <button type="button" class="product-card__atc button button--primary">${cta}</button>
    </div>`
}

function productFigureHtml(item: any, { emptyAlt = false } = {}): string {
  const alt = emptyAlt ? '' : escapeHtml(item.title || '')
  return `<div class="product-image">${item.image ? `<img src="${escapeHtml(item.image)}" alt="${alt}" loading="lazy" decoding="async" />` : '<div class="product-placeholder"></div>'}</div>`
}

function renderGenericCard(item: any = {}): string {
  const src = item.imageUrl || item.image
  const img = src
    ? `<figure class="card-media"><img src="${escapeHtml(src)}" alt="${escapeHtml(item.alt || item.title || item.label || '')}" loading="lazy" decoding="async" /></figure>`
    : ''
  return `<article class="card" data-reveal>${img}<h3>${escapeHtml(item.title || item.label || 'Item')}</h3><p>${escapeHtml(item.body || item.quote || '')}</p></article>`
}

function renderShipFastFooterBrandingHtml(): string {
  return `
    <div class="footer-branding" aria-label="Built with Ship Fast">
      <a class="footer-branding__link" href="${SHIP_FAST_SITE_URL}" target="_blank" rel="noreferrer">
        ${shipFastFooterLogoMarkup('ex')}
        <span class="footer-branding__text">
          <span class="footer-branding__label">Built with</span>
          <span class="footer-branding__name">Ship Fast</span>
        </span>
      </a>
    </div>
  `
}

function renderBrandLogoMarkup(
  brandLogo: any,
  opts: { size?: number } = {},
): string {
  if (!brandLogo || typeof brandLogo !== 'object') return ''
  const size = Number(opts.size || 44) || 44
  const alt = escapeHtml(String(brandLogo.alt || 'Company logo'))
  if (brandLogo.kind === 'remote' && brandLogo.src) {
    const src = escapeHtml(String(brandLogo.src))
    return `<span class="brand-logo" data-slot="logo-image" aria-hidden="false"><img src="${src}" alt="${alt}" decoding="async" loading="eager" style="height:${size}px" /></span>`
  }
  if (brandLogo.kind === 'svg' && brandLogo.svg) {
    return `<span class="brand-logo" data-slot="logo-image" aria-hidden="false" style="height:${size}px">${brandLogo.svg}</span>`
  }
  return ''
}

export function renderSectionHtml(section: any, siteSpec: any = {}): string {
  const aeoHtml = renderAeoSectionHtml(section)
  if (aeoHtml) return aeoHtml

  const headline = section.headline
    ? `<h2>${escapeHtml(section.headline)}</h2>`
    : ''
  const subheadline = section.subheadline
    ? `<p class="eyebrow">${escapeHtml(section.subheadline)}</p>`
    : ''
  const body = section.body
    ? `<p class="section-body">${escapeHtml(section.body)}</p>`
    : ''

  switch (section.type) {
    case 'navbar': {
      const isStore =
        String(siteSpec?.siteType || '').toLowerCase() === 'ecommerce'
      const brandLogo = section?.styling?.brandLogo
      const brandLogoMarkup = renderBrandLogoMarkup(brandLogo)
      const promoBar = isStore
        ? `<div class="store-promo-bar"><div class="container store-promo-bar__inner"><span class="store-promo-bar__msg">Free shipping on orders over $75 \u00b7 Easy returns</span></div></div>`
        : ''
      const storeTools = isStore
        ? `<div class="store-nav-tools">
            <label class="store-search"><span class="visually-hidden">Search products</span><input type="search" class="store-search__input" placeholder="Search products\u2026" autocomplete="off" /></label>
            <a class="store-account" href="/account">Account</a>
            <a class="store-account" href="/wishlist">Wishlist</a>
            <a class="store-cart" href="/cart">Cart <span class="store-cart__count">0</span></a>
          </div>`
        : ''
      const navLinksHtml = renderItemList(section.links || [], (link) => {
        const children = Array.isArray(link?.children) ? link.children : []
        if (isStore && children.length) {
          return `<div class="nav-dropdown">
              <button type="button" class="nav-dropdown__trigger">${escapeHtml(link.label || 'Shop')}</button>
              <div class="nav-dropdown__panel" role="menu" aria-label="${escapeHtml(link.label || 'Shop')}">
                ${renderItemList(children, (child) => `<a role="menuitem" href="${escapeHtml(child.href || '#')}">${escapeHtml(child.label || 'Link')}</a>`)}
              </div>
            </div>`
        }
        return `<a href="${escapeHtml(link.href || '#')}">${escapeHtml(link.label || 'Link')}</a>`
      })
      return `
        ${promoBar}
        <header class="site-header${isStore ? ' site-header--store' : ''}" data-mobile-nav>
          <div class="container nav-shell">
            <a class="brand" href="/">${brandLogoMarkup}<span class="brand-name">${escapeHtml(section.headline || 'Ship Fast')}</span></a>
            <button class="nav-toggle" type="button" data-mobile-nav-toggle aria-label="Toggle navigation">Menu</button>
            <nav class="nav-links" data-mobile-nav-panel>
              ${navLinksHtml}
              ${storeTools}
              <div class="nav-actions">
                ${renderItemList(section.actions || [], (action) => renderActionLink(action))}
              </div>
            </nav>
          </div>
        </header>
      `
    }
    case 'hero': {
      const heroImg = section.heroImage || section.imageUrl || section.image
      const storeHero =
        String(siteSpec?.siteType || '').toLowerCase() === 'ecommerce'
      const heroFigure = heroImg
        ? `<figure class="hero-figure"><img class="hero-image" src="${escapeHtml(heroImg)}" alt="${escapeHtml(section.imageAlt || '')}" loading="eager" decoding="async" /></figure>`
        : ''
      return `
        <section class="section hero hero--${escapeHtml(section.variant || 'default')}${storeHero ? ' hero--store' : ''}" id="${escapeHtml(section.id)}">
          <div class="container hero-grid">
            <div>
              ${subheadline}
              <h1>${escapeHtml(section.headline || '')}</h1>
              ${body}
              <div class="action-row">
                ${renderItemList(section.actions || [], (action) => renderActionLink(action))}
              </div>
            </div>
            <div class="hero-panel">
              ${heroFigure}
              ${renderItemList(section.items || [], (item) => `<div class="hero-chip">${escapeHtml(item.title || item.label || item.value || '')}</div>`)}
            </div>
          </div>
        </section>
      `
    }
    case 'stats':
      return `
        <section class="section stats" id="${escapeHtml(section.id)}">
          <div class="container">
            ${subheadline}
            ${headline}
            <div class="stat-grid">
              ${renderItemList(
                section.items || [],
                (item) =>
                  `<div class="stat-card" data-reveal><span class="stat-card__label">${escapeHtml(item.label || item.body || '')}</span><strong class="stat-card__value">${escapeHtml(item.value || item.title || '')}</strong></div>`,
              )}
            </div>
          </div>
        </section>
      `
    case 'features':
    case 'gallery':
    case 'team':
    case 'blog-list':
    case 'notice-board':
    case 'document-list':
    case 'careers-table':
    case 'docs-content':
    case 'dashboard-shell':
      return `
        <section class="section" id="${escapeHtml(section.id)}">
          <div class="container">
            ${subheadline}
            ${headline}
            ${body}
            <div class="card-grid">
              ${renderItemList(section.items || [], (item) => renderGenericCard(item))}
            </div>
          </div>
        </section>
      `
    case 'pricing':
      return `
        <section class="section pricing" id="${escapeHtml(section.id)}">
          <div class="container">
            ${subheadline}
            ${headline}
            ${body}
            <div class="pricing-grid">
              ${renderItemList(
                section.items || [],
                (item) => `
                  <article class="pricing-card" data-reveal>
                    <h3>${escapeHtml(item.title || '')}</h3>
                    <div class="price">${escapeHtml(item.price || '')}</div>
                    <p>${escapeHtml(item.body || '')}</p>
                    <ul>
                      ${renderItemList(item.features || [], (feature) => `<li>${escapeHtml(feature)}</li>`)}
                    </ul>
                  </article>
                `,
              )}
            </div>
          </div>
        </section>
      `
    case 'testimonials':
      return `
        <section class="section testimonials" id="${escapeHtml(section.id)}">
          <div class="container">
            ${headline}
            <div class="card-grid">
              ${renderItemList(
                section.items || [],
                (item) =>
                  `<blockquote class="card quote-card" data-reveal>
                    <p>“${escapeHtml(item.quote || item.body || '')}”</p>
                    <footer>
                      <strong>${escapeHtml(item.author || item.title || '')}</strong>
                      ${
                        item.product || item.date || item.verified
                          ? `<span class="quote-meta">
                              ${item.product ? escapeHtml(item.product) : ''}
                              ${item.verified ? `${item.product ? ' · ' : ''}Verified purchaser` : ''}
                              ${item.date ? `${item.product || item.verified ? ' · ' : ''}${escapeHtml(item.date)}` : ''}
                            </span>`
                          : ''
                      }
                    </footer>
                  </blockquote>`,
              )}
            </div>
          </div>
        </section>
      `
    case 'logo-cloud':
      return `
        <section class="section logo-cloud" id="${escapeHtml(section.id)}">
          <div class="container">
            ${headline}
            <div class="logo-row">
              ${renderItemList(section.items || [], (item) => `<span class="logo-pill">${escapeHtml(item.title || item.label || '')}</span>`)}
            </div>
          </div>
        </section>
      `
    case 'faq':
      return `
        <section class="section faq" id="${escapeHtml(section.id)}" data-accordion data-behavior="${escapeHtml(section.interactions?.[0]?.behavior || 'single')}">
          <div class="container">
            ${headline}
            ${body}
            <div class="faq-list">
              ${renderItemList(
                section.items || [],
                (item, idx) => `
                  <article class="faq-item ${idx === 0 ? 'is-open' : ''}" data-accordion-item>
                    <button type="button" class="faq-trigger" data-accordion-trigger>
                      <span>${escapeHtml(item.title || `Question ${idx + 1}`)}</span>
                      <span>+</span>
                    </button>
                    <div class="faq-content" data-accordion-content>
                      <p>${escapeHtml(item.body || '')}</p>
                    </div>
                  </article>
                `,
              )}
            </div>
          </div>
        </section>
      `
    case 'product-grid':
    case 'featured-products': {
      const items = section.items || []
      const swiperCarousel = shouldUseSwiper(siteSpec) && items.length > 0
      const cssMarqueeCarousel =
        !shouldUseSwiper(siteSpec) &&
        siteSpec.siteType === 'ecommerce' &&
        items.length > 0
      const productCardHtml = (item: Record<string, unknown>, dup: unknown) => `
                  <article class="card product-card product-card--retail product-card--carousel"${dup ? ' aria-hidden="true"' : ''}>
                    ${productFigureHtml(item, { emptyAlt: Boolean(dup) })}
                    ${retailProductCardInnerHtml(item)}
                  </article>
                `
      if (swiperCarousel) {
        return `
        <section class="section ${escapeHtml(section.type)} section--product-marquee" id="${escapeHtml(section.id)}">
          <div class="container">
            ${subheadline}
            ${headline}
            ${body}
          </div>
          <div class="product-carousel swiper" data-sf-swiper data-swiper-managed role="region" aria-label="Products">
            <div class="swiper-wrapper">
              ${renderItemList(
                items,
                (item) => `
                <div class="swiper-slide">${productCardHtml(item, false)}
                </div>`,
              )}
            </div>
            <div class="swiper-pagination"></div>
          </div>
        </section>
      `
      }
      if (cssMarqueeCarousel) {
        return `
        <section class="section ${escapeHtml(section.type)} section--product-marquee" id="${escapeHtml(section.id)}">
          <div class="container">
            ${subheadline}
            ${headline}
            ${body}
          </div>
          <div class="product-carousel" role="region" aria-label="Products">
            <div class="product-carousel__mask">
              <div class="product-carousel__track product-carousel__track--css">
                ${renderItemList(items, (item) => productCardHtml(item, false))}
                ${renderItemList(items, (item) => productCardHtml(item, true))}
              </div>
            </div>
          </div>
        </section>
      `
      }
      return `
        <section class="section ${escapeHtml(section.type)} section--store-products" id="${escapeHtml(section.id)}">
          <div class="container">
            ${subheadline}
            ${headline}
            ${body}
            <div class="product-grid">
              ${renderItemList(
                section.items || [],
                (item) => `
                  <article class="card product-card product-card--retail" data-reveal>
                    ${productFigureHtml(item)}
                    ${retailProductCardInnerHtml(item)}
                  </article>
                `,
              )}
            </div>
          </div>
        </section>
      `
    }
    case 'cart-summary':
      return `
        <section class="section cart-summary" id="${escapeHtml(section.id)}">
          <div class="container">
            ${headline}
            ${body}
            <p class="cart-empty-state">Shopping cart requires JavaScript. Export as React or Next.js for full cart functionality.</p>
          </div>
        </section>
      `
    case 'cta':
      return `
        <section class="section cta" id="${escapeHtml(section.id)}">
          <div class="container cta-shell">
            <div>
              ${headline}
              ${body}
            </div>
            <div class="action-row">
              ${renderItemList(section.actions || [], (action) => renderActionLink(action))}
            </div>
          </div>
        </section>
      `
    case 'contact-form':
      return `
        <section class="section contact" id="${escapeHtml(section.id)}">
          <div class="container contact-shell">
            <div>
              ${headline}
              ${body}
            </div>
            <form class="contact-form" data-demo-form>
              ${renderItemList(
                section.fields || [],
                (field) => `
                  <label>
                    <span>${escapeHtml(field.label || field.name || 'Field')}</span>
                    ${
                      field.type === 'textarea'
                        ? `<textarea name="${escapeHtml(field.name || '')}" placeholder="${escapeHtml(field.placeholder || '')}" ${field.required ? 'required' : ''}></textarea>`
                        : `<input type="${escapeHtml(field.type || 'text')}" name="${escapeHtml(field.name || '')}" placeholder="${escapeHtml(field.placeholder || '')}" ${field.required ? 'required' : ''} />`
                    }
                  </label>
                `,
              )}
              <button class="button button--primary" type="submit">Submit</button>
              <p class="form-message" data-form-message aria-live="polite"></p>
            </form>
          </div>
        </section>
      `
    case 'footer': {
      const footerLogo = section?.styling?.brandLogo
      const footerLogoMarkup = renderBrandLogoMarkup(footerLogo, { size: 36 })
      return `
        <footer class="site-footer" id="${escapeHtml(section.id)}">
          <div class="container footer-shell">
            <div class="footer-meta">
              <div>
                <div class="footer-brand">
                  ${footerLogoMarkup}
                  <strong>${escapeHtml(section.headline || '')}</strong>
                </div>
                ${body}
              </div>
            </div>
            <nav class="footer-links">
              ${renderItemList(section.links || [], (link) => `<a href="${escapeHtml(link.href || '#')}">${escapeHtml(link.label || 'Link')}</a>`)}
            </nav>
            <div class="footer-ship-fast-attribution">
              ${renderShipFastFooterBrandingHtml()}
            </div>
          </div>
        </footer>
      `
    }
    default:
      return `
        <section class="section" id="${escapeHtml(section.id)}">
          <div class="container">
            ${headline}
            ${body}
          </div>
        </section>
      `
  }
}
