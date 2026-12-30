import { useNavigate } from '@tanstack/react-router'

import {
  describeGraceNotice,
  type EditingEntitlement,
} from '../lib/editing-grace'

const TONE_STYLES = {
  warning: 'border-amber-400/30 bg-amber-400/8 text-amber-100',
  urgent: 'border-orange-400/40 bg-orange-400/10 text-orange-100',
  blocked: 'border-rose-400/40 bg-rose-400/10 text-rose-100',
  processing: 'border-sky-400/30 bg-sky-400/8 text-sky-100',
} as const

type Props = {
  entitlement: EditingEntitlement | null | undefined
  onRenew?: () => void
}

/**
 * Non-blocking notice for a lapsed subscriber inside the editing grace window,
 * and a blocked notice once it closes.
 *
 * It renders nothing at all for an active subscriber — a paying customer must
 * never see a billing warning — and nothing while the entitlement is still
 * loading, so it cannot flash a warning at somebody who does not deserve one.
 */
export const EditingGraceNotice = ({ entitlement, onRenew }: Props) => {
  const navigate = useNavigate()
  const notice = describeGraceNotice(entitlement)
  if (notice === null) return null

  const renew = () => {
    if (notice.tone === 'processing') {
      // For pending payments, "Refresh" reloads the page to re-fetch the
      // entitlement — the subscription may have settled since the last query.
      if (onRenew !== undefined) {
        onRenew()
        return
      }
      window.location.reload()
      return
    }
    if (onRenew !== undefined) {
      onRenew()
      return
    }
    void navigate({ to: '/pricing' })
  }

  return (
    <div
      role="status"
      data-tone={notice.tone}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-3 text-sm ${TONE_STYLES[notice.tone]}`}
    >
      <span className="font-semibold">{notice.title}</span>
      <span className="opacity-90">{notice.body}</span>
      <button
        type="button"
        onClick={renew}
        className="ml-auto rounded-lg border border-current/40 px-3 py-1 font-medium transition-colors hover:bg-current/10"
      >
        {notice.actionLabel}
      </button>
    </div>
  )
}
