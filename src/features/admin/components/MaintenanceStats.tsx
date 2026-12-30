import {
  DatabaseIcon,
  ImageIcon,
  LayersIcon,
  LanguagesIcon,
  type LucideIcon,
} from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'

import type { MaintenanceOverview } from '../hooks/useAdminMaintenance'

type StatKey = Exclude<keyof MaintenanceOverview, 'probeLimit' | 'truncated'>

// Labels are kept to a single word where possible: a two-line label pushes its
// card's number down and breaks the horizontal alignment across the row.
const STATS: { key: StatKey; label: string; icon: LucideIcon }[] = [
  { key: 'activeSessions', label: 'Sessions', icon: DatabaseIcon },
  { key: 'sectionContentCache', label: 'Sections', icon: LayersIcon },
  { key: 'translationCache', label: 'Translations', icon: LanguagesIcon },
  { key: 'galleryPreviewImages', label: 'Previews', icon: ImageIcon },
]

/**
 * The "what is here right now" row. Counts are probe-capped, so a value that
 * has hit the cap renders as `1000+` — it is a floor, never a census.
 */
export const MaintenanceStats = ({
  overview,
}: {
  overview: MaintenanceOverview
}) => (
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    {STATS.map((stat) => {
      const value = overview[stat.key]
      const capped = value === overview.probeLimit
      return (
        <Card key={stat.key} className="gap-0 py-4">
          <CardContent className="px-4">
            <div className="text-muted-foreground flex items-center gap-1.5">
              <stat.icon className="size-3.5 shrink-0" />
              <span className="truncate text-[11px] font-medium tracking-wider uppercase">
                {stat.label}
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums">
              {value.toLocaleString()}
              {capped && (
                <span className="text-muted-foreground font-normal">+</span>
              )}
            </p>
          </CardContent>
        </Card>
      )
    })}
  </div>
)
