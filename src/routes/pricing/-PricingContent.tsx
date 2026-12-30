import { useState } from 'react'

import { PRO_PRICE_BOOK } from '../../../convex/lib/billing/pro_price_book'

import { GlassPillButton } from '@/features/home/components/GlassPill'
import {
  buildShareUrl,
  copyTextToClipboard,
  ShareBonusPanel,
} from '@/features/home/components/ShareBonusPanel'
import type { OptionalReferralStatus } from '@/features/referrals/hooks/useOptionalReferralStatus'

const LockIcon = ({ size = 15 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
)

const CheckIcon = () => (
  <svg
    className="feat-icon check"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const ChevronIcon = () => (
  <svg
    className="faq-chevron"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="6 9 12 15 18 9" />
  </svg>
)

type FaqItemProps = {
  question: string
  answer: string
  controlsId: string
}

/** Extract up to 2 initials from a masked email (e.g. "jo***@x.com" → "jo"). */
function initialsFromEmail(email: string | null): string {
  if (!email) return '?'
  const local = email.split('@')[0] ?? ''
  const cleaned = local.replace(/[^a-zA-Z0-9]/g, '')
  return cleaned.slice(0, 2).toUpperCase() || '?'
}

/** Deterministic gradient from a string — stable per referral. */
function gradientFromString(str: string): string {
  const palettes = [
    'linear-gradient(135deg, #26e7ff, #8ab4ff)',
    'linear-gradient(135deg, #a78bfa, #ec4899)',
    'linear-gradient(135deg, #34d399, #06b6d4)',
    'linear-gradient(135deg, #fbbf24, #f97316)',
    'linear-gradient(135deg, #f472b6, #e879f9)',
    'linear-gradient(135deg, #60a5fa, #818cf8)',
  ]
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0
  }
  return palettes[Math.abs(hash) % palettes.length]
}

type AffiliateDiagramProps = {
  status: OptionalReferralStatus | null
  onShareClick: (platform: string) => void
  referralCode?: string | null
}

const AffiliateDiagram = ({
  status,
  onShareClick,
  referralCode,
}: AffiliateDiagramProps) => {
  const threshold = Math.max(1, status?.threshold ?? 2)
  const discountPercent = status?.discountPercent ?? 50
  const qualifiedCount = Math.max(0, status?.qualifiedCount ?? 0)
  const referrals = status?.referrals ?? []
  const unlocked = status?.unlocked ?? false
  const discountActive = status?.discountActive ?? false

  // Qualified referrals fill slots first, then pending ones.
  const qualified = referrals.filter((r) => r.status === 'qualified')
  const pending = referrals.filter((r) => r.status === 'pending')
  const filledSlots = [...qualified, ...pending].slice(0, threshold)

  let headingText: string
  let labelText: string
  if (unlocked) {
    headingText = 'You did it!'
    labelText = discountActive
      ? `You have ${discountPercent}% discount for life`
      : `You have ${discountPercent}% discount for life — subscribe to activate`
  } else if (qualifiedCount >= threshold) {
    headingText = 'You did it!'
    labelText = `You have ${discountPercent}% discount for life`
  } else {
    const remaining = Math.max(0, threshold - qualifiedCount)
    headingText =
      remaining === threshold ? 'Bring 2 people' : 'Bring 1 more person'
    labelText = `Bring ${remaining} ${remaining === 1 ? 'more person' : 'people'} for ${discountPercent}% discount for life`
  }

  const slots = Array.from({ length: threshold }, (_, i) => {
    const referral = filledSlots[i]
    if (!referral) return { type: 'empty' as const, key: `empty-${i}` }
    if (referral.status === 'qualified') {
      return {
        type: 'qualified' as const,
        key: `q-${referral.email ?? i}`,
        initials: initialsFromEmail(referral.email),
        gradient: gradientFromString(referral.email ?? String(i)),
      }
    }
    return {
      type: 'pending' as const,
      key: `p-${referral.email ?? i}`,
      initials: initialsFromEmail(referral.email),
    }
  })

  return (
    <>
      <h2 id="affiliate-heading">{headingText}</h2>
      <div
        className="affiliate-diagram"
        aria-label={`Bring ${threshold} active people to receive a ${discountPercent} percent discount`}
      >
        <div className="affiliate-people">
          {slots.map((slot) => {
            if (slot.type === 'empty') {
              return (
                <div
                  key={slot.key}
                  className="affiliate-person empty"
                  aria-label="Empty slot"
                >
                  <span className="person-icon" aria-hidden="true">
                    <i />
                    <b />
                  </span>
                </div>
              )
            }
            if (slot.type === 'pending') {
              return (
                <div
                  key={slot.key}
                  className="affiliate-person pending"
                  aria-label="Pending referral"
                >
                  <span
                    className="person-avatar pending-avatar"
                    aria-hidden="true"
                  >
                    {slot.initials}
                  </span>
                </div>
              )
            }
            return (
              <div
                key={slot.key}
                className="affiliate-person filled"
                aria-label="Qualified referral"
              >
                <span
                  className="person-avatar filled-avatar"
                  style={{ background: slot.gradient }}
                  aria-hidden="true"
                >
                  {slot.initials}
                </span>
                <span className="person-check" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
              </div>
            )
          })}
        </div>
        <div className="affiliate-joint" aria-hidden="true" />
        <div className={`affiliate-reward${unlocked ? ' unlocked' : ''}`}>
          <strong>-{discountPercent}%</strong>
          <span>for life</span>
        </div>
      </div>
      <ShareBonusPanel
        visible
        onShareClick={onShareClick}
        referralCode={referralCode}
        label={labelText}
        className="mt-5"
      />
      <ReferralLinkRow referralCode={referralCode} />
    </>
  )
}

/**
 * The referrer's own link, visible and copyable. Without it the only way to
 * get the link was a share target (WhatsApp, X, …), and desktop users with
 * none of those installed had no way to pass it on.
 */
const ReferralLinkRow = ({
  referralCode,
}: {
  referralCode?: string | null
}) => {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const link = referralCode ? buildShareUrl(referralCode) : null

  const onCopy = async () => {
    if (!link) return
    const ok = await copyTextToClipboard(link)
    setCopied(ok ? 'copied' : 'failed')
    window.setTimeout(() => setCopied('idle'), 2000)
  }

  return (
    <div className="referral-link-row" data-testid="referral-link-row">
      <input
        className="referral-link-input"
        type="text"
        readOnly
        aria-label="Your referral link"
        data-testid="referral-link"
        value={link ?? 'Getting your link…'}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button
        type="button"
        className="referral-link-copy"
        data-testid="referral-link-copy"
        disabled={!link}
        onClick={() => void onCopy()}
      >
        {copied === 'copied'
          ? 'Copied!'
          : copied === 'failed'
            ? 'Select & copy'
            : 'Copy link'}
      </button>
    </div>
  )
}

const FaqItem = ({ question, answer, controlsId }: FaqItemProps) => {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className={`faq-item${isOpen ? ' faq-item--open' : ''}`} data-faq-item>
      <button
        type="button"
        className="faq-question"
        aria-expanded={isOpen}
        aria-controls={controlsId}
        data-faq-trigger
        onClick={() => setIsOpen((v) => !v)}
      >
        {question}
        <ChevronIcon />
      </button>
      <p
        className="faq-answer"
        id={controlsId}
        hidden={!isOpen}
        aria-hidden={!isOpen}
      >
        {answer}
      </p>
    </div>
  )
}

export type PricingProCtaLabel = 'Start Pro' | 'Upgrade to Pro' | 'Current plan'

export type PricingContentProps = {
  onCheckoutClick: () => void
  isCheckoutStarting: boolean
  onStartFreeClick: () => void
  onShareClick: (platform: string) => void
  referralCode?: string | null
  referralStatus: OptionalReferralStatus | null
  showFreePlan: boolean
  isFreePlanCurrent: boolean
  proCtaLabel: PricingProCtaLabel
  isProCurrentPlan: boolean
  isPlanStatePending?: boolean
}

export const PricingContent = ({
  onCheckoutClick,
  isCheckoutStarting,
  onStartFreeClick,
  onShareClick,
  referralCode,
  referralStatus,
  showFreePlan,
  isFreePlanCurrent,
  proCtaLabel,
  isProCurrentPlan,
  isPlanStatePending = false,
}: PricingContentProps) => {
  return (
    <div className="page">
      <section className="marketing-hero" aria-labelledby="pricing-heading">
        <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-[#c4c9d4]">
          Pricing
        </p>
        <h1
          id="pricing-heading"
          className="mb-3.5 font-['Fraunces',Georgia,serif] text-[clamp(1.75rem,4vw,2.25rem)] tracking-[-0.03em] text-white"
        >
          Start free.
          <br />
          Upgrade when you ship.
        </h1>
        <p className="text-sm text-[#c4c9d4]">
          Generate, iterate, export, and keep shipping with the full Ship Fast
          workflow.
        </p>
      </section>

      <section className="section-gap" aria-labelledby="plans-heading">
        <h2 id="plans-heading" className="sr-only">
          Plans
        </h2>
        <div
          className={`pricing-grid${showFreePlan ? '' : ' single-plan'}${isPlanStatePending ? ' plan-state-pending' : ''}`}
        >
          {isPlanStatePending ? (
            <>
              {['free', 'pro'].map((plan) => (
                <div
                  key={plan}
                  className="pricing-card pricing-card-skeleton"
                  aria-busy="true"
                  aria-label="Loading plan details"
                >
                  <span className="pricing-skeleton-label" />
                  <span className="pricing-skeleton-price" />
                  <span className="pricing-skeleton-copy" />
                  <span className="pricing-skeleton-copy pricing-skeleton-copy--short" />
                  <span className="pricing-skeleton-divider" />
                  <span className="pricing-skeleton-feature" />
                  <span className="pricing-skeleton-feature" />
                  <span className="pricing-skeleton-feature pricing-skeleton-feature--short" />
                  <span className="pricing-skeleton-button" />
                </div>
              ))}
            </>
          ) : showFreePlan ? (
            <div className="pricing-card featured">
              <div className="plan-badge-slot">
                <div className="popular-badge" aria-label="Most popular plan">
                  Most Popular
                </div>
              </div>
              <p className="plan-label">Free</p>
              <div className="plan-price-row">
                <span className="plan-price">₹0</span>
                <span className="plan-period">/forever</span>
              </div>
              <p className="plan-desc">
                Try the generator without logging in. The first ones are on us —
                no credit card required.
              </p>
              <div className="plan-divider" />
              <ul className="plan-features">
                <li>
                  <CheckIcon /> 2 generations/day without login
                </li>
                <li>
                  <CheckIcon /> 5 generations/day when logged in
                </li>
                <li>
                  <CheckIcon /> 10 free generations/month
                </li>
              </ul>
              <div className="plan-card-footer">
                {isFreePlanCurrent ? (
                  <span
                    className="plan-btn is-current"
                    data-testid="plan-cta-free"
                    aria-current="true"
                  >
                    Current plan
                  </span>
                ) : (
                  <GlassPillButton
                    className="plan-btn"
                    data-testid="plan-cta-free"
                    onClick={onStartFreeClick}
                  >
                    Start Free
                  </GlassPillButton>
                )}
                <p className="seats-note">No credit card required.</p>
              </div>
            </div>
          ) : null}
          <div className="pricing-card">
            <div className="plan-badge-slot" aria-hidden="true" />
            <p className="plan-label">Pro</p>
            <div className="plan-price-row">
              <span className="plan-price">₹{PRO_PRICE_BOOK.monthlyPrice}</span>
              <span className="plan-period">/month</span>
            </div>
            <span className="plan-save">
              Refer {PRO_PRICE_BOOK.referral.threshold} subscribers ·{' '}
              {PRO_PRICE_BOOK.referral.discountPercent}% off for life
            </span>
            <p className="plan-desc">
              Export, e-commerce, CMS editing, iteration, and more to come —
              plus a custom domain.
            </p>
            <div className="plan-divider" />
            <ul className="plan-features">
              <li>
                <CheckIcon /> 30 generations/month
              </li>
              <li>
                <CheckIcon /> Unlimited sites
              </li>
              <li>
                <CheckIcon /> Export to GitHub
              </li>
              <li>
                <CheckIcon /> Deploy to Vercel, Netlify
              </li>
              <li>
                <CheckIcon /> E-commerce transformation
              </li>
              <li>
                <CheckIcon /> CMS for editing
              </li>
              <li>
                <CheckIcon /> AI iteration
              </li>
              <li>
                <CheckIcon /> SEO compliant
              </li>
              <li>
                <CheckIcon /> Custom domain name
              </li>
              <li>
                <CheckIcon /> More features coming soon
              </li>
            </ul>
            <div className="plan-card-footer">
              <GlassPillButton
                className="plan-btn primary"
                data-testid="plan-cta-pro"
                onClick={onCheckoutClick}
                disabled={isCheckoutStarting || isProCurrentPlan}
                aria-busy={isCheckoutStarting}
              >
                <LockIcon size={15} />
                {proCtaLabel}
              </GlassPillButton>
              <p className="seats-note">Cancel anytime.</p>
            </div>
          </div>
        </div>
      </section>

      <section
        className="affiliate-section section-gap"
        aria-labelledby="affiliate-heading"
      >
        <div className="affiliate-card">
          <span className="kicker">Affiliation</span>
          <AffiliateDiagram
            status={referralStatus}
            onShareClick={onShareClick}
            referralCode={referralCode}
          />
        </div>
      </section>

      <section
        className="faq-section section-gap"
        aria-labelledby="faq-heading"
      >
        <div className="section-title">
          <span className="kicker">FAQ</span>
          <h2 id="faq-heading">Questions answered.</h2>
        </div>
        <div className="faq-list">
          <FaqItem
            question="What is included in Free?"
            answer="Free lets you build one complete site and refine it once — two proof builds, no card required. After that, your site stays live and shareable; upgrade to Pro to keep iterating."
            controlsId="pricing-faq-free"
          />
          <FaqItem
            question="What is included in Pro?"
            answer="Pro includes 30 generations per month, unlimited sites, export to GitHub, deploy to Vercel and Netlify, e-commerce transformation, CMS for editing, AI iteration, SEO compliant, more features coming soon, and a custom domain name."
            controlsId="pricing-faq-pro"
          />
          <FaqItem
            question="How does the bring-2-people discount work?"
            answer={`Share your link. When ${PRO_PRICE_BOOK.referral.threshold} people you referred subscribe to Pro, you get ${PRO_PRICE_BOOK.referral.discountPercent}% off your own Pro subscription for life. It unlocks as soon as the second one pays.`}
            controlsId="pricing-faq-referrals"
          />
          <FaqItem
            question="What payment methods are accepted?"
            answer="Pay via UPI (including UPI Autopay for subscriptions), cards, and net banking through Razorpay."
            controlsId="pricing-faq-payments"
          />
          <FaqItem
            question="Can I cancel my subscription anytime?"
            answer="Yes, cancel anytime. No cancellation fees. Cancelling ends active pricing benefits, including any referral discount. If you resubscribe later, you'll pay the then-current price."
            controlsId="pricing-faq-cancel"
          />
          <FaqItem
            question="What frameworks does the generator support?"
            answer="Ship Fast generates clean HTML/CSS/JS by default. Pro users gain access to export, e-commerce integration, CMS editing, and more features as they are added."
            controlsId="pricing-faq-frameworks"
          />
        </div>
      </section>

      <section className="cta-section" aria-labelledby="cta-heading">
        <span className="kicker">Ready to ship?</span>
        <h2 id="cta-heading">
          Build your SaaS in seconds.
          <br />
          Ship with Pro.
        </h2>
        <p>
          Export, e-commerce, CMS editing, iteration, and more to come — plus a
          custom domain.
        </p>
        <GlassPillButton
          className="cta-btn"
          onClick={onCheckoutClick}
          disabled={isCheckoutStarting || isProCurrentPlan}
          aria-busy={isCheckoutStarting}
        >
          <LockIcon size={16} />
          {proCtaLabel}
        </GlassPillButton>
        <p className="cta-note">
          ₹{PRO_PRICE_BOOK.monthlyPrice}/month · cancel anytime ·{' '}
          {PRO_PRICE_BOOK.referral.discountPercent}% off for life with{' '}
          {PRO_PRICE_BOOK.referral.threshold} referrals
        </p>
      </section>
    </div>
  )
}
