// Locale-aware relative date/time labels (`12 min ago`, `yesterday`, `3 days ago`, or medium date)
// using `Intl.RelativeTimeFormat` so both English and Arabic stay natural without custom strings.
import type { Locale } from '@/lib/i18n/index.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY
/** Where the label moves to a larger unit, and at the last, to a date. */
const STEPS = [MINUTE, HOUR, DAY, 2 * WEEK, 6 * WEEK]

/** Formats an ISO timestamp relative to `now` (defaults to current time) in `locale`. */
export function formatRelativeTime(locale: Locale, iso: string, now = Date.now()): string {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return ''
  const diff = then - now
  const abs = Math.abs(diff)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
  if (abs < MINUTE) return rtf.format(0, 'minute')
  if (abs < HOUR) return rtf.format(Math.round(diff / MINUTE), 'minute')
  if (abs < DAY) return rtf.format(Math.round(diff / HOUR), 'hour')
  if (abs < 2 * WEEK) return rtf.format(Math.round(diff / DAY), 'day')
  if (abs < 6 * WEEK) return rtf.format(Math.round(diff / WEEK), 'week')
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(then))
}

/**
 * How long after `now` the label `formatRelativeTime` gives `iso` next changes, in milliseconds: when
 * its rounded count of its unit moves on, or it moves to a larger unit. Null for a label that is a
 * date, or for no time at all.
 */
export function relativeTimeChangesIn(iso: string, now = Date.now()): number | null {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return null
  const elapsed = now - then
  // A time ahead of this clock shows as now, or in minutes, until it is reached.
  if (elapsed < 0) return Math.min(-elapsed, MINUTE)
  const step = STEPS.find((at) => at > elapsed)
  if (step === undefined) return null
  if (elapsed < MINUTE) return MINUTE - elapsed
  const unit = elapsed < HOUR ? MINUTE : elapsed < DAY ? HOUR : elapsed < 2 * WEEK ? DAY : WEEK
  // The count is rounded, half a unit to the nearer, so it moves on just past half way through each unit.
  const nextRound = ((unit - ((elapsed + unit / 2) % unit)) % unit) + 1
  return Math.min(nextRound, step - elapsed)
}
