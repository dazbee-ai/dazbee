// Auth and SVG security-header checks for the Graphics catalog and file routes.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET as getFile } from '@/app/w/[workspaceId]/brands/[brandId]/graphics/file/route.ts'
import { ApiFailure, bundledLink, hasBrandAccess } from '@/lib/server/api.ts'

import { GET as getCatalog } from './route.ts'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/server/api.ts', async (actual) => {
  const real = await actual<typeof import('@/lib/server/api.ts')>()
  return {
    ...real,
    hasBrandAccess: vi.fn(),
    bundledLink: vi.fn(),
  }
})

const PARAMS = { params: Promise.resolve({ workspaceId: 'w1', brandId: 'b1' }) }

beforeEach(() => {
  vi.mocked(hasBrandAccess).mockReset()
  vi.mocked(bundledLink).mockReset()
})

describe('graphics routes auth and security headers', () => {
  it('returns 401 JSON when unauthenticated on both catalog and file routes', async () => {
    vi.mocked(hasBrandAccess).mockRejectedValue(new ApiFailure(401, 'Sign in first'))

    const cat = await getCatalog(new Request('http://localhost/w/w1/brands/b1/graphics'), PARAMS)
    expect([cat.status, await cat.json()]).toEqual([401, { error: 'Sign in first' }])

    const file = await getFile(
      new Request('http://localhost/w/w1/brands/b1/graphics/file?id=tabler/star&style=outline'),
      PARAMS,
    )
    expect([file.status, await file.json()]).toEqual([401, { error: 'Sign in first' }])
  })

  it('returns 404 when the caller does not have access to the brand', async () => {
    vi.mocked(hasBrandAccess).mockResolvedValue(false)

    const cat = await getCatalog(new Request('http://localhost/w/w1/brands/b1/graphics'), PARAMS)
    expect(cat.status).toBe(404)

    const file = await getFile(
      new Request('http://localhost/w/w1/brands/b1/graphics/file?id=tabler/star&style=outline'),
      PARAMS,
    )
    expect(file.status).toBe(404)
  })

  it('does not swallow 401/403 from bundledLink probe in graphics catalog', async () => {
    vi.mocked(hasBrandAccess).mockResolvedValue(true)
    vi.mocked(bundledLink).mockRejectedValue(new ApiFailure(401, 'Session expired'))

    const cat = await getCatalog(new Request('http://localhost/w/w1/brands/b1/graphics'), PARAMS)
    expect([cat.status, await cat.json()]).toEqual([401, { error: 'Session expired' }])
  })

  it('attaches sandbox CSP and nosniff headers to SVG responses', async () => {
    vi.mocked(hasBrandAccess).mockResolvedValue(true)

    const res = await getFile(
      new Request('http://localhost/w/w1/brands/b1/graphics/file?id=tabler/star&style=outline'),
      PARAMS,
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-type')).toContain('image/svg+xml')
  })
})
