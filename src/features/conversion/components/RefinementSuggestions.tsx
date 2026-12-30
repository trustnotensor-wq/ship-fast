import { Lightbulb, Palette, Layout, Type } from 'lucide-react'

import type { RefinementAllowance } from '../../../../convex/lib/ai_refinement_entitlement'

type RefinementSuggestion = {
  id: string
  icon: typeof Lightbulb
  label: string
  prompt: string
}

type RefinementSuggestionsProps = {
  /** `api.sessions.getRefinementAllowance`; undefined while loading. */
  allowance?: RefinementAllowance
  onSelect: (prompt: string) => void
}

/**
 * Free sites carry one AI refinement; Pro refines without limit. The per-day
 * generation counter stays in the dashboard top bar — refinements do not
 * spend it.
 */
const allowanceLabel = (allowance: RefinementAllowance): string => {
  if (allowance.unlimited) return 'Unlimited refinements'
  if (allowance.remaining <= 0) return 'Refinement used — upgrade for unlimited'
  return allowance.remaining === 1
    ? '1 free refinement for this site'
    : `${allowance.remaining} free refinements for this site`
}

/**
 * The suggestions refine the site that is open in the editor, so they name it
 * "my site". The session's raw prompt is not a project name: interpolating it
 * produced "Make Create a premium Diwali … feel like mine".
 */
const SUGGESTIONS: RefinementSuggestion[] = [
  {
    id: 'hero-rewrite',
    icon: Type,
    label: 'Rewrite the hero',
    prompt:
      'Rewrite the hero section of my site to speak directly to my target audience. Make the value proposition clearer and more compelling.',
  },
  {
    id: 'visual-direction',
    icon: Palette,
    label: 'Change the visual direction',
    prompt:
      'Give my site a fresh visual direction. Adjust the color palette, typography, and spacing for a more polished look.',
  },
  {
    id: 'add-section',
    icon: Layout,
    label: 'Transform a section',
    prompt:
      'Add or transform an important section of my site — such as a testimonials area, pricing table, or feature showcase.',
  },
  {
    id: 'audience-focus',
    icon: Lightbulb,
    label: 'Refine for my audience',
    prompt:
      'Refine my site to better serve its intended audience. Adjust the tone, content, and layout to match what they expect.',
  },
]

export function RefinementSuggestions({
  allowance,
  onSelect,
}: RefinementSuggestionsProps) {
  return (
    <section
      aria-labelledby="refinement-suggestions-title"
      data-testid="refinement-suggestions"
      className="grid gap-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="refinement-suggestions-title"
          className="text-sm font-bold uppercase tracking-[0.1em] text-white/70"
        >
          Make it feel like mine
        </h2>
        {allowance === undefined ? null : (
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.08em] text-amber-300/80"
            data-testid="refinement-allowance-label"
          >
            {allowanceLabel(allowance)}
          </span>
        )}
      </div>
      <p className="text-xs leading-relaxed text-white/50">
        Choose a high-impact refinement, or write your own feedback below.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map((suggestion) => {
          const Icon = suggestion.icon
          return (
            <button
              key={suggestion.id}
              type="button"
              onClick={() => onSelect(suggestion.prompt)}
              data-testid={`refinement-suggestion-${suggestion.id}`}
              className="group flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.025] p-3 text-left transition-colors hover:border-cyan-200/20 hover:bg-cyan-200/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
            >
              <Icon
                className="mt-0.5 size-4 shrink-0 text-cyan-200/70 transition-colors group-hover:text-cyan-200"
                strokeWidth={2.2}
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white/80">
                  {suggestion.label}
                </p>
                {/* Phones show the label only, so all four fit without
                    covering most of the site. */}
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/45 max-sm:hidden">
                  {suggestion.prompt}
                </p>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
