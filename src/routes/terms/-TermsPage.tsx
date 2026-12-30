import { Link } from '@tanstack/react-router'

import { MarketingShell } from '../pricing/-MarketingShell'

const SITE_NAME = 'Ship Fast'
const SITE_URL = 'https://ship-fast.ai'
const LEGAL_COMPANY_NAME = 'SHIPFAST PRIVATE LIMITED'
const LEGAL_CONTROLLER_NAME = 'Surya Remanan'
const PRIVACY_CONTACT_EMAIL = 'hello@ship-fast.ai'
const TERMS_EFFECTIVE_DATE = '2026-08-15'
const LEGAL_INCORPORATION_JURISDICTION = 'India'
const LEGAL_COMPANY_REGISTRATION_NUMBER = 'CIN U62012KL2026PTC104011'
const LEGAL_CONTROLLER_ADDRESS = `343/K, Bharti Bhavan
Thekkekara
Pallarimangalam
Mavelikkara
Alappuzha-690107
Kerala, India`
/**
 * A concrete refund policy is a payment-provider requirement (Stripe and
 * Razorpay both require published refund terms) and the fallback sentence
 * below is not one — it defers to "the checkout terms", which do not exist.
 */
const LEGAL_REFUND_POLICY = [
  'Subscriptions renew automatically and can be cancelled at any time from the',
  'billing panel; cancellation stops the next renewal and access continues to',
  'the end of the paid period. Refunds are available within 14 days of a',
  'subscription charge if fewer than three generations have been used in that',
  'billing period. Export credit packs are refundable within 14 days for any',
  'credits that remain unspent. Refunds are issued to the original payment',
  'method, normally within 5-10 business days. To request one, email',
  'hello@ship-fast.ai with the payment reference. Statutory rights,',
  'including any local cooling-off period, are not limited by this policy.',
].join(' ')

const mailtoHref = `mailto:${encodeURIComponent(PRIVACY_CONTACT_EMAIL)}`
const legalAddressLines =
  LEGAL_CONTROLLER_ADDRESS.split(/\r?\n/).filter(Boolean)

export const TermsPage = () => {
  return (
    <MarketingShell footer>
      <main className="legal-page relative z-[1] mx-auto w-[min(760px,calc(100%-48px))] px-0 pt-[88px] pb-24 font-sans text-base leading-[1.65] text-[#f0f0f5] [&_a]:text-[#26e7ff] [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-[#69f8ff] [&_h2]:mb-3.5 [&_h2]:font-sans [&_h2]:text-[1.15rem] [&_h2]:tracking-[-0.02em] [&_h2]:text-[#f0f0f5] [&_h3]:mt-5 [&_h3]:mb-2.5 [&_h3]:font-sans [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-[#c4c9d4] [&_header_h1]:mb-3.5 [&_header_h1]:font-['Fraunces',Georgia,serif] [&_header_h1]:text-[clamp(1.75rem,4vw,2.25rem)] [&_header_h1]:tracking-[-0.03em] [&_header_h1]:text-white [&_li]:mb-2 [&_p]:mb-3 [&_section]:mb-6 [&_section]:rounded-[16px] [&_section]:border [&_section]:border-white/6 [&_section]:px-6 [&_section]:py-[22px] [&_section]:shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_24px_80px_rgba(0,0,0,0.2)] [&_ul]:my-2.5 [&_ul]:ml-5">
        <header className="mb-10 border-b border-white/10 pb-7">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-[#c4c9d4]">
            Legal
          </p>
          <h1>Terms of service</h1>
          <p className="text-sm text-[#c4c9d4]">
            <strong>{SITE_NAME}</strong> ({SITE_URL}) · Effective date:{' '}
            <time dateTime={TERMS_EFFECTIVE_DATE}>{TERMS_EFFECTIVE_DATE}</time>
          </p>
        </header>

        <section aria-labelledby="h-operator">
          <h2 id="h-operator">1. Operator</h2>
          <p>
            These terms are between you and{' '}
            <strong>{LEGAL_COMPANY_NAME}</strong>, represented by{' '}
            <strong>{LEGAL_CONTROLLER_NAME}</strong>, operating {SITE_NAME}.
          </p>
          {LEGAL_INCORPORATION_JURISDICTION ? (
            <p>
              Incorporation jurisdiction:{' '}
              <span>{LEGAL_INCORPORATION_JURISDICTION}</span>
            </p>
          ) : null}
          {LEGAL_COMPANY_REGISTRATION_NUMBER ? (
            <p>
              Company registration number:{' '}
              <span>{LEGAL_COMPANY_REGISTRATION_NUMBER}</span>
            </p>
          ) : null}
          {legalAddressLines.length > 0 ? (
            <p className="legal-callout my-3 rounded-[10px] border border-white/10 px-4 py-3.5 text-[#f0f0f5]">
              {legalAddressLines.map((line, idx) => (
                <span key={idx}>
                  {line}
                  {idx < legalAddressLines.length - 1 && <br />}
                </span>
              ))}
            </p>
          ) : null}
          <p>
            Contact: <a href={mailtoHref}>{PRIVACY_CONTACT_EMAIL}</a>
          </p>
        </section>

        <section aria-labelledby="h-service">
          <h2 id="h-service">2. Service</h2>
          <p>
            {SITE_NAME} is an AI-assisted website generation product. You
            provide prompts, optional layout references, account details, and
            payment details where applicable. We generate previews, downloadable
            exports, and optional GitHub pushes based on those instructions.
          </p>
        </section>

        <section aria-labelledby="h-account">
          <h2 id="h-account">3. Accounts, quotas, and paid features</h2>
          <p>
            Anonymous use, signed-in use, and subscribed use may have different
            quotas. Private generations, paid exports without a badge, and paid
            checkout flows require the entitlements shown in the product.
          </p>
        </section>

        <section aria-labelledby="h-use">
          <h2 id="h-use">4. Acceptable use</h2>
          <p>
            You must not use {SITE_NAME} to generate illegal, harmful, abusive,
            discriminatory, sexually explicit, phishing, malware, counterfeit,
            or rights-infringing content. We may block prompts, refuse
            generation, limit access, or suspend accounts to protect the service
            and other users.
          </p>
        </section>

        <section aria-labelledby="h-rights">
          <h2 id="h-rights">5. Content and rights</h2>
          <p>
            You are responsible for prompts, layout references, brand names,
            assets, and instructions you submit. You must have the rights needed
            to use any referenced material. Generated output may require your
            own review before production use, especially for legal, medical,
            financial, regulated, or brand-sensitive content.
          </p>
        </section>

        <section aria-labelledby="h-billing">
          <h2 id="h-billing">6. Billing, coupons, and refunds</h2>
          <p>
            Payments may be processed by Stripe or Razorpay depending on
            checkout route, region, and payment method. Partner coupons apply
            only when accepted by the relevant payment provider.
          </p>
          <p>
            {LEGAL_REFUND_POLICY ||
              'Paid subscriptions and one-off purchases are provided according to the checkout terms shown at purchase time. Statutory rights are not limited.'}
          </p>
        </section>

        <section aria-labelledby="h-availability">
          <h2 id="h-availability">7. Availability and changes</h2>
          <p>
            The service is provided with reasonable care, but generation
            quality, latency, model availability, export compatibility, and
            third-party integrations can vary. We may change, pause, or
            discontinue features where needed for reliability, security, legal
            compliance, or product development.
          </p>
        </section>

        <section aria-labelledby="h-privacy">
          <h2 id="h-privacy">8. Privacy</h2>
          <p>
            Personal data is handled under the{' '}
            <Link to="/privacy">Privacy policy</Link>. That policy explains
            processing of prompts, generated projects, authentication data,
            billing metadata, analytics, and operational logs.
          </p>
        </section>

        <section aria-labelledby="h-law">
          <h2 id="h-law">9. Governing law and disputes</h2>
          <p>
            These terms are governed by and construed in accordance with the
            laws of India. The courts at Alappuzha, Kerala shall have exclusive
            jurisdiction over any dispute arising out of or relating to these
            terms or the service, subject to the rights of consumers under the
            Consumer Protection Act, 2019 to approach the consumer commission
            having jurisdiction where the complainant resides or personally
            works for gain. Nothing in these terms removes any mandatory
            consumer protection that applies under Indian law.
          </p>
        </section>
      </main>
    </MarketingShell>
  )
}
