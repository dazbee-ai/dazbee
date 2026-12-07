import { describe, expect, it } from 'vitest'

import { formatRelativeTime, relativeTimeChangesIn } from './relative-time.ts'

const NOW = Date.parse('2026-06-15T12:00:00Z')
const SEC = 1000
const MIN = 60 * SEC

describe('formatRelativeTime & relativeTimeChangesIn', () => {
  it('formats relative times in en/ar and predicts exact next label transitions', () => {
    expect(formatRelativeTime('en', '2026-06-15T11:48:00Z', NOW)).toMatch(/12/)
    expect(formatRelativeTime('en', '2026-06-15T09:00:00Z', NOW)).toMatch(/3/)
    expect(formatRelativeTime('en', '2026-06-14T12:00:00Z', NOW)).toMatch(/yesterday/i)
    expect(formatRelativeTime('en', '2026-01-01T00:00:00Z', NOW)).toMatch(/2026/)
    expect(formatRelativeTime('ar', '2026-06-15T11:48:00Z', NOW).length).toBeGreaterThan(0)
    expect(formatRelativeTime('en', 'not-a-date', NOW)).toBe('')

    const cases: [string, number][] = [
      ['2026-06-15T11:59:40Z', 40 * SEC],
      ['2026-06-15T11:48:00Z', 30 * SEC + 1],
      ['2026-06-15T11:00:40Z', 10 * SEC + 1],
      ['2026-06-15T11:00:05Z', 5 * SEC],
      ['2026-06-15T09:00:00Z', 30 * MIN + 1],
    ]
    for (const [iso, wait] of cases) {
      expect(relativeTimeChangesIn(iso, NOW)).toBe(wait)
      expect(formatRelativeTime('en', iso, NOW + wait - 1)).toBe(formatRelativeTime('en', iso, NOW))
      expect(formatRelativeTime('en', iso, NOW + wait)).not.toBe(formatRelativeTime('en', iso, NOW))
    }
    expect(relativeTimeChangesIn('2026-01-01T00:00:00Z', NOW)).toBeNull()
    expect(relativeTimeChangesIn('not-a-date', NOW)).toBeNull()
    expect(relativeTimeChangesIn('2026-06-15T12:00:10Z', NOW)).toBe(10 * SEC)
    expect(relativeTimeChangesIn('2026-06-15T12:10:00Z', NOW)).toBe(MIN)
  })
})
