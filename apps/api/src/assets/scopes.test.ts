// Scoped assets (Brand, Project, Draft): isolated listing, scope-aware dedup, 1-click promotion
// to Brand, and automatic rollover when a loose draft Design or Draft Board moves into a Project.
import { describe, expect, it } from 'vitest'

import { AssetSummary, BoardSummary, DesignSummary, ProjectSummary, UploadTicket } from '@dazbee/schema'

import { brand, call, otherBrand, run, sibling } from '../test-api.ts'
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
  if (ticket.asset) return ticket.asset
  if (ticket.upload) {
    const put = await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
    expect(put.ok).toBe(true)
  }
  const recRes = await call('a', 'POST', `/brands/${brand.id}/assets`, { sha256: hash, name, ...owner })
  expect(recRes.status).toBe(201)
  return AssetSummary.parse(recRes.json)
}

const listIds = async (query = '') =>
  AssetSummary.array()
    .parse((await call('a', 'GET', `/brands/${brand.id}/assets${query}`)).json)
    .map((a) => a.id)

describe('asset scopes', { timeout: 30_000 }, () => {
  it('isolates Brand, Project, and Draft listings, deduplicates per scope, promotes to Brand, and rolls drafts into Projects', async () => {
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
    const brandAsset = await recordScoped(png(6, 5, `${run}-brand`), 'Brand hero')
    const projAsset = await recordScoped(projBytes, 'Project ref', { projectId: project.id })
    // Same bytes dedup within same project, but create a distinct Brand-scoped row over the shared blob.
    expect((await recordScoped(projBytes, 'Project ref', { projectId: project.id })).id).toBe(projAsset.id)
    const sharedBrand = await recordScoped(projBytes, 'Shared brand copy')
    expect(sharedBrand.id).not.toBe(projAsset.id)
    expect(sharedBrand.projectId).toBeNull()

    const ddAsset = await recordScoped(png(8, 5, `${run}-dd`), 'Draft design shot', { designId: draftDesign.id })
    const dbAsset = await recordScoped(png(9, 5, `${run}-db`), 'Draft board shot', { boardId: draftBoard.id })
    expect(projAsset).toMatchObject({ projectId: project.id, designId: null, boardId: null })
    expect(ddAsset).toMatchObject({ projectId: null, designId: draftDesign.id, boardId: null })
    expect(dbAsset).toMatchObject({ projectId: null, designId: null, boardId: draftBoard.id })

    // Strict listing isolation
    const brandIds = await listIds()
    expect(brandIds).toEqual(expect.arrayContaining([brandAsset.id, sharedBrand.id]))
    for (const scoped of [projAsset.id, ddAsset.id, dbAsset.id]) expect(brandIds).not.toContain(scoped)
    expect(await listIds(`?scope=project&projectId=${project.id}`)).toEqual([projAsset.id])
    expect(await listIds(`?scope=draft&designId=${draftDesign.id}`)).toEqual([ddAsset.id])
    expect(await listIds(`?scope=draft&boardId=${draftBoard.id}`)).toEqual([dbAsset.id])

    // Moving loose drafts into Projects rolls their assets into Project scope
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/designs/${draftDesign.id}`, { projectId: project.id })).status,
    ).toBe(200)
    expect(await listIds(`?scope=project&projectId=${project.id}`)).toContain(ddAsset.id)
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/boards/${draftBoard.id}`, { projectId: project2.id })).status,
    ).toBe(200)
    expect(await listIds(`?scope=project&projectId=${project2.id}`)).toContain(dbAsset.id)

    // 1-click promote to Brand
    const promoteRes = await call('a', 'PATCH', `/brands/${brand.id}/assets/${ddAsset.id}`, { projectId: null })
    expect(promoteRes.status).toBe(200)
    expect(AssetSummary.parse(promoteRes.json)).toMatchObject({
      id: ddAsset.id,
      projectId: null,
      designId: null,
      boardId: null,
    })
    expect(await listIds()).toContain(ddAsset.id)
  })

  it('deletes project/design/board scoped assets cleanly without 23505 collision or Brand Library leak', async () => {
    const project = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: `Del proj ${run}` })).json,
    )
    const draftDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: `Del design ${run}` })).json,
    )
    const draftBoard = BoardSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/boards`, { name: `Del board ${run}` })).json,
    )

    const sharedBytes = png(5, 5, `${run}-del-shared`)
    const brandCopy = await recordScoped(sharedBytes, 'Brand original')
    const projDup = await recordScoped(sharedBytes, 'Proj dup', { projectId: project.id })
    const projOnly = await recordScoped(png(5, 6, `${run}-del-proj-only`), 'Proj only', { projectId: project.id })
    const designDup = await recordScoped(sharedBytes, 'Design dup', { designId: draftDesign.id })
    const designOnly = await recordScoped(png(6, 6, `${run}-del-design-only`), 'Design only', {
      designId: draftDesign.id,
    })
    const boardDup = await recordScoped(sharedBytes, 'Board dup', { boardId: draftBoard.id })
    const boardOnly = await recordScoped(png(7, 6, `${run}-del-board-only`), 'Board only', { boardId: draftBoard.id })

    // Deleting each parent succeeds (no 23505 unique collision on assets_brand_scope_sha256)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/projects/${project.id}`)).status).toBe(204)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/designs/${draftDesign.id}`)).status).toBe(204)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/boards/${draftBoard.id}`)).status).toBe(204)

    // Brand Library keeps its original asset and never receives leaked scoped assets
    const brandIds = await listIds()
    expect(brandIds).toContain(brandCopy.id)
    for (const deleted of [projDup.id, projOnly.id, designDup.id, designOnly.id, boardDup.id, boardOnly.id]) {
      expect(brandIds).not.toContain(deleted)
    }
  })

  it('rejects cross-brand and nonexistent scope IDs on asset writes and designs.sourceBoardId', async () => {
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
    const brandAsset = await recordScoped(bytes, 'Idor test')

    // Upload tickets reject sibling-brand and nonexistent scope owners
    for (const badOwner of [
      { projectId: siblingProject.id },
      { projectId: 'no-such-project' },
      { designId: siblingDesign.id },
      { designId: 'no-such-design' },
      { boardId: siblingBoard.id },
      { boardId: otherBoard.id },
    ]) {
      const ticketRes = await call('a', 'POST', `/brands/${brand.id}/assets/uploads`, {
        sha256: hash,
        byteSize: bytes.length,
        contentType: 'image/png',
        ...badOwner,
      })
      expect(ticketRes.status).toBe(400)

      const recordRes = await call('a', 'POST', `/brands/${brand.id}/assets`, {
        sha256: hash,
        name: 'Bad',
        ...badOwner,
      })
      expect(recordRes.status).toBe(400)
    }

    // PATCH /assets/:id rejects promoting into another brand's or missing project
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/assets/${brandAsset.id}`, { projectId: siblingProject.id }))
        .status,
    ).toBe(400)
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/assets/${brandAsset.id}`, { projectId: 'no-such-project' }))
        .status,
    ).toBe(400)

    // POST /designs rejects cross-brand and nonexistent sourceBoardId
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Bad src', sourceBoardId: siblingBoard.id }))
        .status,
    ).toBe(400)
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Bad src 2', sourceBoardId: otherBoard.id }))
        .status,
    ).toBe(400)
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Bad src 3', sourceBoardId: 'no-such-board' }))
        .status,
    ).toBe(400)
  })
})
