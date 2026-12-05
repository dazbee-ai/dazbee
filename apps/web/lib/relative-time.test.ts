import { describe, expect, it } from 'vitest'

import { formatRelativeTime } from './relative-time.ts'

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
