// Asset folders (tree cycle/depth math, nested Brand & Project folders, disambiguation, concurrency,
// cross-scope moves) and asset scopes (Brand/Project/Draft isolation, rollover, promotion, IDOR guards).
import { describe, expect, it } from 'vitest'

import {
  AssetFolderSummary,
  AssetFolderTree,
  AssetSummary,
  BoardSummary,
  DesignSummary,
  ProjectSummary,
  UploadTicket,
} from '@dazbee/schema'

import { brand, call, otherBrand, run, sibling } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { depthOf, descendantsOf, disambiguateFolderName, type FolderRow, subtreeHeight } from './folder-tree.ts'

async function uploadTo(
  bytes: Uint8Array,
  name: string,
  owner: { projectId?: string; designId?: string; boardId?: string; folderId?: string } = {},
) {
  const hash = sha256(bytes)
  const ticketRes = await call('a', 'POST', `/brands/${brand.id}/assets/uploads`, {
    sha256: hash,
    byteSize: bytes.length,
    contentType: 'image/png',
    ...owner,
  })
  expect(ticketRes.status).toBe(200)
  const ticket = UploadTicket.parse(ticketRes.json)
  if (ticket.asset) return ticket.asset
  if (ticket.upload) {
    const put = await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
    expect(put.ok).toBe(true)
  }
  const recRes = await call('a', 'POST', `/brands/${brand.id}/assets`, { sha256: hash, name, ...owner })
  expect(recRes.status).toBe(201)
  return AssetSummary.parse(recRes.json)
}

const listAssetsBy = async (query = '') =>
  AssetSummary.array().parse((await call('a', 'GET', `/brands/${brand.id}/assets${query}`)).json)
const listIds = async (query = '') => (await listAssetsBy(query)).map((a) => a.id)

describe('folder-tree helpers', () => {
  it('handles cycles safely in descendantsOf/depthOf/subtreeHeight and disambiguates colliding 80-char names', () => {
    const now = new Date('2026-12-12T00:00:00.000Z')
    const row = (id: string, parentId: string | null): FolderRow => ({
      id,
      brandId: 'b1',
      projectId: null,
      parentId,
      name: id,
      createdAt: now,
      updatedAt: now,
    })

    expect(descendantsOf([row('a', null), row('b', 'a'), row('c', 'b')], 'a').sort()).toEqual(['b', 'c'])
    const cyclic = [row('a', 'c'), row('b', 'a'), row('c', 'b')]
    expect(descendantsOf(cyclic, 'a').sort()).toEqual(['b', 'c'])

    const twoCycle = [row('a', 'b'), row('b', 'a')]
    expect(depthOf(new Map(twoCycle.map((f) => [f.id, f])), 'a')).toBe(2)
    expect(subtreeHeight(twoCycle, 'a')).toBe(2)

    const long80 = 'A'.repeat(80)
    const taken = new Set([long80.toLowerCase()])
    const first = disambiguateFolderName(long80, taken)
    expect(first).toBe(`${'A'.repeat(76)} (2)`)
    taken.add(first.toLowerCase())
    expect(disambiguateFolderName(long80, taken)).toBe(`${'A'.repeat(76)} (3)`)
  })
})

describe('asset folders', { timeout: 30_000 }, () => {
  it('enforces depth 4, sibling uniqueness, cycle guards, folder filtering, reparenting delete, and project-to-brand moves', async () => {
    const l1 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Shoot ${run}` })).json,
    )
    expect((await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `shoot ${run}` })).status).toBe(409)
    const l2 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Raw', parentId: l1.id })).json,
    )
    const l3 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Selects', parentId: l2.id })).json,
    )
    const l4 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Final', parentId: l3.id })).json,
    )
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Too deep', parentId: l4.id })).status,
    ).toBe(400)

    const rootAsset = await uploadTo(png(6, 6, `${run}-f-root`), 'Root shot')
    const nestedAsset = await uploadTo(png(7, 6, `${run}-f-l2`), 'Nested shot', { folderId: l2.id })
    expect(await listIds('?scope=brand&folderId=root')).toContain(rootAsset.id)
    expect(await listIds('?scope=brand&folderId=root')).not.toContain(nestedAsset.id)
    expect(await listIds(`?scope=brand&folderId=${l2.id}`)).toEqual([nestedAsset.id])

    expect((await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${l1.id}`, { parentId: l3.id })).status).toBe(
      400,
    )
    expect((await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${l2.id}`, { parentId: l2.id })).status).toBe(
      400,
    )

    const tree = AssetFolderTree.parse((await call('a', 'GET', `/brands/${brand.id}/asset-folders`)).json)
    expect(tree.folders.find((f) => f.id === l1.id)).toMatchObject({
      subfolderCount: 1,
      previewAssetIds: expect.arrayContaining([nestedAsset.id]),
    })

    // Deleting l2 reparents both nestedAsset and child folder l3 up to l1.
    expect((await call('a', 'DELETE', `/brands/${brand.id}/asset-folders/${l2.id}`)).status).toBe(204)
    expect(await listIds(`?scope=brand&folderId=${l1.id}`)).toContain(nestedAsset.id)
    const afterDel = AssetFolderTree.parse((await call('a', 'GET', `/brands/${brand.id}/asset-folders`)).json)
    expect(afterDel.folders.find((f) => f.id === l3.id)?.parentId).toBe(l1.id)

    // Project subfolders inherit projectId, and moving assets/folders to Brand works.
    const project = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Folder proj ${run}` })).json,
    )
    const projFolder = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Hero ${run}`, projectId: project.id }))
        .json,
    )
    const heroAsset = await uploadTo(png(8, 7, `${run}-proj-hero`), 'Hero can', { folderId: projFolder.id })
    expect(heroAsset).toMatchObject({ projectId: project.id, folderId: projFolder.id })
    expect(await listIds(`?scope=project&projectId=${project.id}&folderId=${projFolder.id}`)).toEqual([heroAsset.id])

    const brandFolder = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Reusable ${run}` })).json,
    )
    expect(
      AssetSummary.parse(
        (await call('a', 'PATCH', `/brands/${brand.id}/assets/${heroAsset.id}`, { folderId: brandFolder.id })).json,
      ),
    ).toMatchObject({ id: heroAsset.id, projectId: null, folderId: brandFolder.id })

    const secondAsset = await uploadTo(png(9, 7, `${run}-proj-second`), 'Second can', { folderId: projFolder.id })
    expect(
      AssetFolderSummary.parse(
        (
          await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${projFolder.id}`, {
            projectId: null,
            parentId: null,
          })
        ).json,
      ).projectId,
    ).toBeNull()
    expect(await listIds(`?scope=brand&folderId=${projFolder.id}`)).toContain(secondAsset.id)
  })

  it('disambiguates colliding names on delete, handles concurrent creates, isolates brands, cleans up on project delete, and resolves cross-scope sha256 collisions', async () => {
    const longName = `L${run}`.padEnd(80, 'x')
    const rootSame = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: longName })).json,
    )
    const parent = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Wrap ${run}` })).json,
    )
    const childSame = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: longName, parentId: parent.id })).json,
    )
    expect((await call('a', 'DELETE', `/brands/${brand.id}/asset-folders/${parent.id}`)).status).toBe(204)
    const reparented = AssetFolderTree.parse(
      (await call('a', 'GET', `/brands/${brand.id}/asset-folders`)).json,
    ).folders.find((f) => f.id === childSame.id)
    expect(reparented?.parentId).toBeNull()
    expect(reparented?.name.length).toBeLessThanOrEqual(80)
    expect(reparented?.name.endsWith(' (2)')).toBe(true)

    // Concurrent creates -> [201, 409]; cross-brand folder operations -> 404.
    const raceName = `Race ${run}`
    const [r1, r2] = await Promise.all([
      call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: raceName }),
      call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: raceName }),
    ])
    expect([r1.status, r2.status].sort()).toEqual([201, 409])
    expect(
      (await call('a', 'POST', `/brands/${sibling.id}/asset-folders`, { name: 'Stolen', parentId: rootSame.id }))
        .status,
    ).toBe(404)
    expect(
      (await call('a', 'PATCH', `/brands/${sibling.id}/asset-folders/${rootSame.id}`, { name: 'Nope' })).status,
    ).toBe(404)
    expect((await call('a', 'DELETE', `/brands/${sibling.id}/asset-folders/${rootSame.id}`)).status).toBe(404)

    // Project deletion deletes project folders without colliding with identical Brand root folder.
    const sharedName = `Shared ${run}`
    const brandRoot = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: sharedName })).json,
    )
    const delProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Del folder proj ${run}` })).json,
    )
    const projTop = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: sharedName, projectId: delProj.id })).json,
    )
    expect((await call('a', 'DELETE', `/brands/${brand.id}/projects/${delProj.id}`)).status).toBe(204)
    const afterProjDel = AssetFolderTree.parse((await call('a', 'GET', `/brands/${brand.id}/asset-folders`)).json)
    expect(afterProjDel.folders.some((f) => f.id === brandRoot.id)).toBe(true)
    expect(afterProjDel.folders.some((f) => f.id === projTop.id)).toBe(false)

    // Cross-scope move preserves live Brand duplicate in its existing folder and restores soft-deleted Brand duplicate into moved folder.
    const dupProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Move dup proj ${run}` })).json,
    )
    const dupProjFolder = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Move dup ${run}`, projectId: dupProj.id }))
        .json,
    )
    const keepBrandFolder = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Keep mine ${run}` })).json,
    )
    const liveBytes = png(6, 7, `${run}-live-dup`)
    const brandLive = await uploadTo(liveBytes, 'Brand live', { folderId: keepBrandFolder.id })
    await uploadTo(liveBytes, 'Proj live', { folderId: dupProjFolder.id })
    const delBytes = png(6, 8, `${run}-del-dup`)
    const brandDeleted = await uploadTo(delBytes, 'Brand deleted')
    expect((await call('a', 'DELETE', `/brands/${brand.id}/assets/${brandDeleted.id}`)).status).toBe(204)
    await uploadTo(delBytes, 'Proj live over deleted', { folderId: dupProjFolder.id })

    expect(
      (
        await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${dupProjFolder.id}`, {
          projectId: null,
          parentId: null,
        })
      ).status,
    ).toBe(200)
    expect(await listIds(`?scope=brand&folderId=${keepBrandFolder.id}`)).toContain(brandLive.id)
    const movedIds = await listIds(`?scope=brand&folderId=${dupProjFolder.id}`)
    expect(movedIds).toContain(brandDeleted.id)
    expect(movedIds).not.toContain(brandLive.id)
  })
})

describe('asset scopes & cross-brand IDOR protection', { timeout: 30_000 }, () => {
  it('isolates Brand/Project/Draft scopes, deduplicates per scope, rolls drafts into Projects, promotes to Brand, and deletes without 23505', async () => {
    const project = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Scope proj ${run}` })).json,
    )
    const project2 = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Scope proj2 ${run}` })).json,
    )
    const draftDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: `Scope draft ${run}` })).json,
    )
    const draftBoard = BoardSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/boards`, { name: `Scope board ${run}` })).json,
    )

    const projBytes = png(7, 5, `${run}-proj`)
    const brandAsset = await uploadTo(png(6, 5, `${run}-brand`), 'Brand hero')
    const projAsset = await uploadTo(projBytes, 'Project ref', { projectId: project.id })
    expect((await uploadTo(projBytes, 'Project ref', { projectId: project.id })).id).toBe(projAsset.id)
    const sharedBrand = await uploadTo(projBytes, 'Shared brand copy')
    expect(sharedBrand.id).not.toBe(projAsset.id)

    const ddAsset = await uploadTo(png(8, 5, `${run}-dd`), 'Draft design shot', { designId: draftDesign.id })
    const dbAsset = await uploadTo(png(9, 5, `${run}-db`), 'Draft board shot', { boardId: draftBoard.id })

    const brandIds = await listIds()
    expect(brandIds).toEqual(expect.arrayContaining([brandAsset.id, sharedBrand.id]))
    for (const scoped of [projAsset.id, ddAsset.id, dbAsset.id]) expect(brandIds).not.toContain(scoped)
    expect(await listIds(`?scope=project&projectId=${project.id}`)).toEqual([projAsset.id])
    expect(await listIds(`?scope=draft&designId=${draftDesign.id}`)).toEqual([ddAsset.id])
    expect(await listIds(`?scope=draft&boardId=${draftBoard.id}`)).toEqual([dbAsset.id])

    // Moving drafts into Projects rolls assets over; 1-click promote moves to Brand.
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/designs/${draftDesign.id}`, { projectId: project.id })).status,
    ).toBe(200)
    expect(await listIds(`?scope=project&projectId=${project.id}`)).toContain(ddAsset.id)
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/boards/${draftBoard.id}`, { projectId: project2.id })).status,
    ).toBe(200)
    expect(await listIds(`?scope=project&projectId=${project2.id}`)).toContain(dbAsset.id)
    expect(
      AssetSummary.parse(
        (await call('a', 'PATCH', `/brands/${brand.id}/assets/${ddAsset.id}`, { projectId: null })).json,
      ),
    ).toMatchObject({ id: ddAsset.id, projectId: null, designId: null, boardId: null })
    expect(await listIds()).toContain(ddAsset.id)

    // Deleting project/design/board with duplicate & unique scoped assets causes no 23505 and no Brand leak.
    const delProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Del proj ${run}` })).json,
    )
    const delDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: `Del design ${run}` })).json,
    )
    const delBoard = BoardSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/boards`, { name: `Del board ${run}` })).json,
    )
    const sharedBytes = png(5, 5, `${run}-del-shared`)
    const brandCopy = await uploadTo(sharedBytes, 'Brand original')
    const projDup = await uploadTo(sharedBytes, 'Proj dup', { projectId: delProj.id })
    const designDup = await uploadTo(sharedBytes, 'Design dup', { designId: delDesign.id })
    const boardDup = await uploadTo(sharedBytes, 'Board dup', { boardId: delBoard.id })
    expect((await call('a', 'DELETE', `/brands/${brand.id}/projects/${delProj.id}`)).status).toBe(204)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/designs/${delDesign.id}`)).status).toBe(204)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/boards/${delBoard.id}`)).status).toBe(204)
    const afterIds = await listIds()
    expect(afterIds).toContain(brandCopy.id)
    for (const gone of [projDup.id, designDup.id, boardDup.id]) expect(afterIds).not.toContain(gone)
  })

  it('rejects cross-brand and nonexistent scope IDs on asset writes, PATCH projectId, and design sourceBoardId', async () => {
    const siblingProject = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/projects`, { name: `Sib proj ${run}` })).json,
    )
    const siblingDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/designs`, { name: `Sib design ${run}` })).json,
    )
    const siblingBoard = BoardSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/boards`, { name: `Sib board ${run}` })).json,
    )
    const otherBoard = BoardSummary.parse(
      (await call('b', 'POST', `/brands/${otherBrand.id}/boards`, { name: `Other board ${run}` })).json,
    )
    const bytes = png(4, 4, `${run}-idor`)
    const hash = sha256(bytes)
    const brandAsset = await uploadTo(bytes, 'Idor test')

    for (const badOwner of [
      { projectId: siblingProject.id },
      { projectId: 'no-such-project' },
      { designId: siblingDesign.id },
      { designId: 'no-such-design' },
      { boardId: siblingBoard.id },
      { boardId: otherBoard.id },
    ]) {
      expect(
        (
          await call('a', 'POST', `/brands/${brand.id}/assets/uploads`, {
            sha256: hash,
            byteSize: bytes.length,
            contentType: 'image/png',
            ...badOwner,
          })
        ).status,
      ).toBe(400)
      expect(
        (await call('a', 'POST', `/brands/${brand.id}/assets`, { sha256: hash, name: 'Bad', ...badOwner })).status,
      ).toBe(400)
    }

    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/assets/${brandAsset.id}`, { projectId: siblingProject.id }))
        .status,
    ).toBe(400)
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/assets/${brandAsset.id}`, { projectId: 'no-such-project' }))
        .status,
    ).toBe(400)
    for (const sourceBoardId of [siblingBoard.id, otherBoard.id, 'no-such-board']) {
      expect((await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Bad src', sourceBoardId })).status).toBe(
        400,
      )
    }
  })
})
