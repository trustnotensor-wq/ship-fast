export type MissingSubpageStateProps = {
  pagePath: string
  onReturnHome: () => void
}

export const MissingSubpageState = ({
  pagePath,
  onReturnHome,
}: MissingSubpageStateProps) => (
  <section
    className="flex h-full min-h-[320px] w-full items-center justify-center px-6 py-10 text-center"
    aria-label="Page unavailable"
  >
    <div className="max-w-md">
      <div role="status" aria-live="polite">
        <h2 className="text-xl font-semibold text-white">
          This page isn’t available
        </h2>
        <p className="mt-3 break-words font-mono text-sm text-white/70">
          {pagePath}
        </p>
        <p className="mt-3 text-sm leading-relaxed text-white/70">
          It may still be generating, or it may not have been created.
        </p>
      </div>
      <button
        type="button"
        onClick={onReturnHome}
        className="mt-6 min-h-11 rounded-md bg-white px-5 py-3 text-sm font-semibold text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
      >
        Return to home
      </button>
    </div>
  </section>
)
