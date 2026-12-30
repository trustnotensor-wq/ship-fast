const Stroke = ({ className = '' }: { className?: string }) => (
  <span
    className={`block h-2.5 rounded-full bg-[linear-gradient(90deg,rgba(255,255,255,0.1),rgba(45,225,255,0.22),rgba(255,255,255,0.08))] ${className}`}
  />
)

/** Static gallery-scale rendering of a936ab3f IntroPreviewFrame. */
export const GalleryArchitectureFallback = () => (
  <div className="absolute inset-0 overflow-hidden bg-[#0b0d14]">
    <div
      className="absolute left-1/2 top-1/2 h-[520px] w-[980px] origin-center overflow-hidden rounded-[26px] border border-[rgba(115,150,255,0.22)] bg-[radial-gradient(circle_at_48%_0%,rgba(38,222,255,0.16),transparent_42%),linear-gradient(180deg,rgba(22,27,50,0.68),rgba(11,15,31,0.84))] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_0_90px_rgba(110,68,255,0.08),0_0_80px_rgba(37,207,255,0.11)] backdrop-blur-[20px]"
      data-gallery-architecture-shell
      style={{ transform: 'translate(-50%, -50%) scale(0.34)' }}
    >
      <div
        className="flex h-[62px] items-center gap-[18px] border-b border-[rgba(131,150,210,0.12)] px-[26%]"
        data-gallery-architecture-topbar
      >
        <Stroke className="flex-1" />
      </div>
      <div className="grid h-[458px] grid-cols-[190px_1fr]">
        <aside
          className="border-r border-[rgba(131,150,210,0.12)] px-[30px] py-[28px]"
          data-gallery-architecture-sidebar
        >
          <div className="mb-[28px] size-[38px] rounded-full bg-[radial-gradient(circle_at_35%_30%,rgba(255,255,255,0.28),rgba(93,106,145,0.44))]" />
          <Stroke className="my-[14px] w-[86%]" />
          <Stroke className="my-[14px] w-[86%]" />
          <Stroke className="my-[14px] w-[64%]" />
        </aside>
        <div className="p-[30px_34px]">
          <div className="grid min-h-[132px] grid-cols-[180px_1fr] gap-[28px] rounded-xl bg-[linear-gradient(90deg,rgba(255,255,255,0.14),rgba(255,255,255,0.05))] p-6">
            <div className="row-span-3 rounded-[10px] bg-[linear-gradient(135deg,rgba(46,230,255,0.18),rgba(232,71,255,0.13))]" />
            <Stroke className="w-[46%]" />
            <Stroke className="w-[72%]" />
            <Stroke className="w-[58%]" />
          </div>
          <div
            className="mt-6 grid grid-cols-4 gap-[18px]"
            data-gallery-architecture-tiles
          >
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="min-h-[132px] rounded-xl bg-[linear-gradient(180deg,rgba(255,255,255,0.12),rgba(255,255,255,0.045))] p-4"
              >
                <div className="mb-[18px] size-12 rounded-lg bg-[linear-gradient(135deg,rgba(255,255,255,0.14),rgba(73,91,140,0.34))]" />
                <Stroke className="w-[80%]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
)
