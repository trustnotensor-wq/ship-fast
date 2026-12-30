import { MarketingShell } from '../pricing/-MarketingShell'

type TeamMember = {
  name: string
  role: string
  photo: string
  linkedinUrl: string
  githubUrl: string
  githubHandle: string
  bio: string
  countryFlag: string
}

const SURYA: TeamMember = {
  name: 'Surya Remanan',
  role: 'Co-founder · AI/ML Engineer',
  photo: '/about/surya.jpg',
  linkedinUrl: 'https://www.linkedin.com/in/surya-remanan/',
  githubUrl: 'https://github.com/suryaremanan',
  githubHandle: 'suryaremanan',
  bio: 'AI/ML engineer specializing in computer vision, deep learning, and autonomous systems. Owns Medusa and the external integrations that connect Ship Fast to the broader ecosystem.',
  countryFlag: '🇮🇳',
}

const ABHI: TeamMember = {
  name: 'Abhi Shake',
  role: 'Co-founder · Reverse Engineer',
  photo: '/about/abhi.jpg',
  linkedinUrl: 'https://www.linkedin.com/in/abhi-shake-9765a21b4/',
  githubUrl: 'https://github.com/abhishakenp',
  githubHandle: 'abhishakenp',
  bio: 'Reverse engineer focused on low-level systems. Owns the generation engine, exports, deployments, translations, edits, and the majority of the AI pipelines that turn a single prompt into a real, editable, publishable website.',
  countryFlag: '🇳🇵',
}

const LIVIO: TeamMember = {
  name: 'Livio Gamassia',
  role: 'Co-founder · AI Solutions Architect',
  photo: '/about/livio.jpg',
  linkedinUrl: 'https://www.linkedin.com/in/livio-gamassia/',
  githubUrl: 'https://github.com/LivioGama',
  githubHandle: 'LivioGama',
  bio: 'AI solutions architect with 14+ years across the full stack, from low-level systems to AI agent infrastructure. Originated the single-pass, template-free generation approach that defines Ship Fast.',
  countryFlag: '🇨🇭',
}

const LinkedInIcon = () => (
  <svg
    className="size-4"
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="currentColor"
  >
    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
  </svg>
)

const GitHubIcon = () => (
  <svg
    className="size-4"
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="currentColor"
  >
    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
  </svg>
)

function slugify(name: string): string {
  return name.replace(/\s+/g, '-').toLowerCase()
}

function MemberCard({ member }: { member: TeamMember }) {
  return (
    <section
      aria-labelledby={`h-${slugify(member.name)}`}
      className="pricing-card items-center text-center"
    >
      <img
        src={member.photo}
        alt={member.name}
        width={120}
        height={120}
        loading="lazy"
        className="mb-4 size-[120px] rounded-full border-2 border-white/10 object-cover"
      />
      <h2
        id={`h-${slugify(member.name)}`}
        className="mb-1 font-sans text-[1.15rem] tracking-[-0.02em] text-[#f0f0f5]"
      >
        {member.name} {member.countryFlag}
      </h2>
      <p className="mb-3 text-sm font-semibold text-[#26e7ff]">{member.role}</p>
      <p className="mb-4 text-sm leading-[1.6] text-[#c4c9d4]">{member.bio}</p>
      <div className="flex items-center gap-2">
        <a
          href={member.linkedinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm font-medium text-[#f0f0f5] transition-colors hover:bg-white/10"
        >
          <LinkedInIcon />
          LinkedIn
        </a>
        <a
          href={member.githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm font-medium text-[#f0f0f5] transition-colors hover:bg-white/10"
        >
          <GitHubIcon />
          GitHub
        </a>
      </div>
    </section>
  )
}

export const AboutPage = () => {
  return (
    <MarketingShell footer>
      <main className="page relative z-[1] pb-24 font-sans text-base leading-[1.65] text-[#f0f0f5]">
        <header className="marketing-hero" aria-labelledby="about-heading">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-[#c4c9d4]">
            About
          </p>
          <h1
            id="about-heading"
            className="mb-3.5 font-['Fraunces',Georgia,serif] text-[clamp(1.75rem,4vw,2.25rem)] tracking-[-0.03em] text-white"
          >
            The team behind Ship Fast
          </h1>
          <p className="text-sm text-[#c4c9d4]">
            Three people building the fastest way to go from a prompt to a real,
            editable, publishable website.
          </p>
        </header>

        {/* Triangle layout: Surya centered on top, Abhi + Livio on the second row */}
        <div className="flex flex-col items-center gap-6">
          <div className="w-full max-w-[360px]">
            <MemberCard member={SURYA} />
          </div>
          <div className="grid w-full gap-6 sm:grid-cols-2">
            <MemberCard member={ABHI} />
            <MemberCard member={LIVIO} />
          </div>
        </div>
      </main>
    </MarketingShell>
  )
}
