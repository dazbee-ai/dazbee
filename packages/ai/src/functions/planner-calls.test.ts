// How the planners' calls write a look's share of paid ads and posts.
import { describe, expect, it } from 'vitest'

import { percent } from './planner-calls.ts'

describe('a share as a percent', () => {
  it('rounds a half to the even percent, as the lab did', () => {
    expect(percent(1 / 8)).toBe('12%')
    expect(percent(0.375)).toBe('38%')
    expect(percent(0.665)).toBe('66%')
    expect(percent(0.5)).toBe('50%')
    expect(percent(0)).toBe('0%')
  })
})
