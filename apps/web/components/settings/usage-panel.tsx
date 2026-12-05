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
      className="flex flex-col gap-[16px] rounded-[16px] border border-line bg-bg p-[20px] shadow-panel"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-[2px]">
          <h2 id="usage-panel-title" className="text-[16px] font-semibold tracking-[-0.015em] text-text">
            {u.title}
          </h2>
          <p className="text-[13px] text-muted">{format(u.lead, { workspace: workspaceName })}</p>
        </div>
        <span className="font-mono text-[12px] font-medium text-text tabular-nums">
          {format(u.remaining, { n: remaining })}
        </span>
      </div>

      <div className="rounded-[12px] border border-line bg-surface/60 p-[16px]">
        <div className="mb-[10px] flex items-center justify-between text-[13px]">
          <span className="font-medium text-text">{format(u.usedLine, { n: clamped })}</span>
          <span className="font-mono text-[12px] text-muted tabular-nums">{percentText}</span>
        </div>

        <div role="img" aria-label={format(t.library.sidebar.usageAria, { n: clamped })} className="relative h-[30px]">
          <span
            aria-hidden
            className="absolute inset-x-0 top-[4px] h-[8px]"
            style={{
              backgroundImage: 'repeating-linear-gradient(90deg, var(--line-strong) 0 1px, transparent 1px 10%)',
              backgroundSize: '100% 8px',
            }}
          />
          <span aria-hidden className="absolute inset-x-0 top-[12px] border-t border-line-strong" />
          <span
            aria-hidden
            className="absolute start-0 top-[10px] h-[4px] bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
            style={{ width: `${clamped}%` }}
          />
          <span
            aria-hidden
            className="absolute top-[7px] -ms-[5px] size-[10px] border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
            style={{ insetInlineStart: `clamp(5px, ${clamped}%, calc(100% - 5px))` }}
          />
          <span aria-hidden className="absolute start-0 top-[20px] font-mono text-[10px] leading-none text-muted">
            {t.library.sidebar.minPercent}
          </span>
          <span aria-hidden className="absolute end-0 top-[20px] font-mono text-[10px] leading-none text-muted">
            {t.library.sidebar.maxPercent}
          </span>
        </div>
      </div>

      <p className="text-[12.5px] leading-[1.45] text-muted">{u.resetNote}</p>
    </section>
  )
}
