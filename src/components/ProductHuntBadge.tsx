/**
 * Product Hunt award badge — wraps the AwardBadge component (from 21st.dev
 * by @shugar) with the `productHunt.badge` feature flag.
 *
 * The badge mode is controlled by the admin flags panel:
 *   - 'off'   → badge hidden (default — never show a non-#1 badge)
 *   - 'day'   → #1 Product of the Day
 *   - 'week'  → #1 Product of the Week
 *   - 'month' → #1 Product of the Month
 *
 * Per Livio's guidance: the badge is NOT shown until Ship Fast wins.
 * Showing a non-#1 badge advertises a loss and sends traffic to a PH
 * page where visitors might upvote competitors.
 *
 * The slug is a source const (never an env var, per project rules).
 */
import { useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import { AwardBadge } from './AwardBadge'

const PRODUCT_HUNT_SLUG = 'ship-fast'

type BadgeMode = 'off' | 'day' | 'week' | 'month'

const AWARD_TYPE: Record<
  Exclude<BadgeMode, 'off'>,
  'product-of-the-day' | 'product-of-the-week' | 'product-of-the-month'
> = {
  day: 'product-of-the-day',
  week: 'product-of-the-week',
  month: 'product-of-the-month',
}

function productHuntUrl(): string {
  return `https://www.producthunt.com/products/${PRODUCT_HUNT_SLUG}?utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-ship-fast`
}

export function ProductHuntBadge({ className }: { className?: string }) {
  const mode = useQuery(api.featureFlags.getProductHuntBadgeMode, {})

  // useQuery returns undefined while loading — treat as 'off'
  if (mode !== 'day' && mode !== 'week' && mode !== 'month') return null

  const activeMode: 'day' | 'week' | 'month' = mode

  return (
    <AwardBadge
      type={AWARD_TYPE[activeMode]}
      place={1}
      link={productHuntUrl()}
      className={className}
    />
  )
}
