// The brand pages' snapshot action, with the API stubbed: it snapshots onto the board of the project
// the design is in on the server, refuses a design in no project, and draws the brand's pages again.
import { revalidatePath } from 'next/cache'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { findDesign } from '@/lib/server/api.ts'
import { listBoards, openProjectBoard, snapshotDesignToBoard } from '@/lib/server/projects.ts'

import { snapshotDesignAction } from './actions.ts'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/lib/server/api.ts', () => ({ findDesign: vi.fn() }))
vi.mock('@/lib/server/projects.ts', () => ({
  listBoards: vi.fn(),
  openProjectBoard: vi.fn(),
  snapshotDesignToBoard: vi.fn(),
  updateDesign: vi.fn(),
}))

const designIn = (projectId: string | null) =>
  ({ brand: { id: 'brand_1', name: 'Brand' }, design: { id: 'des_1', projectId } }) as unknown as Awaited<
    ReturnType<typeof findDesign>
  >

beforeEach(() => {
  vi.mocked(revalidatePath).mockReset()
  vi.mocked(listBoards)
    .mockReset()
    .mockResolvedValue([{ id: 'board_1' }] as never)
  vi.mocked(openProjectBoard).mockReset()
  vi.mocked(snapshotDesignToBoard)
    .mockReset()
    .mockResolvedValue({} as never)
})

describe('snapshotDesignAction', () => {
  it('uses the project the design is in on the server', async () => {
    vi.mocked(findDesign).mockResolvedValue(designIn('proj_server'))
    await snapshotDesignAction('ws_1', 'brand_1', 'des_1', { update: true, sectionTitle: 'Snapshots' })
    expect(listBoards).toHaveBeenCalledWith('ws_1', 'brand_1', { projectId: 'proj_server' })
    expect(snapshotDesignToBoard).toHaveBeenCalledWith('ws_1', 'brand_1', 'board_1', {
      designId: 'des_1',
      sectionTitle: 'Snapshots',
      update: true,
    })
  })

  it('refuses a design that is in no project', async () => {
    vi.mocked(findDesign).mockResolvedValue(designIn(null))
    await expect(
      snapshotDesignAction('ws_1', 'brand_1', 'des_1', { update: false, sectionTitle: 'Snapshots' }),
    ).rejects.toThrow()
    expect(snapshotDesignToBoard).not.toHaveBeenCalled()
  })

  it('draws the brand’s pages again, so board counts follow', async () => {
    vi.mocked(findDesign).mockResolvedValue(designIn('proj_server'))
    await snapshotDesignAction('ws_1', 'brand_1', 'des_1', { update: false, sectionTitle: 'Snapshots' })
    expect(revalidatePath).toHaveBeenCalled()
  })
})
