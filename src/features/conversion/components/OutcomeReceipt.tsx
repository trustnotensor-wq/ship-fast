type OutcomeItem = {
  label: string
  value: string
}

type OutcomeReceiptProps = {
  projectName?: string
  monthLabel?: string
  outcomes: OutcomeItem[]
}

/**
 * Monthly outcome receipt for Pro subscribers.
 * Shows evidence-based results: launches, improvements, leads, SEO, health.
 * No invented claims — every item must be backed by real data.
 */
export function OutcomeReceipt({
  projectName,
  monthLabel,
  outcomes,
}: OutcomeReceiptProps) {
  const name = projectName?.trim() || 'your site'
  const period = monthLabel?.trim() || 'this month'

  if (outcomes.length === 0) return null

  return (
    <section
      aria-labelledby="outcome-receipt-title"
      data-testid="outcome-receipt"
      className="grid gap-4 rounded-2xl border border-cyan-200/15 bg-[#081321]/80 p-5 text-white"
    >
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200">
          {period}
        </p>
        <h2
          id="outcome-receipt-title"
          className="mt-1 text-lg font-bold tracking-tight"
        >
          What Ship Fast did for {name}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-white/50">
          Evidence-based outcomes — no invented claims.
        </p>
      </div>
      <ul className="grid gap-2">
        {outcomes.map((item) => (
          <li
            key={item.label}
            data-testid="outcome-receipt-item"
            className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2"
          >
            <span className="text-xs font-semibold text-white/70">
              {item.label}
            </span>
            <span className="text-xs font-bold text-cyan-200">
              {item.value}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
