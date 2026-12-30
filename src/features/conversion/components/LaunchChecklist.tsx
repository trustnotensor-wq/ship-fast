import { Check, Eye, Globe, Rocket } from 'lucide-react'

type LaunchChecklistStep = {
  id: string
  icon: typeof Eye
  title: string
  description: string
  completed: boolean
}

type LaunchChecklistProps = {
  projectName?: string
  privacySet?: boolean
  domainConnected?: boolean
  published?: boolean
  onComplete?: () => void
}

export function LaunchChecklist({
  projectName,
  privacySet = false,
  domainConnected = false,
  published = false,
}: LaunchChecklistProps) {
  const name = projectName?.trim() || 'your site'
  const steps: LaunchChecklistStep[] = [
    {
      id: 'privacy-branding',
      icon: Eye,
      title: 'Choose privacy and branding',
      description: `Set ${name} to private and remove Ship Fast branding, or keep it public and branded.`,
      completed: privacySet,
    },
    {
      id: 'domain-deployment',
      icon: Globe,
      title: 'Connect domain or deployment target',
      description:
        'Link a custom domain or deploy to Vercel, Netlify, or GitHub Pages.',
      completed: domainConnected,
    },
    {
      id: 'publish-verify',
      icon: Rocket,
      title: 'Publish and verify',
      description:
        "Publish the site and verify it's live with SSL, SEO, and analytics.",
      completed: published,
    },
  ]

  const completedCount = steps.filter((step) => step.completed).length

  return (
    <section
      aria-labelledby="launch-checklist-title"
      data-testid="launch-checklist"
      className="grid gap-4 rounded-2xl border border-emerald-300/20 bg-emerald-300/[0.04] p-5"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-emerald-300/30 bg-emerald-300/15 text-emerald-200">
          <Rocket className="size-4" strokeWidth={2.2} />
        </span>
        <div>
          <h2
            id="launch-checklist-title"
            className="text-sm font-bold text-white"
          >
            Launch {name}
          </h2>
          <p className="text-[11px] text-white/50">
            {completedCount === 0
              ? 'Three steps to go live.'
              : `${completedCount} of ${steps.length} steps complete.`}
          </p>
        </div>
      </div>
      <ol className="grid gap-2">
        {steps.map((step, index) => {
          const Icon = step.icon
          return (
            <li
              key={step.id}
              data-testid={`launch-checklist-step-${step.id}`}
              className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                step.completed
                  ? 'border-emerald-300/20 bg-emerald-300/[0.03]'
                  : 'border-white/8 bg-white/[0.015]'
              }`}
            >
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${
                  step.completed
                    ? 'bg-emerald-300/20 text-emerald-200'
                    : 'bg-white/5 text-white/40'
                }`}
              >
                {step.completed ? (
                  <Check className="size-3.5" strokeWidth={2.5} />
                ) : (
                  index + 1
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Icon
                    className={`size-3.5 ${step.completed ? 'text-emerald-200' : 'text-white/40'}`}
                    strokeWidth={2.2}
                  />
                  <p
                    className={`text-xs font-bold ${step.completed ? 'text-white/70' : 'text-white/85'}`}
                  >
                    {step.title}
                  </p>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/45">
                  {step.description}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
