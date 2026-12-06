import { describe, expect, it } from 'vitest'

import { formatRelativeTime, relativeTimeChangesIn } from './relative-time.ts'

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-06-15T12:00:00Z')

  it('formats minutes, hours, days, weeks and older dates in English and Arabic', () => {
    expect(formatRelativeTime('en', '2026-06-15T11:48:00Z', now)).toMatch(/12/)
    expect(formatRelativeTime('en', '2026-06-15T09:00:00Z', now)).toMatch(/3/)
    expect(formatRelativeTime('en', '2026-06-14T12:00:00Z', now)).toMatch(/yesterday/i)
    expect(formatRelativeTime('en', '2026-01-01T00:00:00Z', now)).toMatch(/2026/)
    expect(formatRelativeTime('ar', '2026-06-15T11:48:00Z', now).length).toBeGreaterThan(0)
    expect(formatRelativeTime('en', 'not-a-date', now)).toBe('')
  })
})

describe('relativeTimeChangesIn', () => {
  const now = Date.parse('2026-06-15T12:00:00Z')
  const second = 1000
  const minute = 60 * second

  it('says when the label next changes, as its rounded count moves on or its unit grows', () => {
    // "now" until a minute has passed.
    expect(relativeTimeChangesIn('2026-06-15T11:59:40Z', now)).toBe(40 * second)
    // 12 min ago reads 13 min ago just past 12.5 minutes.
    expect(relativeTimeChangesIn('2026-06-15T11:48:00Z', now)).toBe(30 * second + 1)
    // 59 min ago reads 60 min ago just past 59.5 minutes, before it moves to hours at the hour.
    expect(relativeTimeChangesIn('2026-06-15T11:00:40Z', now)).toBe(10 * second + 1)
    expect(relativeTimeChangesIn('2026-06-15T11:00:05Z', now)).toBe(5 * second)
    // 3 hours ago reads 4 hours ago just past half an hour on.
    expect(relativeTimeChangesIn('2026-06-15T09:00:00Z', now)).toBe(30 * minute + 1)
  })

  it('names no change once the label is a date, or for no time at all', () => {
    expect(relativeTimeChangesIn('2026-01-01T00:00:00Z', now)).toBeNull()
    expect(relativeTimeChangesIn('not-a-date', now)).toBeNull()
  })

  it('checks a time ahead of this clock again within a minute', () => {
    expect(relativeTimeChangesIn('2026-06-15T12:00:10Z', now)).toBe(10 * second)
    expect(relativeTimeChangesIn('2026-06-15T12:10:00Z', now)).toBe(minute)
  })

  it('agrees with the label: it is the same just before the change and differs at it', () => {
    const times = [
      '2026-06-15T11:59:40Z',
      '2026-06-15T11:48:00Z',
      '2026-06-15T11:00:40Z',
      '2026-06-15T11:00:05Z',
      '2026-06-15T09:00:00Z',
    ]
    for (const iso of times) {
      const wait = relativeTimeChangesIn(iso, now) ?? 0
      expect(formatRelativeTime('en', iso, now + wait - 1)).toBe(formatRelativeTime('en', iso, now))
      expect(formatRelativeTime('en', iso, now + wait)).not.toBe(formatRelativeTime('en', iso, now))
    }
  })
})
