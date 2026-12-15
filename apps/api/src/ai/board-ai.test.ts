// Board AI flow routes (ADR-0026): round, refine, resize, try-again, cancel, live BoardAi polling,
// marking arrived Takes written into Board JSONB content, placement/conflict guards, and Make editable -> Layering.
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
import { addPicture, addTeam, aiApp, ask, endJob, madePicture, makeCall, type Team } from './test-ai-api.ts'

const EMPTY_CONTENT = { sections: {}, pictures: {}, notes: {}, connectors: {}, comments: {} }

async function makeBoard(team: Team, name: string, content?: Record<string, unknown>) {
  const res = await ask(
    team,
    team.editor,
    'POST',
    '/boards',
    content ? { name, content: { ...EMPTY_CONTENT, ...content } } : { name },
  )
  expect(res.status).toBe(201)
  return OpenedBoard.parse(res.json)
}

async function getBoard(team: Team, boardId: string) {
  return OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${boardId}`)).json)
}

function startRound(
  team: Team,
  boardId: string,
  sectionId: string,
  takeIds: string[],
  extra: Record<string, unknown> = {},
) {
  return ask(team, team.editor, 'POST', `/boards/${boardId}/ai/jobs`, {
    kind: 'round',
    sectionId,
    takeIds,
    words: 'Harbour Coffee summer iced latte campaign',
    pictures: [team.picture],
    size: { width: 1080, height: 1080 },
    mode: 'fast',
    ...extra,
  })
}

async function markWritten(team: Team, boardId: string, takeId: string, jobId: string, callIndex: number) {
  const res = await ask(team, team.editor, 'POST', `/boards/${boardId}/ai/takes/${takeId}/written`, {
    jobId,
    callIndex,
  })
  expect(res.status).toBe(204)
}

async function completeRefine(team: Team, boardId: string, takeId: string, jobId: string, summary: string) {
  const asset = await addPicture(team)
  await makeCall(jobId, REFINE_CALL.plan, {
    fn: 'refine-plan',
    output: { kind: 'text', text: summary, json: { summary, instruction: summary, pinned_only: false } },
  })
  await makeCall(jobId, REFINE_CALL.edit, { fn: 'refine-edit', output: madePicture(team, asset) })
  await endJob(jobId, 'done')
  await markWritten(team, boardId, takeId, jobId, REFINE_CALL.edit)
  return asset
}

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

describe('board AI flow and make-editable layering', () => {
  it('auto-seeds a blank board, runs round/written (keeping journaled edits), retries, refines, resizes, and promotes to layering', async () => {
    const team = await addTeam()
    const takeIds = ['t1', 't2', 't3', 't4']
    const board = await makeBoard(team, 'Summer Moodboard')
    expect(board.pictureCount).toBe(0)
    expect((await ask(team, team.reviewer, 'GET', `/boards/${board.id}/ai`)).status).toBe(403)

    // Starting a round on a blank board auto-seeds its section and 4 waiting takes.
    const startedRes = await startRound(team, board.id, 'sec_1', takeIds)
    expect(startedRes.status).toBe(201)
    const started = AiJobStarted.parse(startedRes.json)
    expect(started.briefId).toBeTruthy()
    const seeded = await getBoard(team, board.id)
    expect([seeded.sectionCount, seeded.pictureCount, seeded.content.pictures.t1?.ai?.state]).toEqual([1, 4, 'waiting'])

    // Working boards list and /me/ai/jobs both report the running Board job.
    expect(BoardWorking.array().parse((await ask(team, team.editor, 'GET', '/ai/boards')).json)).toEqual([
      { boardId: board.id, work: 'running' },
    ])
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

    // Complete draft 0, fail draft 1, append an unfolded sync journal note, and mark t1 written.
    const draftAsset = await addPicture(team)
    await makeCall(started.job, ROUND_CALL.draft(0), { output: madePicture(team, draftAsset) })
    await makeCall(started.job, ROUND_CALL.draft(1), { output: 'failed' })
    await endJob(started.job, 'done')

    const before = await loadBoardRows(db, board.id)
    if (!before) throw new Error('the board has no sync rows')
    const note = { x: 0, y: 1200, width: 200, height: 120, order: 'a0', text: 'Keep me' }
    expect(
      await appendBoardRows(
        db,
        board.id,
        [
          {
            entry: before.lastEntry + 1,
            kind: 'accepted',
            member: { userId: team.editor, workspaceId: team.workspace },
            changeSet: {
              seq: before.saved.seq + 1,
              author: 1,
              changeSetId: 1,
              changes: [{ op: 'create', part: 'note', id: 'note_1', record: note }],
            },
            bytes: 100,
          },
        ],
        before.lastEntry,
      ),
    ).toBe('stored')

    await markWritten(team, board.id, 't1', started.job, ROUND_CALL.draft(0))
    const afterRound = await getBoard(team, board.id)
    expect(afterRound.content.pictures.t1).toMatchObject({ assetId: draftAsset, ai: { state: 'ready' } })
    expect(afterRound.content.notes.note_1?.text).toBe('Keep me')

    const aiState = BoardAi.parse((await ask(team, team.editor, 'GET', `/boards/${board.id}/ai`)).json)
    expect(aiState.takes.find((t) => t.takeId === 't1')?.state).toBe('arrived')
    expect(aiState.takes.find((t) => t.takeId === 't2')?.state).toBe('failed')

    // Try again on failed t2, refine arrived t1, verify versions + refine log, resize, and Make editable -> Layering.
    expect(
      (await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, { kind: 'try-again', takeId: 't2' })).status,
    ).toBe(201)

    const refineStart = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'refine',
      takeId: 't1',
      pictureAssetId: draftAsset,
      message: 'Make the lighting warmer',
      size: { width: 1080, height: 1080 },
    })
    expect(refineStart.status).toBe(201)
    const refinedAsset = await completeRefine(
      team,
      board.id,
      't1',
      AiJobStarted.parse(refineStart.json).job,
      'Warmed lighting',
    )

    const afterRefine = await getBoard(team, board.id)
    expect(afterRefine.content.pictures.t1?.assetId).toBe(refinedAsset)
    expect(afterRefine.content.pictures.t1?.ai?.versions).toMatchObject([
      { assetId: draftAsset },
      { assetId: refinedAsset, message: 'Warmed lighting' },
    ])
    const refines = AiRefineView.array().parse(
      (await ask(team, team.editor, 'GET', `/boards/${board.id}/ai/takes/t1/refines`)).json,
    )
    expect(refines).toMatchObject([{ resultAssetId: refinedAsset, summary: 'Warmed lighting' }])

    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
          kind: 'resize',
          takeId: 't1',
          pictureAssetId: refinedAsset,
          sectionId: 'sec_sizes',
          sizes: [{ takeId: `size-${newId()}`, width: 1080, height: 1920 }],
        })
      ).status,
    ).toBe(201)

    const promotedRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/make-editable`, {
      takeIds: ['t1'],
      name: 'Iced Latte Hero',
    })
    expect(promotedRes.status).toBe(201)
    const promoted = MakeEditableResult.parse(promotedRes.json)
    const [frameId] = Object.keys((await storedDesign(db, promoted.design.id))?.frames ?? {})
    expect(frameId).toBeTruthy()
    const layeringRes = await ask(team, team.editor, 'POST', '/ai/jobs', {
      kind: 'layering',
      designId: promoted.design.id,
      frames: [{ frameId, pictureAssetId: refinedAsset }],
    })
    expect(layeringRes.status).toBe(201)
    expect(AiJobStarted.parse(layeringRes.json).job).toBeTruthy()
  })

  it('supports multi-page placement, job cancellation (keeping finished drafts), and refining/resizing non-AI snapshots', async () => {
    const team = await addTeam()
    const snapAsset = await addPicture(team)
    const board = await makeBoard(team, 'Multi-page Board', {
      pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
      pictures: {
        snap_1: {
          name: 'Snapshot',
          x: 0,
          y: 0,
          width: 1080,
          height: 1080,
          order: 'a0',
          pageId: 'p2',
          assetId: snapAsset,
        },
      },
    })

    const roundRes = await startRound(team, board.id, 'sec_p2', ['p2_t1', 'p2_t2', 'p2_t3', 'p2_t4'], { pageId: 'p2' })
    expect(roundRes.status).toBe(201)
    const roundJob = AiJobStarted.parse(roundRes.json).job
    const seeded = await getBoard(team, board.id)
    expect([seeded.content.sections.sec_p2?.pageId, seeded.content.pictures.p2_t1?.pageId]).toEqual(['p2', 'p2'])

    // Complete draft 0 before cancelling: cancel preserves draft 0 and fails unfinished takes.
    const doneAsset = await addPicture(team)
    await makeCall(roundJob, ROUND_CALL.draft(0), { output: madePicture(team, doneAsset) })
    expect((await ask(team, team.editor, 'POST', `/ai/jobs/${roundJob}/cancel`)).json).toEqual({ cancelled: true })
    expect((await ask(team, team.editor, 'POST', `/ai/jobs/${roundJob}/cancel`)).json).toEqual({ cancelled: false })
    expect((await ask(team, team.editor, 'POST', '/ai/jobs/nonexistent-job/cancel')).status).toBe(404)

    const afterCancel = await getBoard(team, board.id)
    expect([afterCancel.content.pictures.p2_t1?.ai?.state, afterCancel.content.pictures.p2_t2?.ai?.state]).toEqual([
      'waiting',
      'failed',
    ])
    await markWritten(team, board.id, 'p2_t1', roundJob, ROUND_CALL.draft(0))
    expect((await getBoard(team, board.id)).content.pictures.p2_t1).toMatchObject({
      assetId: doneAsset,
      ai: { state: 'ready' },
    })

    expect(
      (await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, { kind: 'try-again', takeId: 'p2_t2' }))
        .status,
    ).toBe(201)
    expect((await getBoard(team, board.id)).content.pictures.p2_t2?.ai?.state).toBe('waiting')

    // Refine and resize a non-AI snapshot take, preserving pageId 'p2'.
    const refineRes = await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
      kind: 'refine',
      takeId: 'snap_1',
      pictureAssetId: snapAsset,
      message: 'Sharper studio contrast',
      size: { width: 1080, height: 1080 },
      mode: 'precise',
    })
    expect(refineRes.status).toBe(201)
    const refinedAsset = await completeRefine(
      team,
      board.id,
      'snap_1',
      AiJobStarted.parse(refineRes.json).job,
      'Sharper contrast',
    )
    expect((await getBoard(team, board.id)).content.pictures.snap_1?.ai?.versions).toHaveLength(2)

    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${board.id}/ai/jobs`, {
          kind: 'resize',
          takeId: 'snap_1',
          pictureAssetId: refinedAsset,
          sectionId: 'sec_snap_sizes',
          sizes: [{ takeId: 'snap_9x16', width: 1080, height: 1920 }],
        })
      ).status,
    ).toBe(201)
    const afterResize = await getBoard(team, board.id)
    expect([
      afterResize.content.pictures.snap_9x16?.pageId,
      afterResize.content.sections.sec_snap_sizes?.pageId,
    ]).toEqual(['p2', 'p2'])
  })

  it('places rounds clear of notes, grows picked sections, places more-like-this beside liked, and refuses uploaded-id conflicts', async () => {
    const team = await addTeam()
    const kept = await addPicture(team)

    // New round avoids existing notes
    const note = { x: 0, y: 0, width: 900, height: 700, order: 'a0', text: 'Keep me in sight', pageId: 'p1' }
    const b1 = await makeBoard(team, 'Notes first', { notes: { n1: note } })
    expect((await startRound(team, b1.id, 'sec_new', ['t1', 't2', 't3', 't4'])).status).toBe(201)
    const a1 = await getBoard(team, b1.id)
    const sec1 = a1.content.sections.sec_new
    if (!sec1) throw new Error('no section')
    expect(sec1.y).toBeGreaterThan(note.y + note.height)
    for (const take of Object.values(a1.content.pictures)) {
      expect(take.y).toBeGreaterThan(note.y + note.height)
      expect(holds(sec1, take)).toBe(true)
    }

    // 409 conflict when takeIds names an uploaded picture
    const upload = { name: 'Upload', x: 0, y: 0, width: 300, height: 200, order: 'a0', pageId: 'p1', assetId: kept }
    const b2 = await makeBoard(team, 'Upload first', { pictures: { up1: upload } })
    expect((await startRound(team, b2.id, 'sec_new', ['up1', 't2', 't3', 't4'])).status).toBe(409)
    expect((await getBoard(team, b2.id)).content.pictures).toEqual({ up1: upload })

    // Picked section: round lands below existing picture growing section; more-like-this lands to liked picture's right
    const section = { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' }
    const ref = {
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
    const b3 = await makeBoard(team, 'Picked section', { sections: { sec_1: section }, pictures: { r1: ref } })
    expect((await startRound(team, b3.id, 'sec_1', ['t1', 't2', 't3', 't4'])).status).toBe(201)
    const a3 = await getBoard(team, b3.id)
    expect(Object.keys(a3.content.sections)).toEqual(['sec_1'])
    const grown3 = a3.content.sections.sec_1
    if (!grown3) throw new Error('no section')
    for (const id of ['t1', 't2', 't3', 't4']) {
      const take = a3.content.pictures[id]
      if (!take) throw new Error(`no ${id}`)
      expect(take.sectionId).toBe('sec_1')
      expect(take.y).toBeGreaterThanOrEqual(ref.y + ref.height)
      expect(holds(grown3, take)).toBe(true)
    }

    const b4 = await makeBoard(team, 'More like this', { sections: { sec_1: section }, pictures: { r1: ref } })
    expect(
      (
        await ask(team, team.editor, 'POST', `/boards/${b4.id}/ai/jobs`, {
          kind: 'more-like-this',
          sectionId: 'sec_1',
          besideId: 'r1',
          takeIds: ['m1', 'm2', 'm3', 'm4'],
          likedAssetId: kept,
          words: 'More like this',
          pictures: [],
          size: { width: 300, height: 200 },
          mode: 'fast',
        })
      ).status,
    ).toBe(201)
    const a4 = await getBoard(team, b4.id)
    const grown4 = a4.content.sections.sec_1
    if (!grown4) throw new Error('no section')
    expect(a4.content.pictures.m1).toMatchObject({ y: ref.y, sectionId: 'sec_1' })
    expect(a4.content.pictures.m1?.x).toBeGreaterThan(ref.x + ref.width)
    for (const id of ['m1', 'm2', 'm3', 'm4']) {
      const take = a4.content.pictures[id]
      if (!take) throw new Error(`no ${id}`)
      expect(holds(grown4, take)).toBe(true)
    }
  })
})
