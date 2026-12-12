// Asset folders API tests: nested creation up to depth 4, project subfolders, sibling uniqueness,
// cycle/depth guards on move, safe deletion reparenting assets & child folders, and folder filtering.
import { describe, expect, it } from 'vitest'

import {
  AssetFolderSummary,
  AssetFolderTree,
  AssetSummary,
  ProjectSummary,
  UploadTicket,
} from '@dazbee/schema'

import { brand, call, run } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'

async function uploadTo(
  bytes: Uint8Array,
  name: string,
  owner: { projectId?: string; folderId?: string } = {},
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

describe('asset folders', { timeout: 30_000 }, () => {
  it('supports nested folders up to depth 4, enforces sibling uniqueness, blocks cycles, and safely reparents on delete', async () => {
    // 1. Create a 4-level folder chain under Brand root
    const l1Res = await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Shoot ${run}` })
    expect(l1Res.status).toBe(201)
    const l1 = AssetFolderSummary.parse(l1Res.json)

    // Duplicate sibling name (case-insensitive) is rejected with 409
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `shoot ${run}` })).status,
    ).toBe(409)

    const l2 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Raw', parentId: l1.id })).json,
    )
    const l3 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Selects', parentId: l2.id })).json,
    )
    const l4 = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Final', parentId: l3.id })).json,
    )
    // Depth 5 is rejected
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: 'Too deep', parentId: l4.id })).status,
    ).toBe(400)

    // 2. Upload assets into root and l2, verify filesystem folderId filtering
    const rootAsset = await uploadTo(png(6, 6, `${run}-f-root`), 'Root shot')
    const nestedAsset = await uploadTo(png(7, 6, `${run}-f-l2`), 'Nested shot', { folderId: l2.id })
    expect(nestedAsset.folderId).toBe(l2.id)
    expect(nestedAsset.projectId).toBeNull()

    const rootIds = (await listAssetsBy('?scope=brand&folderId=root')).map((a) => a.id)
    expect(rootIds).toContain(rootAsset.id)
    expect(rootIds).not.toContain(nestedAsset.id)

    const l2Ids = (await listAssetsBy(`?scope=brand&folderId=${l2.id}`)).map((a) => a.id)
    expect(l2Ids).toEqual([nestedAsset.id])

    // 3. Cycle check and depth check on PATCH move
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${l1.id}`, { parentId: l3.id })).status,
    ).toBe(400)
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${l2.id}`, { parentId: l2.id })).status,
    ).toBe(400)

    // 4. Folder tree reports counts and ancestor fallback previews
    const tree = AssetFolderTree.parse((await call('a', 'GET', `/brands/${brand.id}/asset-folders`)).json)
    const l1Entry = tree.folders.find((f) => f.id === l1.id)
    expect(l1Entry?.subfolderCount).toBe(1)
    expect(l1Entry?.previewAssetIds).toContain(nestedAsset.id)

    // 5. Deleting l2 safely moves nestedAsset AND child folder l3 up to l1
    expect((await call('a', 'DELETE', `/brands/${brand.id}/asset-folders/${l2.id}`)).status).toBe(204)
    expect((await listAssetsBy(`?scope=brand&folderId=${l1.id}`)).map((a) => a.id)).toContain(nestedAsset.id)
    const afterDel = AssetFolderTree.parse((await call('a', 'GET', `/brands/${brand.id}/asset-folders`)).json)
    expect(afterDel.folders.find((f) => f.id === l2.id)).toBeUndefined()
    expect(afterDel.folders.find((f) => f.id === l3.id)?.parentId).toBe(l1.id)
  })

  it('supports project subfolders and moving assets & folders between Brand and Projects', async () => {
    const project = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Folder proj ${run}` })).json,
    )

    // Create subfolder inside project auto-folder
    const projFolderRes = await call('a', 'POST', `/brands/${brand.id}/asset-folders`, {
      name: `Hero ${run}`,
      projectId: project.id,
    })
    expect(projFolderRes.status).toBe(201)
    const projFolder = AssetFolderSummary.parse(projFolderRes.json)
    expect(projFolder.projectId).toBe(project.id)

    // Uploading with just folderId inherits projectId automatically
    const heroAsset = await uploadTo(png(8, 7, `${run}-proj-hero`), 'Hero can', { folderId: projFolder.id })
    expect(heroAsset.projectId).toBe(project.id)
    expect(heroAsset.folderId).toBe(projFolder.id)

    expect(
      (await listAssetsBy(`?scope=project&projectId=${project.id}&folderId=${projFolder.id}`)).map((a) => a.id),
    ).toEqual([heroAsset.id])
    expect(
      (await listAssetsBy(`?scope=project&projectId=${project.id}&folderId=root`)).map((a) => a.id),
    ).not.toContain(heroAsset.id)

    // Move asset from project subfolder into a Brand folder
    const brandFolder = AssetFolderSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/asset-folders`, { name: `Reusable ${run}` })).json,
    )
    const movedRes = await call('a', 'PATCH', `/brands/${brand.id}/assets/${heroAsset.id}`, {
      folderId: brandFolder.id,
    })
    expect(movedRes.status).toBe(200)
    expect(AssetSummary.parse(movedRes.json)).toMatchObject({
      id: heroAsset.id,
      projectId: null,
      folderId: brandFolder.id,
    })

    // Move entire project folder (with another asset inside) into Brand root
    const secondAsset = await uploadTo(png(9, 7, `${run}-proj-second`), 'Second can', { folderId: projFolder.id })
    const moveFolderRes = await call('a', 'PATCH', `/brands/${brand.id}/asset-folders/${projFolder.id}`, {
      projectId: null,
      parentId: null,
    })
    expect(moveFolderRes.status).toBe(200)
    expect(AssetFolderSummary.parse(moveFolderRes.json).projectId).toBeNull()
    expect((await listAssetsBy(`?scope=brand&folderId=${projFolder.id}`)).map((a) => a.id)).toContain(secondAsset.id)
  })
})
