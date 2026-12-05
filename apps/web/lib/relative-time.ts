// Locale-aware relative date/time labels (`12 min ago`, `yesterday`, `3 days ago`, or medium date)
// using `Intl.RelativeTimeFormat` so both English and Arabic stay natural without custom strings.
import type { Locale } from '@/lib/i18n/index.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY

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
