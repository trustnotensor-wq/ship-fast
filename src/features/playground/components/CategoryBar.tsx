import type { WebsiteCategory } from '../../../routes/api/random-prompt'
import { cn } from '@/lib/utils'

export const CATEGORY_ORDER: WebsiteCategory[] = [
  'saas',
  'blog',
  'ecommerce',
  'portfolio',
  'newsletter',
  'podcast',
]

export const CATEGORY_LABELS: Record<WebsiteCategory, string> = {
  saas: 'SaaS',
  blog: 'Blog',
  ecommerce: 'E-commerce',
  portfolio: 'Portfolio',
  newsletter: 'Newsletter',
  podcast: 'Podcast',
}

type CategoryBarProps = {
  selected: WebsiteCategory | null
  onSelect: (category: WebsiteCategory) => void
  disabled?: boolean
}

export const CategoryBar = ({
  selected,
  onSelect,
  disabled,
}: CategoryBarProps) => (
  <div className="flex items-center gap-2 overflow-x-auto pb-1">
    {CATEGORY_ORDER.map((category) => {
      const isActive = selected === category
      return (
        <button
          key={category}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(category)}
          className={cn(
            'shrink-0 rounded-full border px-4 py-1.5 text-xs font-semibold tracking-wide transition-all disabled:opacity-40',
            isActive
              ? 'border-cyan-400/60 bg-cyan-400/12 text-cyan-200'
              : 'border-white/12 bg-white/[0.04] text-white/56 hover:border-white/24 hover:text-white/80',
          )}
        >
          {CATEGORY_LABELS[category]}
        </button>
      )
    })}
  </div>
)
