import { describe, expect, it } from 'vitest'

import { heldOver, RELOAD_MS, startAnswer } from './ai-client.ts'

describe('startAnswer', () => {
  it('gives the job of a started one', () => {
    expect(startAnswer(201, { job: 'j1', briefId: 'b1' })).toEqual({ ok: true, job: 'j1' })
  })

  it('gives why saving it was refused, with the API’s words', () => {
    expect(startAnswer(409, { error: 'This month’s AI is used up', refusal: 'used-up' })).toEqual({
      ok: false,
      refusal: 'used-up',
      message: 'This month’s AI is used up',
    })
  })

  it('gives no refusal for a request refused for what it names', () => {
    expect(startAnswer(404, { error: 'No such design' })).toEqual({
      ok: false,
      refusal: null,
      message: 'No such design',
    })
  })

  it('gives a server’s failure with no refusal as unknown, since the job may have been saved', () => {
    expect(startAnswer(502, null)).toEqual({ ok: false, refusal: null, message: '502', unknown: true })
    expect(startAnswer(503, { error: 'AI is paused', refusal: 'stopped' })).not.toHaveProperty('unknown')
  })
})

describe('heldOver', () => {
  const ID = 'a1b2c3d4-0000-4000-8000-000000000000'
  const left = (at: number) => JSON.stringify({ id: ID, at })

  it('gives the id a page left a moment ago, as a reload finds it', () => {
    expect(heldOver(left(1_000), 1_000 + RELOAD_MS - 1)).toBe(ID)
  })

  it('gives nothing for an id left longer ago, as a tab duplicated later copies it', () => {
    expect(heldOver(left(1_000), 1_000 + RELOAD_MS)).toBeNull()
  })

  it('gives nothing for a bare id, one that is not JSON, or none', () => {
    expect(heldOver(ID, 1_000)).toBeNull()
    expect(heldOver('{', 1_000)).toBeNull()
    expect(heldOver(null, 1_000)).toBeNull()
  })
})
