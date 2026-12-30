import { createFileRoute } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { MarketingShell } from '@/routes/pricing/-MarketingShell'

const ReferralsPage = () => {
  return (
    <MarketingShell footer footerAtViewportBottom>
      <main className="legal-page relative z-[1] mx-auto w-[min(760px,calc(100%-48px))] px-0 pt-[88px] pb-24 font-sans text-base leading-[1.65] text-[#f0f0f5] [&_a]:text-[#26e7ff] [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-[#69f8ff] [&_h2]:mb-3.5 [&_h2]:font-sans [&_h2]:text-[1.15rem] [&_h2]:tracking-[-0.02em] [&_h2]:text-[#f0f0f5] [&_p]:mb-3 [&_section]:mb-6 [&_section]:rounded-[16px] [&_section]:border [&_section]:border-white/6 [&_section]:px-6 [&_section]:py-[22px] [&_section]:shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_24px_80px_rgba(0,0,0,0.2)] [&_header_h1]:mb-3.5 [&_header_h1]:font-['Fraunces',Georgia,serif] [&_header_h1]:text-[clamp(1.75rem,4vw,2.25rem)] [&_header_h1]:tracking-[-0.03em] [&_header_h1]:text-white">
        <header className="mb-10 border-b border-white/10 pb-7">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-[#c4c9d4]">
            Referrals
          </p>
          <h1>Partner with Ship Fast</h1>
          <p className="text-sm text-[#c4c9d4]">
            We are preparing the referral programme.
          </p>
        </header>

        <section>
          <h2>Interested in working together?</h2>
          <p>
            For partnership or referral enquiries, contact{' '}
            <a href="mailto:hello@ship-fast.ai">hello@ship-fast.ai</a>.
          </p>
        </section>
      </main>
    </MarketingShell>
  )
}

export const Route = createFileRoute('/referrals')({
  head: () => marketingHead('/referrals', 'Referrals — Ship Fast'),
  component: ReferralsPage,
})
