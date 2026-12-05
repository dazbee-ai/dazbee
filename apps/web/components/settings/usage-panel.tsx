// Settings' Usage and billing panel (`mocks/15-settings`): renders the real workspace allowance
// percentage from `GET /usage` on a Studio architectural ruler meter (never shows dollar costs).
import { format, type Messages } from '@/lib/i18n/index.ts'

export function UsagePanel({
  t,
  workspaceName,
  percentUsed,
}: {
  t: Messages
  workspaceName: string
  percentUsed: number
}) {
  const u = t.settings.usagePanel
  const clamped = Math.min(100, Math.max(0, Math.round(percentUsed)))
  const remaining = Math.max(0, 100 - clamped)
  const percentText = `${clamped}%`

  return (
    <section
      aria-labelledby="usage-panel-title"
      data-testid="usage-panel"
      className="flex flex-col gap-4 rounded-[1rem] border border-line bg-bg p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 id="usage-panel-title" className="text-[1rem] font-semibold tracking-[-0.015em] text-text">
            {u.title}
          </h2>
          <p className="text-[0.8125rem] text-muted">{format(u.lead, { workspace: workspaceName })}</p>
        </div>
        <span className="font-mono text-[0.75rem] font-medium text-text tabular-nums">
          {format(u.remaining, { n: remaining })}
        </span>
      </div>

      <div className="rounded-[0.75rem] border border-line bg-surface/60 p-4">
        <div className="mb-2.5 flex items-center justify-between text-[0.8125rem]">
          <span className="font-medium text-text">{format(u.usedLine, { n: clamped })}</span>
          <span className="font-mono text-[0.75rem] text-muted tabular-nums">{percentText}</span>
        </div>

        <div role="img" aria-label={format(t.library.sidebar.usageAria, { n: clamped })} className="relative h-7.5">
          <span
            aria-hidden
            className="absolute inset-x-0 top-1 h-2"
            style={{
              backgroundImage: 'repeating-linear-gradient(90deg, var(--line-strong) 0 1px, transparent 1px 10%)',
              backgroundSize: '100% 8px',
            }}
          />
          <span aria-hidden className="absolute inset-x-0 top-3 border-t border-line-strong" />
          <span
            aria-hidden
            className="absolute start-0 top-2.5 h-1 bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
            style={{ width: `${clamped}%` }}
          />
          <span
            aria-hidden
            className="absolute top-1.75 -ms-1.25 size-2.5 border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
            style={{ insetInlineStart: `clamp(5px, ${clamped}%, calc(100% - 5px))` }}
          />
          <span aria-hidden className="absolute start-0 top-5 font-mono text-[0.625rem] leading-none text-muted">
            {t.library.sidebar.minPercent}
          </span>
          <span aria-hidden className="absolute end-0 top-5 font-mono text-[0.625rem] leading-none text-muted">
            {t.library.sidebar.maxPercent}
          </span>
        </div>
      </div>

      <p className="text-[0.78125rem] leading-[1.45] text-muted">{u.resetNote}</p>
    </section>
  )
}
