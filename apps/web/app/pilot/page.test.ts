// Security gates across all three pilot admin pages (overview, access, AI): wrong host -> 404 before API calls,
// signed-out -> redirect /login, non-admin -> 404, plus AI page date-range validation fallback.
import { notFound, redirect } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PilotAccessPage from '@/app/pilot/access/page.tsx'
import PilotAiPage from '@/app/pilot/ai/page.tsx'
import { findAdminPage } from '@/lib/server/admin.ts'
import { type AiOverviewData, type AiPage, findAiOverview, findAiPage, findAllowance } from '@/lib/server/admin-ai.ts'
import { findMe } from '@/lib/server/api.ts'

import PilotOverviewPage from './page.tsx'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not found')
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect ${to}`)
  }),
}))
vi.mock('@/lib/server/api.ts', () => ({ findMe: vi.fn() }))
vi.mock('@/lib/server/admin.ts', () => ({ findAdminPage: vi.fn() }))
vi.mock('@/lib/server/admin-ai.ts', () => ({
  findAiOverview: vi.fn(),
  findAiPage: vi.fn(),
  findAiWorkspaces: vi.fn(async () => []),
  findAllowance: vi.fn(),
}))
vi.mock('@/app/pilot/access/actions.ts', () => ({}))
vi.mock('@/app/pilot/ai/actions.ts', () => ({}))

const { headers } = await import('next/headers')
const AT = '2026-11-20T10:00:00.000Z'

const SETTINGS = {
  usageRate: 1,
  spendingStop: 2000,
  jobLimit: 3,
  layerSplit512: 1.83,
  layerSplit1024: 1.83,
  spentToday: 0,
  stopped: false,
  updatedAt: AT,
}
const AI_OVERVIEW: AiOverviewData = {
  settings: SETTINGS,
  costs: [],
  today: [],
  checks: [],
  unknownCalls: [],
  outOfMoney: [],
}
const AI_PAGE: AiPage = {
  settings: SETTINGS,
  rates: [],
  prices: [],
  modelSellers: [],
  functions: [],
  picks: {},
  costs: [],
  checks: [],
  unknownCalls: [],
  outOfMoney: [],
  lastChecked: [],
}

let host: string

beforeEach(() => {
  host = 'pilot.example.com'
  vi.stubEnv('PILOT_HOST', 'pilot.example.com')
  vi.mocked(headers).mockImplementation(
    async () => ({ get: (name: string) => (name === 'host' ? host : null) }) as Awaited<ReturnType<typeof headers>>,
  )
  vi.mocked(findMe).mockResolvedValue({
    id: 'user-1',
    name: 'Ada',
    email: 'ada@example.com',
    workspaces: [],
    open: null,
  } as unknown as Awaited<ReturnType<typeof findMe>>)
  vi.mocked(findAdminPage)
    .mockReset()
    .mockResolvedValue({ invites: { pending: [], joined: [], removed: [] }, requests: [] })
  vi.mocked(findAiOverview).mockReset().mockResolvedValue(AI_OVERVIEW)
  vi.mocked(findAiPage).mockReset().mockResolvedValue(AI_PAGE)
  vi.mocked(findAllowance).mockReset()
  vi.mocked(notFound).mockClear()
  vi.mocked(redirect).mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

const overviewAt = (query: Record<string, string> = { from: '2026-11-19', to: '2026-11-21' }) =>
  PilotOverviewPage({ searchParams: Promise.resolve(query) })
const aiAt = (query: Record<string, string> = {}) => PilotAiPage({ searchParams: Promise.resolve(query) })

const PAGES = [
  ['overview', () => overviewAt()],
  ['access', () => PilotAccessPage()],
  ['ai', () => aiAt()],
] as const

describe('Pilot admin page security gates', () => {
  it.each(PAGES)('%s returns 404 on wrong host or unset PILOT_HOST before calling the API', async (_, run) => {
    host = 'app.example.com'
    await expect(run()).rejects.toThrow('not found')
    vi.unstubAllEnvs()
    host = 'pilot.example.com'
    await expect(run()).rejects.toThrow('not found')
    expect(findAdminPage).not.toHaveBeenCalled()
    expect(findAiOverview).not.toHaveBeenCalled()
    expect(findAiPage).not.toHaveBeenCalled()
  })

  it.each(PAGES)('%s redirects signed-out users to /login', async (_, run) => {
    vi.mocked(findMe).mockResolvedValue(null)
    await expect(run()).rejects.toThrow('redirect /login')
    expect(redirect).toHaveBeenCalledWith('/login')
  })

  it('returns 404 for non-admins across overview, access, and AI pages without leaking allowance reads', async () => {
    vi.mocked(findAiOverview).mockResolvedValue(null)
    await expect(overviewAt({})).rejects.toThrow('not found')
    vi.mocked(findAdminPage).mockResolvedValue(null)
    await expect(PilotAccessPage()).rejects.toThrow('not found')
    vi.mocked(findAiPage).mockResolvedValue(null)
    await expect(aiAt({ workspace: 'ws-1' })).rejects.toThrow('not found')
    expect(findAllowance).not.toHaveBeenCalled()
  })

  it('falls back to the last 14 days on invalid or inverted AI date ranges', async () => {
    await aiAt({ from: '2026-11-01', to: '2026-11-07' })
    expect(findAiPage).toHaveBeenLastCalledWith('2026-11-01', '2026-11-07')
    vi.useFakeTimers({ now: new Date('2026-11-25T12:00:00Z'), toFake: ['Date'] })
    for (const q of [
      { from: '2026-11-07', to: '2026-11-01' },
      { from: 'yesterday' },
      { from: '2026-01-01', to: '2026-11-07' },
    ] as Record<string, string>[]) {
      await aiAt(q)
      expect(findAiPage).toHaveBeenLastCalledWith('2026-11-12', '2026-11-25')
    }
  })
})
