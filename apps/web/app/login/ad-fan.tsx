// The sign-in page's Studio city-screens showcase (`mocks/09-sign-in`): Story, Square, and Banner
// variants of the sample brief mounted on architectural drafting silhouettes. Decorative only.
import type { Messages } from '@/lib/i18n/en.ts'

const STORY_DIMS = '1080×1920'
const SQUARE_DIMS = '1080×1080'
const BANNER_DIMS = '970×250'

export function AdFan({ sample }: { sample: Messages['signIn']['sample'] }) {
  return (
    <div
      data-testid="sign-in-showcase"
      className="relative flex size-full flex-col justify-between overflow-hidden bg-[linear-gradient(180deg,var(--hero-top),var(--surface))] select-none"
    >
      {/* Subtle sun disc & skyline geometry */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-e-[12%] top-[14%] size-19 rounded-full bg-accent/18"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-e-[18%] bottom-24 h-[54%] w-24 rounded-t-[0.25rem] bg-accent/8"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-s-[8%] bottom-24 h-[44%] w-16 rounded-t-[0.25rem] bg-accent/7"
      />

      {/* City screens composition */}
      <div className="relative z-10 mx-auto my-auto flex w-full max-w-135 items-end justify-center gap-4 px-5 py-8 lg:gap-6 lg:px-6">
        {/* Tall Story screen tower */}
        <div className="flex w-40 shrink-0 flex-col gap-1.5 rounded-t-[0.625rem] border border-line bg-bg/90 p-2.5 pb-8 shadow-panel lg:w-49 lg:p-3 lg:pb-10">
          <div className="flex items-baseline justify-between font-mono text-[0.625rem] text-accent-text">
            <span>{STORY_DIMS}</span>
          </div>
          <div className="relative flex h-63 flex-col justify-between overflow-hidden rounded-[0.5rem] border-[1.5px] border-accent bg-[linear-gradient(155deg,#1d2e5c,#0f1833)] p-3 text-white lg:h-71 lg:p-3.5">
            <div className="flex h-29 items-center justify-center rounded-[0.375rem] bg-[radial-gradient(circle_at_60%_35%,#f2b872,#b45309_55%,#1e293b)] lg:h-33">
              <span className="h-16 w-8.5 rounded-[0.5rem] bg-white/90 shadow-md lg:h-18 lg:w-9.5" />
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[0.5625rem] tracking-[0.08em] text-white/70 uppercase">
                {sample.brand}
              </span>
              <span className="font-display text-[0.9375rem] leading-[1.1] font-semibold lg:text-[1.0625rem]">
                {sample.headline}
              </span>
              <div className="mt-1.5 flex items-center justify-between gap-1">
                <span className="font-mono text-[0.65625rem] text-white/80 lg:text-[0.6875rem]">{sample.price}</span>
                <span className="shrink-0 rounded-full bg-[#f3e6cf] px-2 py-0.5 text-[0.5625rem] font-semibold text-[#1b1e1c] lg:px-2.5 lg:text-[0.59375rem]">
                  {sample.cta}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Stacked Square + Banner screens */}
        <div className="flex min-w-0 flex-1 flex-col gap-4 pb-2 lg:gap-5 lg:pb-4">
          <div className="flex w-full max-w-47 flex-col gap-1.5 self-center">
            <span className="font-mono text-[0.625rem] text-muted">{SQUARE_DIMS}</span>
            <div className="flex aspect-square w-full flex-col justify-between overflow-hidden rounded-[0.625rem] border border-line-strong bg-[linear-gradient(145deg,#243b55,#141e30)] p-3 text-white shadow-panel lg:p-3.5">
              <div className="flex h-[46%] items-center justify-center rounded-[0.375rem] bg-[radial-gradient(circle_at_55%_40%,#f59e0b,#9a3412_60%,#1e293b)]">
                <span className="h-[62%] w-6.5 rounded-[0.375rem] bg-white/90 shadow" />
              </div>
              <div className="flex items-end justify-between gap-2">
                <div className="min-w-0 flex flex-col">
                  <span className="truncate font-display text-[0.84375rem] leading-[1.1] font-semibold lg:text-[0.9375rem]">
                    {sample.headline}
                  </span>
                  <span className="font-mono text-[0.625rem] text-white/75">{sample.price}</span>
                </div>
                <span className="shrink-0 rounded-full bg-[#f3e6cf] px-2 py-0.5 text-[0.5625rem] font-semibold text-[#1b1e1c]">
                  {sample.cta}
                </span>
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5 rounded-[0.625rem] border border-line bg-bg/92 p-2.5 shadow-panel lg:p-3">
            <span className="font-mono text-[0.625rem] text-muted">{BANNER_DIMS}</span>
            <div className="flex h-15 min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-[0.375rem] border border-text bg-[#f7eee2] px-3 text-[#1b1e1c] lg:h-17 lg:px-3.5">
              <span className="truncate font-display text-[0.8125rem] leading-[1.1] font-semibold lg:text-[0.875rem]">
                {sample.headline}
              </span>
              <span className="shrink-0 rounded-full bg-[#1b294b] px-2.5 py-1 text-[0.59375rem] font-semibold text-white">
                {sample.cta}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Studio ground horizon */}
      <div className="relative z-10 border-t border-line bg-surface/80 px-6 py-4">
        <div className="mb-2 border-t border-dashed border-line-strong/70" />
        <p className="font-mono text-[0.6875rem] text-muted">{sample.brand}</p>
      </div>
    </div>
  )
}
