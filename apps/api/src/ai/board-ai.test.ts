// Board AI flow routes (ADR-0026): round, refine, resize, try-again, live BoardAi polling,
// marking arrived Takes written into Board JSONB content, and Make editable → Layering on the promoted Design.
import { describe, expect, it } from 'vitest'

import { ROUND_CALL } from '@dazbee/ai'
import { appendBoardRows, loadBoardRows, newId } from '@dazbee/db'
import {
  AiJobStarted,
  AiRefineView,
  BoardAi,
  BoardWorking,
  MakeEditableResult,
  MyAiJob,
  OpenedBoard,
  REFINE_CALL,
} from '@dazbee/schema'

import { db, requestOf } from '../test-api.ts'
import { storedDesign } from '../workspace/designs.ts'
import { addPicture, addTeam, aiApp, ask, endJob, madePicture, makeCall } from './test-ai-api.ts'

describe('board AI flow and make-editable layering', () => {
  it('runs round, writes arrived take, refines with version history, resizes, and starts layering after make-editable', async () => {
    const team = await addTeam()
    const takeIds = ['t1', 't2', 't3', 't4'] as const

    // Create a Board holding 4 waiting Takes in a section.
    const boardRes = await ask(team, team.editor, 'POST', '/boards', {
      name: 'Summer Moodboard',
      content: {
        sections: { sec_1: { title: 'Round 1', x: -32, y: -64, width: 4496, height: 1200, order: 'a0' } },
        pictures: Object.fromEntries(
          takeIds.map((id, i) => [
            id,
            {
              name: `Take ${i + 1}`,
              x: i * 1120,
              y: 0,
              width: 1080,
              height: 1080,
              order: `a${i}`,
              sectionId: 'sec_1',
              ai: { state: 'waiting', versions: [] },
            },
          ]),
        ),
        notes: {},
        connectors: {},
        comments: {},
      },
    })
    expect(boardRes.status).toBe(201)
    const board = OpenedBoard.parse(boardRes.json)

    // Reviewers are refused Board AI routes.
    expect((await ask(team, team.reviewer, 'GET', `/boards/${board.id}/ai`)).status).toBe(403)

    // Start a round on the Board.
    const startedRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec_1',
      takeIds: [...takeIds],
      words: 'Harbour Coffee summer iced latte campaign',
      pictures: [team.picture],
      size: { width: 1080, height: 1080 },
      mode: 'fast',
    })
    expect(startedRes.status).toBe(201)
    const started = AiJobStarted.parse(startedRes.json)
    expect(started.briefId).toBeTruthy()

    // Working boards list and /me/ai/jobs both report the running Board job.
    const working = BoardWorking.array().parse((await ask(team, team.editor, 'GET', '/ai/boards')).json)
    expect(working).toEqual([{ boardId: board.id, work: 'running' }])

    const myJobs = MyAiJob.array().parse((await requestOf(aiApp, team.editor, 'GET', '/me/ai/jobs')).json)
    expect(myJobs).toContainEqual(
      expect.objectContaining({
        id: started.job,
        kind: 'round',
        boardId: board.id,
        boardName: 'Summer Moodboard',
        designId: null,
      }),
    )

    // Worker completes draft 0 (`t1`), fails draft 1 (`t2`), and finishes the round.
    const draftAsset = await addPicture(team)
    await makeCall(started.job, ROUND_CALL.draft(0), { output: madePicture(team, draftAsset) })
    await makeCall(started.job, ROUND_CALL.draft(1), { output: 'failed' })
    await endJob(started.job, 'done')

    // A tab adds a note, which the sync server stores in the journal and has not folded yet.
    const before = await loadBoardRows(db, board.id)
    if (!before) throw new Error('the board has no sync rows')
    const note = { x: 0, y: 1200, width: 200, height: 120, order: 'a0', text: 'Keep me' }
    const noteEntry = {
      entry: before.lastEntry + 1,
      kind: 'accepted' as const,
      member: { userId: team.editor, workspaceId: team.workspace },
      changeSet: {
        seq: before.saved.seq + 1,
        author: 1,
        changeSetId: 1,
        changes: [{ op: 'create' as const, part: 'note' as const, id: 'note_1', record: note }],
      },
      bytes: 100,
    }
    expect(await appendBoardRows(db, board.id, [noteEntry], before.lastEntry)).toBe('stored')

    // Mark t1 written: atomically marks AI take arrived and updates Board JSONB take to ready + assetId.
    const written = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/takes/t1/written`, {
      jobId: started.job,
      callIndex: ROUND_CALL.draft(0),
    })
    expect(written.status).toBe(204)

    const afterRound = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterRound.content.pictures.t1?.ai?.state).toBe('ready')
    expect(afterRound.content.pictures.t1?.assetId).toBe(draftAsset)
    expect(afterRound.content.notes.note_1?.text).toBe('Keep me')

    // Board AI view shows t1 arrived and t2 failed.
    const aiState = BoardAi.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}/ai`)).json)
    expect(aiState.takes.find((t) => t.takeId === 't1')?.state).toBe('arrived')
    expect(aiState.takes.find((t) => t.takeId === 't2')?.state).toBe('failed')

    // Try again on failed take t2 queues a retry job.
    const retryRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'try-again',
      takeId: 't2',
    })
    expect(retryRes.status).toBe(201)

    // Refine arrived take t1, finish worker calls, mark written, and verify version history.
    const refineStart = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'refine',
      takeId: 't1',
      pictureAssetId: draftAsset,
      message: 'Make the lighting warmer',
      size: { width: 1080, height: 1080 },
    })
    expect(refineStart.status).toBe(201)
    const refineJob = AiJobStarted.parse(refineStart.json).job

    const refinedAsset = await addPicture(team)
    await makeCall(refineJob, REFINE_CALL.plan, {
      fn: 'refine-plan',
      output: {
        kind: 'text',
        text: 'Warmed lighting',
        json: { summary: 'Warmed lighting', instruction: 'Warm golden light', pinned_only: false },
      },
    })
    await makeCall(refineJob, REFINE_CALL.edit, { fn: 'refine-edit', output: madePicture(team, refinedAsset) })
    await endJob(refineJob, 'done')

    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/takes/t1/written`, {
          jobId: refineJob,
          callIndex: REFINE_CALL.edit,
        })
      ).status,
    ).toBe(204)

    const afterRefine = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterRefine.content.pictures.t1?.assetId).toBe(refinedAsset)
    expect(afterRefine.content.pictures.t1?.ai?.versions).toHaveLength(2)
    expect(afterRefine.content.pictures.t1?.ai?.versions[0]?.assetId).toBe(draftAsset)
    expect(afterRefine.content.pictures.t1?.ai?.versions[1]?.assetId).toBe(refinedAsset)
    expect(afterRefine.content.pictures.t1?.ai?.versions[1]?.message).toBe('Warmed lighting')

    const refines = AiRefineView.array().parse(
      (await ask(team, team.editor, 'GET', `/boards/${board.id}/ai/takes/t1/refines`)).json,
    )
    expect(refines).toHaveLength(1)
    expect(refines[0]?.resultAssetId).toBe(refinedAsset)
    expect(refines[0]?.summary).toBe('Warmed lighting')

    // Start Other sizes (`resize`) from t1 into a new Take.
    const resizeTakeId = `size-${newId()}`
    const resizeRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'resize',
      takeId: 't1',
      pictureAssetId: refinedAsset,
      sectionId: 'sec_sizes',
      sizes: [{ takeId: resizeTakeId, width: 1080, height: 1920 }],
    })
    expect(resizeRes.status).toBe(201)

    // Promote refined take t1 via Make editable, then immediately start Layering on the new Design.
    const promotedRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/make-editable`, {
      takeIds: ['t1'],
      name: 'Iced Latte Hero',
    })
    expect(promotedRes.status).toBe(201)
    const promoted = MakeEditableResult.parse(promotedRes.json)
    const doc = await storedDesign(db, promoted.design.id)
    expect(doc).not.toBeNull()
    const [frameId] = Object.keys(doc?.frames ?? {})
    expect(frameId).toBeTruthy()

    const layeringRes = await ask(team, team.editor, 'POST', '/ai/jobs', {
      kind: 'layering',
      designId: promoted.design.id,
      frames: [{ frameId, pictureAssetId: refinedAsset }],
    })
    expect(layeringRes.status).toBe(201)
    expect(AiJobStarted.parse(layeringRes.json).job).toBeTruthy()
  })

  it('auto-seeds waiting takes and section when starting a round on a blank board (Home prompt flow)', async () => {
    const team = await addTeam()
    const blankRes = await ask(team, team.editor, 'POST', '/boards', { name: 'Quick Home Board' })
    expect(blankRes.status).toBe(201)
    const blank = OpenedBoard.parse(blankRes.json)
    expect(blank.pictureCount).toBe(0)

    const takeIds = ['h1', 'h2', 'h3', 'h4']
    const startedRes = await ask(team, team.editor, 'POST', `/boards/${blank.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec_home',
      takeIds,
      words: 'Bold oat milk espresso launch',
      pictures: [team.picture],
      size: { width: 1080, height: 1350 },
      mode: 'fast',
    })
    expect(startedRes.status).toBe(201)
    const started = AiJobStarted.parse(startedRes.json)

    const seeded = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${blank.id}`)).json)
    expect(seeded.sectionCount).toBe(1)
    expect(seeded.pictureCount).toBe(4)
    expect(seeded.content.pictures.h1?.ai?.state).toBe('waiting')

    const arrivedAsset = await addPicture(team)
    await makeCall(started.job, ROUND_CALL.draft(0), { output: madePicture(team, arrivedAsset) })
    await endJob(started.job, 'done')

    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${blank.id}/ai/takes/h1/written`, {
          jobId: started.job,
          callIndex: ROUND_CALL.draft(0),
        })
      ).status,
    ).toBe(204)

    const after = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${blank.id}`)).json)
    expect(after.content.pictures.h1?.ai?.state).toBe('ready')
    expect(after.content.pictures.h1?.assetId).toBe(arrivedAsset)
  })

  it('supports board page placement, cancelling an active job, and refining/resizing a non-AI snapshot take', async () => {
    const team = await addTeam()
    const snapAsset = await addPicture(team)
    const boardRes = await ask(team, team.editor, 'POST', '/boards', {
      name: 'Multi-page Board',
      content: {
        pages: {
          p1: { name: 'Page 1', order: 'a0' },
          p2: { name: 'Page 2', order: 'a1' },
        },
        sections: {},
        pictures: {
          snap_1: {
            name: 'Snapshot Take',
            x: 0,
            y: 0,
            width: 1080,
            height: 1080,
            order: 'a0',
            pageId: 'p2',
            assetId: snapAsset,
          },
        },
        notes: {},
        connectors: {},
        comments: {},
      },
    })
    expect(boardRes.status).toBe(201)
    const board = OpenedBoard.parse(boardRes.json)

    // Start a round explicitly on page p2, then cancel it via POST /ai/jobs/:jobId/cancel.
    const roundRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      pageId: 'p2',
      sectionId: 'sec_p2',
      takeIds: ['p2_t1', 'p2_t2', 'p2_t3', 'p2_t4'],
      words: 'Second page exploration',
      pictures: [team.picture],
      size: { width: 1080, height: 1080 },
      mode: 'fast',
    })
    expect(roundRes.status).toBe(201)
    const roundJob = AiJobStarted.parse(roundRes.json).job
    const seeded = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(seeded.content.sections.sec_p2?.pageId).toBe('p2')
    expect(seeded.content.pictures.p2_t1?.pageId).toBe('p2')

    // Complete draft 0 (`p2_t1`) before cancelling: cancel must preserve completed call 0 and only fail unfinished takes.
    const doneBeforeCancel = await addPicture(team)
    await makeCall(roundJob, ROUND_CALL.draft(0), { output: madePicture(team, doneBeforeCancel) })

    const cancelRes = await ask(team, team.editor, 'POST', `/ai/jobs/${roundJob}/cancel`)
    expect(cancelRes.status).toBe(200)
    expect(cancelRes.json).toEqual({ cancelled: true })
    // Cancelling an already-cancelled job returns { cancelled: false }; missing job returns 404.
    expect((await ask(team, team.editor, 'POST', `/ai/jobs/${roundJob}/cancel`)).json).toEqual({ cancelled: false })
    expect((await ask(team, team.editor, 'POST', '/ai/jobs/nonexistent-job/cancel')).status).toBe(404)

    const afterCancel = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterCancel.content.pictures.p2_t1?.ai?.state).toBe('waiting')
    expect(afterCancel.content.pictures.p2_t2?.ai?.state).toBe('failed')

    // Draft 0 that completed before cancel can still be marked written cleanly.
    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/takes/p2_t1/written`, {
          jobId: roundJob,
          callIndex: ROUND_CALL.draft(0),
        })
      ).status,
    ).toBe(204)
    const afterKeepDone = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterKeepDone.content.pictures.p2_t1?.ai?.state).toBe('ready')
    expect(afterKeepDone.content.pictures.p2_t1?.assetId).toBe(doneBeforeCancel)

    // Retrying a cancelled/failed take resets its board state back to 'waiting'.
    const retryCancelled = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'try-again',
      takeId: 'p2_t2',
    })
    expect(retryCancelled.status).toBe(201)
    const afterRetry = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterRetry.content.pictures.p2_t2?.ai?.state).toBe('waiting')

    // Refine the non-AI snapshot take with mode: 'precise' and mark it written cleanly.
    const refineRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'refine',
      takeId: 'snap_1',
      pictureAssetId: snapAsset,
      message: 'Sharper studio contrast',
      size: { width: 1080, height: 1080 },
      mode: 'precise',
    })
    expect(refineRes.status).toBe(201)
    const refineJob = AiJobStarted.parse(refineRes.json).job
    const refinedAsset = await addPicture(team)
    await makeCall(refineJob, REFINE_CALL.plan, {
      fn: 'refine-plan',
      output: {
        kind: 'text',
        text: 'Sharper contrast',
        json: { summary: 'Sharper contrast', instruction: 'Boost contrast', pinned_only: false },
      },
    })
    await makeCall(refineJob, REFINE_CALL.edit, { fn: 'refine-edit', output: madePicture(team, refinedAsset) })
    await endJob(refineJob, 'done')

    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/takes/snap_1/written`, {
          jobId: refineJob,
          callIndex: REFINE_CALL.edit,
        })
      ).status,
    ).toBe(204)

    const afterSnapRefine = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterSnapRefine.content.pictures.snap_1?.assetId).toBe(refinedAsset)
    expect(afterSnapRefine.content.pictures.snap_1?.ai?.versions).toHaveLength(2)
    expect(afterSnapRefine.content.pictures.snap_1?.ai?.versions[1]?.message).toBe('Sharper contrast')

    // Resize the non-AI snapshot take; its resized take inherits pageId 'p2'.
    const resizeRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'resize',
      takeId: 'snap_1',
      pictureAssetId: refinedAsset,
      sectionId: 'sec_snap_sizes',
      sizes: [{ takeId: 'snap_9x16', width: 1080, height: 1920 }],
    })
    expect(resizeRes.status).toBe(201)
    const afterResize = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(afterResize.content.pictures.snap_9x16?.pageId).toBe('p2')
    expect(afterResize.content.sections.sec_snap_sizes?.pageId).toBe('p2')
  })

  it('places a new round to the right of the notes already on the page, so it covers none of them', async () => {
    const team = await addTeam()
    const note = { x: 0, y: 0, width: 900, height: 700, order: 'a0', text: 'Keep me in sight', pageId: 'p1' }
    const boardRes = await ask(team, team.editor, 'POST', '/boards', {
      name: 'Notes first',
      content: { sections: {}, pictures: {}, notes: { n1: note }, connectors: {}, comments: {} },
    })
    const board = OpenedBoard.parse(boardRes.json)

    const started = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec_new',
      takeIds: ['t1', 't2', 't3', 't4'],
      words: 'Harbour Coffee summer iced latte campaign',
      pictures: [team.picture],
      size: { width: 1080, height: 1080 },
      mode: 'fast',
    })
    expect(started.status).toBe(201)

    const after = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    const takes = Object.values(after.content.pictures)
    expect(takes).toHaveLength(4)
    for (const take of takes) expect(take.x).toBeGreaterThan(note.x + note.width)
    const section = after.content.sections.sec_new
    if (!section) throw new Error('no section')
    expect(section.x).toBeGreaterThan(note.x + note.width)
    for (const take of takes) expect(holds(section, take)).toBe(true)
  })

  it('refuses a round whose picture ids name an uploaded picture, which keeps its picture', async () => {
    const team = await addTeam()
    const kept = await addPicture(team)
    const upload = { name: 'Upload', x: 0, y: 0, width: 300, height: 200, order: 'a0', pageId: 'p1', assetId: kept }
    const boardRes = await ask(team, team.editor, 'POST', '/boards', {
      name: 'Upload first',
      content: { sections: {}, pictures: { up1: upload }, notes: {}, connectors: {}, comments: {} },
    })
    const board = OpenedBoard.parse(boardRes.json)

    const started = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec_new',
      takeIds: ['up1', 't2', 't3', 't4'],
      words: 'Harbour Coffee summer iced latte campaign',
      pictures: [team.picture],
      size: { width: 1080, height: 1080 },
      mode: 'fast',
    })
    expect(started.status).toBe(409)

    const after = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(after.content.pictures).toEqual({ up1: upload })
  })

  it('lands a round started with a section picked inside that section, below what it holds, growing it to fit', async () => {
    const team = await addTeam()
    const kept = await addPicture(team)
    const section = { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' }
    const picture = {
      name: 'Ref',
      x: 40,
      y: 80,
      width: 300,
      height: 200,
      order: 'a0',
      pageId: 'p1',
      sectionId: 'sec_1',
      assetId: kept,
    }
    const boardRes = await ask(team, team.editor, 'POST', '/boards', {
      name: 'Picked section',
      content: { sections: { sec_1: section }, pictures: { r1: picture }, notes: {}, connectors: {}, comments: {} },
    })
    const board = OpenedBoard.parse(boardRes.json)

    const started = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'round',
      sectionId: 'sec_1',
      takeIds: ['t1', 't2', 't3', 't4'],
      words: 'Harbour Coffee summer iced latte campaign',
      pictures: [team.picture],
      size: { width: 1080, height: 1080 },
      mode: 'fast',
    })
    expect(started.status).toBe(201)

    const after = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    expect(Object.keys(after.content.sections)).toEqual(['sec_1'])
    const grown = after.content.sections.sec_1
    if (!grown) throw new Error('no section')
    expect(grown).toMatchObject({ title: 'Picnic', x: 0, y: 0 })
    for (const id of ['t1', 't2', 't3', 't4']) {
      const take = after.content.pictures[id]
      if (!take) throw new Error(`no ${id}`)
      expect(take.sectionId).toBe('sec_1')
      expect(take.y).toBeGreaterThanOrEqual(picture.y + picture.height)
      expect(holds(grown, take)).toBe(true)
    }
    expect(after.content.pictures.r1).toMatchObject({ x: 40, y: 80, sectionId: 'sec_1' })
  })

  it('lands More like this in the liked picture’s section, to its right', async () => {
    const team = await addTeam()
    const liked = await addPicture(team)
    const section = { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' }
    const picture = {
      name: 'Ref',
      x: 40,
      y: 80,
      width: 300,
      height: 200,
      order: 'a0',
      pageId: 'p1',
      sectionId: 'sec_1',
      assetId: liked,
    }
    const boardRes = await ask(team, team.editor, 'POST', '/boards', {
      name: 'More like this',
      content: { sections: { sec_1: section }, pictures: { r1: picture }, notes: {}, connectors: {}, comments: {} },
    })
    const board = OpenedBoard.parse(boardRes.json)

    const started = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'more-like-this',
      sectionId: 'sec_1',
      besideId: 'r1',
      takeIds: ['m1', 'm2', 'm3', 'm4'],
      likedAssetId: liked,
      words: 'More like this',
      pictures: [],
      size: { width: 300, height: 200 },
      mode: 'fast',
    })
    expect(started.status).toBe(201)

    const after = OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}`)).json)
    const grown = after.content.sections.sec_1
    if (!grown) throw new Error('no section')
    const first = after.content.pictures.m1
    expect(first).toMatchObject({ y: picture.y, sectionId: 'sec_1' })
    expect(first?.x).toBeGreaterThan(picture.x + picture.width)
    for (const id of ['m1', 'm2', 'm3', 'm4']) {
      const take = after.content.pictures[id]
      if (!take) throw new Error(`no ${id}`)
      expect(holds(grown, take)).toBe(true)
    }
  })
})

/** Whether box `outer` holds box `inner` whole. */
function holds(
  outer: { x: number; y: number; width: number; height: number },
  inner: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}
