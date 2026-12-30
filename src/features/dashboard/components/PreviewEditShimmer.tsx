export const PreviewEditShimmer = () => (
  <div
    className="preview-edit-shimmer pointer-events-none absolute inset-0 z-30 overflow-hidden"
    data-testid="preview-edit-shimmer"
    role="status"
    aria-live="polite"
  >
    <div className="preview-edit-shimmer__sweep absolute inset-0" />
    <span className="sr-only">Updating preview</span>
  </div>
)
