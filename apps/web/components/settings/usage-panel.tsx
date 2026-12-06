// Settings → Usage and billing: This month ruler meter (whole percent only, never currency),
// Where it went real per-action breakdown from GET /usage, and Plan workspace summary.
import { USAGE_ACTIONS, type UsageAction, type WorkspaceUsage } from '@dazbee/schema'

import { format, type Locale, type Messages } from '@/lib/i18n/index.ts'

const TICKS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const

export function UsagePanel({
  t,
  locale,
  percentUsed,
  resetsAt,
  byAction,
  memberCount,
  brandCount,
}: {
  t: Messages
  locale: Locale
  percentUsed: number
  resetsAt: string | null
  byAction?: WorkspaceUsage['byAction']
  memberCount: number
  brandCount: number
}) {
  const s = t.settings
  const u = s.usagePanel
  const clamped = Math.min(100, Math.max(0, Math.round(percentUsed)))
  const percentText = `${clamped}%`
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso))
  const resetDate = resetsAt ? formatDate(resetsAt) : null

  const actionMap = new Map<UsageAction, number>(
    (byAction ?? []).map((entry) => [entry.action, Math.min(100, Math.max(0, Math.round(entry.percentUsed)))]),
  )
  const breakdown = USAGE_ACTIONS.map((action) => {
    const percent = actionMap.get(action) ?? 0
    return {
      action,
      label: u.actions[action],
      percent,
      percentText: `${percent}%`,
    }
  })

  const peopleLabel = memberCount === 1 ? s.peopleCountOne : format(s.peopleCountMany, { n: memberCount })
  const brandsSummary =
    brandCount <= 0 ? s.everyBrand : brandCount === 1 ? s.brandCountOne : format(s.brandCountMany, { n: brandCount })

  return (
    <div data-testid="usage-panel" className="flex flex-col gap-4">
      <section aria-labelledby="usage-month-title" className="rounded-[1.25rem] border border-line bg-card p-5">
        <h2 id="usage-month-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {u.thisMonth}
        </h2>
        <div className="mt-4 flex flex-wrap items-baseline gap-2.5">
          <span className="text-[2.75rem] leading-none font-semibold tracking-[-0.03em] text-text tabular-nums">
            {percentText}
          </span>
          <span className="text-[0.875rem] text-muted">{u.ofAllowance}</span>
        </div>

        <div
          role="img"
          aria-label={format(t.library.sidebar.usageAria, { n: clamped })}
          className="relative mt-3.5 h-7"
        >
          <span aria-hidden className="absolute inset-x-0 top-3 h-0.5 bg-line" />
          <span
            aria-hidden
            className="absolute inset-s-0 top-3 h-0.5 bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
            style={{ width: `${clamped}%` }}
          />
          <span aria-hidden className="absolute inset-x-0 top-1.5">
            {TICKS.map((tick) => {
              const major = tick === 0 || tick === 50 || tick === 100
              return (
                <span
                  key={tick}
                  className={
                    major ? 'absolute -top-1 h-3.5 w-px bg-line-strong' : 'absolute top-0 h-2 w-px bg-line-strong'
                  }
                  style={{ insetInlineStart: `${tick}%` }}
                />
              )
            })}
          </span>
          <span
            aria-hidden
            className="absolute top-[7px] -ms-1.5 size-3 border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
            style={{ insetInlineStart: `clamp(6px, ${clamped}%, calc(100% - 6px))` }}
          />
        </div>

        <div className="flex justify-between font-mono text-[0.6875rem] text-muted tabular-nums">
          <span>{t.library.sidebar.minPercent}</span>
          <span>{u.midPercent}</span>
          <span>{t.library.sidebar.maxPercent}</span>
        </div>

        <p className="mt-2.5 text-[0.8125rem] text-muted">
          {resetDate ? format(u.startsAgain, { date: resetDate }) : u.resetNote}
        </p>
      </section>

      <section aria-labelledby="usage-breakdown-title" className="rounded-[1.25rem] border border-line bg-card p-5">
        <h2 id="usage-breakdown-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {u.whereItWent}
        </h2>
        <ul className="mt-1 flex flex-col divide-y divide-line">
          {breakdown.map((row) => (
            <li key={row.action} className="flex items-center gap-3 py-2.5 last:pb-0">
              <span className="min-w-0 flex-1 truncate text-[0.875rem] text-text">{row.label}</span>
              <div className="h-1.5 w-40 shrink-0 overflow-hidden rounded-full bg-surface sm:w-60">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
                  style={{ width: `${row.percent}%` }}
                />
              </div>
              <span className="w-11 shrink-0 text-end font-mono text-[0.75rem] text-text tabular-nums">
                {row.percentText}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="usage-plan-title" className="rounded-[1.25rem] border border-line bg-card p-5">
        <h2 id="usage-plan-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {u.planTitle}
        </h2>
        <div className="mt-3 leading-snug">
          <p className="text-[0.9375rem] font-medium text-text">{u.planName}</p>
          <p className="mt-0.5 text-[0.8125rem] text-muted">
            {format(u.planSummary, { people: peopleLabel, brands: brandsSummary })}
            {resetDate && ` · ${format(u.planRenews, { date: resetDate })}`}
          </p>
        </div>
      </section>
    </div>
  )
}
