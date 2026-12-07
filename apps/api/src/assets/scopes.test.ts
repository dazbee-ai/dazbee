// Scoped assets (Brand, Project, Draft): isolated listing, scope-aware dedup, 1-click promotion
// to Brand, and automatic rollover when a loose draft Design or Draft Board moves into a Project.
import { describe, expect, it } from 'vitest'

import { AssetSummary, BoardSummary, DesignSummary, ProjectSummary, UploadTicket } from '@dazbee/schema'

import { brand, call, run } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'

async function recordScoped(
  bytes: Uint8Array,
  name: string,
  owner: { projectId?: string; designId?: string; boardId?: string } = {},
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
  if (ticket.asset) return { asset: ticket.asset, uploaded: false }
  if (ticket.upload) {
    const put = await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
    expect(put.ok).toBe(true)
  }
  const recRes = await call('a', 'POST', `/brands/${brand.id}/assets`, { sha256: hash, name, ...owner })
  expect(recRes.status).toBe(201)
  return { asset: AssetSummary.parse(recRes.json), uploaded: Boolean(ticket.upload) }
}

describe('asset scopes', { timeout: 30_000 }, () => {
  it('isolates Brand, Project, and Draft listings, promotes to Brand, and rolls draft assets into Projects', async () => {
    const project = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Scope proj ${run}` })).json,
    )
    const draftDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: `Scope draft ${run}` })).json,
    )
    const draftBoard = BoardSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/boards`, { name: `Scope board ${run}` })).json,
    )

    const brandBytes = png(6, 5, `${run}-brand`)
    const projBytes = png(7, 5, `${run}-proj`)
    const draftDesignBytes = png(8, 5, `${run}-dd`)
    const draftBoardBytes = png(9, 5, `${run}-db`)

    const { asset: brandAsset } = await recordScoped(brandBytes, 'Brand hero')
    const { asset: projAsset } = await recordScoped(projBytes, 'Project ref', { projectId: project.id })
    // Same bytes uploaded again in the SAME project dedups cleanly.
    const projAgain = await recordScoped(projBytes, 'Project ref', { projectId: project.id })
    expect(projAgain.asset.id).toBe(projAsset.id)
    // Same bytes uploaded into Brand creates a separate Brand-scoped row over the shared blob.
    const { asset: sharedBrand } = await recordScoped(projBytes, 'Shared brand copy')
    expect(sharedBrand.id).not.toBe(projAsset.id)
    expect(sharedBrand.projectId).toBeNull()

    const { asset: ddAsset } = await recordScoped(draftDesignBytes, 'Draft design shot', { designId: draftDesign.id })
    const { asset: dbAsset } = await recordScoped(draftBoardBytes, 'Draft board shot', { boardId: draftBoard.id })

    expect(projAsset).toMatchObject({ projectId: project.id, designId: null, boardId: null })
    expect(ddAsset).toMatchObject({ projectId: null, designId: draftDesign.id, boardId: null })
    expect(dbAsset).toMatchObject({ projectId: null, designId: null, boardId: draftBoard.id })

    // Default Brand scope contains Brand assets only (never Project or Draft uploads).
    const brandIds = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets`)).json)
      .map((a) => a.id)
    expect(brandIds).toContain(brandAsset.id)
    expect(brandIds).toContain(sharedBrand.id)
    expect(brandIds).not.toContain(projAsset.id)
    expect(brandIds).not.toContain(ddAsset.id)
    expect(brandIds).not.toContain(dbAsset.id)

    // Project scope returns only Project assets.
    const projIds = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets?scope=project&projectId=${project.id}`)).json)
      .map((a) => a.id)
    expect(projIds).toEqual([projAsset.id])

    // Draft design & draft board scopes return only their own assets.
    const ddIds = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets?scope=draft&designId=${draftDesign.id}`)).json)
      .map((a) => a.id)
    expect(ddIds).toEqual([ddAsset.id])
    const dbIds = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets?scope=draft&boardId=${draftBoard.id}`)).json)
      .map((a) => a.id)
    expect(dbIds).toEqual([dbAsset.id])

    // Moving the loose Draft Design into the Project rolls its draft assets into Project scope!
    const moveDesign = await call('a', 'PATCH', `/brands/${brand.id}/designs/${draftDesign.id}`, {
      projectId: project.id,
    })
    expect(moveDesign.status).toBe(200)
    const afterDesignRoll = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets?scope=project&projectId=${project.id}`)).json)
      .map((a) => a.id)
    expect(afterDesignRoll).toContain(ddAsset.id)

    // Moving the loose Draft Board into a second Project rolls its draft assets into that Project!
    const project2 = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Scope proj2 ${run}` })).json,
    )
    const moveBoard = await call('a', 'PATCH', `/brands/${brand.id}/boards/${draftBoard.id}`, {
      projectId: project2.id,
    })
    expect(moveBoard.status).toBe(200)
    const afterBoardRoll = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets?scope=project&projectId=${project2.id}`)).json)
      .map((a) => a.id)
    expect(afterBoardRoll).toContain(dbAsset.id)

    // 1-click "Save to Brand" promotes a Project asset into Brand scope.
    const promoteRes = await call('a', 'PATCH', `/brands/${brand.id}/assets/${ddAsset.id}`, { projectId: null })
    expect(promoteRes.status).toBe(200)
    const promoted = AssetSummary.parse(promoteRes.json)
    expect(promoted).toMatchObject({ id: ddAsset.id, projectId: null, designId: null, boardId: null })

    const brandIdsAfter = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${brand.id}/assets`)).json)
      .map((a) => a.id)
    expect(brandIdsAfter).toContain(ddAsset.id)
  })
})
