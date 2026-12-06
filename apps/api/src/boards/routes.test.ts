// Board routes, 1-board-per-project enforcement, Make editable promotion, and unified Recents.
import { describe, expect, it } from 'vitest'

import { appendBoardRows, loadBoardRows } from '@dazbee/db'
import { storedBoard } from '@dazbee/doc/board-sync'
import {
  BoardSummary,
  DesignSummary,
  MakeEditableResult,
  OpenedBoard,
  ProjectSummary,
  RecentItem,
  SyncToken,
} from '@dazbee/schema'
import { verifyBoardSyncToken, verifySyncToken } from '@dazbee/sync-token'

import { brand, call, db, syncSecret } from '../test-api.ts'
import { storedDesign } from '../workspace/designs.ts'

describe('boards and make-editable', () => {
  it('enforces one board per project, promotes takes to designs, and lists unified recents', async () => {
    const project = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: 'Summer Cold Brew' })).json,
    )

    // Create the project's single Board.
    const boardRes = await call('a', 'POST', `/brands/${brand.id}/boards`, {
      name: 'Exploration',
      projectId: project.id,
      content: {
        sections: { sec_1: { title: 'Minimal', x: -32, y: -64, width: 2264, height: 2040, order: 'a0' } },
        pictures: {
          take_1: {
            name: 'Glass Skin Feed',
            x: 0,
            y: 0,
            width: 1080,
            height: 1350,
            order: 'a0',
            sectionId: 'sec_1',
            assetId: 'asset_feed',
            ai: { state: 'ready', versions: [] },
          },
          take_2: {
            name: 'Glass Skin Story',
            x: 1120,
            y: 0,
            width: 1080,
            height: 1920,
            order: 'a1',
            sectionId: 'sec_1',
            assetId: 'asset_story',
            ai: { state: 'ready', versions: [] },
          },
          take_wait: {
            name: 'Pending Take',
            x: 2240,
            y: 0,
            width: 1080,
            height: 1080,
            order: 'a2',
            ai: { state: 'waiting', versions: [] },
          },
        },
        notes: {},
        connectors: {},
        comments: {},
      },
    })
    expect(boardRes.status).toBe(201)
    const board = OpenedBoard.parse(boardRes.json)
    expect(board.pictureCount).toBe(3)
    expect(board.sectionCount).toBe(1)
    expect(board.previewAssetIds).toEqual(['asset_feed', 'asset_story'])

    // Creating a second Board on the same Project is refused with 409.
    const second = await call('a', 'POST', `/brands/${brand.id}/boards`, {
      name: 'Duplicate board',
      projectId: project.id,
    })
    expect(second.status).toBe(409)

    // Creating a loose Draft Board succeeds, and attempting to move it into a Project that already has one returns 409.
    const draftBoard = OpenedBoard.parse(
      (await call('a', 'POST', `/brands/${brand.id}/boards`, { name: 'Loose Draft Board' })).json,
    )
    expect(draftBoard.projectId).toBeNull()
    expect(
      (await call('a', 'PATCH', `/brands/${brand.id}/boards/${draftBoard.id}`, { projectId: project.id })).status,
    ).toBe(409)

    // Make editable refuses a take with no picture yet.
    const badMake = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/make-editable`, {
      takeIds: ['take_wait'],
    })
    expect(badMake.status).toBe(400)

    // Make editable on a 2-size batch creates 1 new Design in the same Project with 2 frames and stamps designId on both takes.
    const promotedRes = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/make-editable`, {
      takeIds: ['take_1', 'take_2'],
      name: 'Glass Skin Minimal',
    })
    expect(promotedRes.status).toBe(201)
    const promoted = MakeEditableResult.parse(promotedRes.json)
    expect(promoted.design.name).toBe('Glass Skin Minimal')
    expect(promoted.design.projectId).toBe(project.id)
    expect(promoted.design.sourceBoardId).toBe(board.id)
    expect(promoted.design.sourceTakeId).toBe('take_1')
    expect(promoted.board.content.pictures.take_1?.ai?.designId).toBe(promoted.design.id)
    expect(promoted.board.content.pictures.take_2?.ai?.designId).toBe(promoted.design.id)

    // The newly stored Design has both frames on Page 1 with their picture layers linked.
    const doc = await storedDesign(db, promoted.design.id)
    expect(doc).not.toBeNull()
    expect(Object.keys(doc?.frames ?? {})).toHaveLength(2)
    expect(Object.keys(doc?.nodes ?? {})).toHaveLength(2)

    // Designs filter by projectId vs drafts=true.
    const draftDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Loose Scratch' })).json,
    )
    const projectDesigns = DesignSummary.array().parse(
      (await call('a', 'GET', `/brands/${brand.id}/designs?projectId=${project.id}`)).json,
    )
    expect(projectDesigns.map((d) => d.id)).toEqual([promoted.design.id])
    const draftDesigns = DesignSummary.array().parse(
      (await call('a', 'GET', `/brands/${brand.id}/designs?drafts=true`)).json,
    )
    expect(draftDesigns.some((d) => d.id === draftDesign.id)).toBe(true)
    expect(draftDesigns.some((d) => d.id === promoted.design.id)).toBe(false)

    // Moving the loose Draft Design into the Project works via PATCH.
    const moved = DesignSummary.parse(
      (await call('a', 'PATCH', `/brands/${brand.id}/designs/${draftDesign.id}`, { projectId: project.id })).json,
    )
    expect(moved.projectId).toBe(project.id)

    // Unified Recents returns both Boards and Designs, filterable by kind and projectId.
    const allRecents = RecentItem.array().parse(
      (await call('a', 'GET', `/brands/${brand.id}/recents?projectId=${project.id}`)).json,
    )
    expect(allRecents.some((r) => r.kind === 'board' && r.item.id === board.id)).toBe(true)
    expect(allRecents.some((r) => r.kind === 'design' && r.item.id === promoted.design.id)).toBe(true)

    const onlyBoards = RecentItem.array().parse(
      (await call('a', 'GET', `/brands/${brand.id}/recents?kind=boards&projectId=${project.id}`)).json,
    )
    expect(onlyBoards).toHaveLength(1)
    expect(onlyBoards[0]?.kind).toBe('board')
    expect(BoardSummary.parse(onlyBoards[0]?.item).id).toBe(board.id)

    // Snapshot a Frame from an editable Design back onto the Board as a flat Take, into a new named section.
    const snapshotRes = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/snapshot`, {
      designId: draftDesign.id,
      frameId: 'f1',
      name: 'Edited snapshot',
      sectionTitle: 'Snapshots',
    })
    expect(snapshotRes.status).toBe(201)
    const snap = snapshotRes.json as { takeId: string; assetId: string; board: unknown }
    const snappedBoard = OpenedBoard.parse(snap.board)
    expect(snappedBoard.content.pictures[snap.takeId]?.assetId).toBe(snap.assetId)
    expect(snappedBoard.content.pictures[snap.takeId]?.name).toBe('Edited snapshot')
    expect(snappedBoard.content.pictures[snap.takeId]?.ai?.designId).toBe(draftDesign.id)
    const snapSectionId = snappedBoard.content.pictures[snap.takeId]?.sectionId
    expect(snapSectionId).toBeTruthy()
    expect(snapSectionId && snappedBoard.content.sections[snapSectionId]?.title).toBe('Snapshots')

    // Snapshotting the exact same unchanged frame a second time reuses the brand asset (201, never 500) and places into the target section.
    const snapshotRes2 = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/snapshot`, {
      designId: draftDesign.id,
      frameId: 'f1',
      name: 'Edited snapshot 2',
      sectionId: snapSectionId,
    })
    expect(snapshotRes2.status).toBe(201)
    const snap2 = snapshotRes2.json as { takeId: string; assetId: string; board: unknown }
    expect(snap2.assetId).toBe(snap.assetId)
    const snappedBoard2 = OpenedBoard.parse(snap2.board)
    expect(snappedBoard2.content.pictures[snap2.takeId]?.sectionId).toBe(snapSectionId)

    // Update replaces the picture on the take the design last put on the board, in its place, from the cover frame.
    const pictureCount = Object.keys(snappedBoard2.content.pictures).length
    const updateRes = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/snapshot`, {
      designId: draftDesign.id,
      update: true,
      sectionTitle: 'Snapshots',
    })
    expect(updateRes.status).toBe(201)
    const updated = updateRes.json as { takeId: string; assetId: string; board: unknown }
    expect(updated.takeId).toBe(snap2.takeId)
    const updatedBoard = OpenedBoard.parse(updated.board)
    expect(Object.keys(updatedBoard.content.pictures)).toHaveLength(pictureCount)
    const updatedTake = updatedBoard.content.pictures[snap2.takeId]
    const before = snappedBoard2.content.pictures[snap2.takeId]
    expect(updatedTake).toMatchObject({
      x: before?.x,
      y: before?.y,
      sectionId: snapSectionId,
      assetId: updated.assetId,
      name: 'Edited snapshot 2',
      ai: { snapshotOf: draftDesign.id },
    })

    // Update for a design with no snapshot on the board lands a new take in a new section.
    const freshDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Fresh Scratch' })).json,
    )
    const freshRes = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/snapshot`, {
      designId: freshDesign.id,
      update: true,
      sectionTitle: 'Fresh snapshots',
    })
    expect(freshRes.status).toBe(201)
    const fresh = freshRes.json as { takeId: string; board: unknown }
    const freshBoard = OpenedBoard.parse(fresh.board)
    expect(Object.keys(freshBoard.content.pictures)).toHaveLength(pictureCount + 1)
    const freshSection = freshBoard.content.pictures[fresh.takeId]?.sectionId
    expect(freshSection && freshBoard.content.sections[freshSection]?.title).toBe('Fresh snapshots')
    await call('a', 'DELETE', `/brands/${brand.id}/designs/${freshDesign.id}`)

    // Board sync-token is scoped strictly to the Board (passes verifyBoardSyncToken, fails design verifySyncToken).
    const syncRes = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/sync-token`, {})
    expect(syncRes.status).toBe(200)
    const tok = SyncToken.parse(syncRes.json)
    expect(verifyBoardSyncToken(syncSecret, tok.token, board.id)).toMatchObject({
      ok: true,
      payload: { boardId: board.id },
    })
    expect(verifySyncToken(syncSecret, tok.token, board.id).ok).toBe(false)

    // Stale expectedUpdatedAt on PATCH /boards/:boardId returns 409 Conflict.
    const stalePatch = await call('a', 'PATCH', `/brands/${brand.id}/boards/${board.id}`, {
      name: 'Stale rename',
      expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    })
    expect(stalePatch.status).toBe(409)

    // Clean up.
    await call('a', 'DELETE', `/brands/${brand.id}/designs/${promoted.design.id}`)
    await call('a', 'DELETE', `/brands/${brand.id}/designs/${draftDesign.id}`)
    await call('a', 'DELETE', `/brands/${brand.id}/boards/${board.id}`)
    await call('a', 'DELETE', `/brands/${brand.id}/boards/${draftBoard.id}`)
    await call('a', 'DELETE', `/brands/${brand.id}/projects/${project.id}`)
  })

  it('keeps the edits open tabs made when Make editable and a whole-board save change the board', async () => {
    const take = { name: 'Feed', x: 0, y: 0, width: 1080, height: 1080, order: 'a0' }
    const board = OpenedBoard.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/boards`, {
          name: 'Live board',
          content: { pictures: { take_1: { ...take, assetId: 'asset_feed' } } },
        })
      ).json,
    )
    // A tab's note, stored by the sync server and not folded yet.
    const member = { userId: 'u-tab', workspaceId: brand.workspaceId }
    const note = { x: 0, y: 1200, width: 200, height: 120, order: 'a0', text: 'Keep me' }
    const changes = [{ op: 'create' as const, part: 'note' as const, id: 'note_1', record: note }]
    const entry = {
      entry: 1,
      kind: 'accepted' as const,
      member,
      changeSet: { seq: 1, author: 1, changeSetId: 1, changes },
      bytes: 100,
    }
    expect(await appendBoardRows(db, board.id, [entry], 0)).toBe('stored')
    const syncId = (await loadBoardRows(db, board.id))?.saved.syncId

    const promoted = await call('a', 'POST', `/brands/${brand.id}/boards/${board.id}/make-editable`, {
      takeIds: ['take_1'],
    })
    expect(promoted.status).toBe(201)
    const { design } = MakeEditableResult.parse(promoted.json)

    // A whole-board save that changes only the take keeps the note too: it writes the difference.
    const saved = await call('a', 'PATCH', `/brands/${brand.id}/boards/${board.id}`, {
      content: {
        pictures: {
          take_1: {
            ...take,
            assetId: 'asset_feed',
            name: 'Renamed',
            ai: { state: 'ready', versions: [], designId: design.id },
          },
        },
        notes: { note_1: note },
      },
    })
    expect(saved.status).toBe(200)

    const rows = await loadBoardRows(db, board.id)
    if (!rows) throw new Error('the board has no sync rows')
    const content = storedBoard(rows).content
    expect(content.notes.note_1?.text).toBe('Keep me')
    expect(content.pictures.take_1).toMatchObject({ ai: { designId: design.id }, name: 'Renamed' })
    expect(rows.journal.map((e) => e.entry)).toEqual([1, 2, 3])
    // The tabs' resume keeps working: the sync id and the folded state are the same.
    expect(rows.saved.syncId).toBe(syncId)
    expect(OpenedBoard.parse(saved.json).content.notes.note_1?.text).toBe('Keep me')

    await call('a', 'DELETE', `/brands/${brand.id}/designs/${design.id}`)
    await call('a', 'DELETE', `/brands/${brand.id}/boards/${board.id}`)
  })
})
