// Sign-in page security invariants: no-referrer metadata and open-redirect rejection on the `next` hidden input.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import LoginPage, { generateMetadata } from './page.tsx'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: vi.fn() }))
vi.mock('./actions.ts', () => ({ start: vi.fn(), requestToJoin: vi.fn() }))

const { cookies } = await import('next/headers')

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue({
    get: () => undefined,
  } as unknown as Awaited<ReturnType<typeof cookies>>)
})

const render = async (query: Record<string, string>) =>
  renderToStaticMarkup(await LoginPage({ searchParams: Promise.resolve(query) }))

describe('LoginPage security', () => {
  it('sets referrer: no-referrer so agent connect requests never leak', async () => {
    expect(await generateMetadata()).toMatchObject({ title: 'Sign in to Dazbee', referrer: 'no-referrer' })
  })

  it('forwards only /agents/connect as hidden next input, stripping external or other paths', async () => {
    expect(await render({ next: '/agents/connect?request=x' })).toContain(
      '<input type="hidden" name="next" value="/agents/connect?request=x"/>',
    )
    expect(await render({ next: 'https://elsewhere.example' })).not.toContain('name="next"')
    expect(await render({ next: '/w/1' })).not.toContain('name="next"')
  })
})
