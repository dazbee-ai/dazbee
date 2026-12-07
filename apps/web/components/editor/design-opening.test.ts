import { describe, expect, it } from 'vitest'

import { FAILURE_LOOK, failureOf } from './design-opening.ts'

describe('FAILURE_LOOK', () => {
  it('shows the missing frame for a design out of reach and the went-wrong tile for the rest, as the Not found layout does', () => {
    expect(FAILURE_LOOK.Deleted.art).toBe('missing')
    expect(FAILURE_LOOK.NoAccess.art).toBe('missing')
    expect(FAILURE_LOOK.offline.art).toBe('error')
    expect(FAILURE_LOOK.Outdated.art).toBe('error')
    expect(FAILURE_LOOK.Replaced.art).toBe('error')
    expect(FAILURE_LOOK.error.art).toBe('error')
  })

  it('keeps each failure its way on: back to the designs, a reload, or trying again', () => {
    expect(FAILURE_LOOK.Deleted.then).toBe('back')
    expect(FAILURE_LOOK.NoAccess.then).toBe('back')
    expect(FAILURE_LOOK.Outdated.then).toBe('reload')
    expect(FAILURE_LOOK.Replaced.then).toBe('reload')
    expect(FAILURE_LOOK.offline.then).toBe('tryAgain')
    expect(FAILURE_LOOK.error.then).toBe('tryAgain')
  })
})

describe('failureOf', () => {
  it('is null while the design opens or is open', () => {
    for (const status of ['Starting', 'Loading renderer', 'Connecting', 'Saved', 'Saving', 'Offline', 'ViewOnly'])
      expect(failureOf(status, { online: true, stuckOffline: false })).toBeNull()
  })

  it('names each state the sync server stopped the tab in', () => {
    for (const status of ['Deleted', 'NoAccess', 'Outdated', 'Replaced'] as const)
      expect(failureOf(status, { online: true, stuckOffline: false })).toBe(status)
  })

  it('reads a start that could not reach the server, or failed offline, as offline', () => {
    const online = { online: true, stuckOffline: false }
    expect(failureOf('Error: Failed to fetch', online)).toBe('offline')
    expect(failureOf('Error: NetworkError when attempting to fetch resource.', online)).toBe('offline')
    expect(failureOf('Error: Load failed', online)).toBe('offline')
    expect(failureOf('Error: the font did not load', { online: false, stuckOffline: false })).toBe('offline')
  })

  it('reads any other start error as an error', () => {
    expect(failureOf('Error: the font did not load', { online: true, stuckOffline: false })).toBe('error')
  })

  it('reads a first visit still connecting with no network as offline', () => {
    expect(failureOf('Connecting', { online: false, stuckOffline: true })).toBe('offline')
    expect(failureOf('Connecting', { online: false, stuckOffline: false })).toBeNull()
  })
})
