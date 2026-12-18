// Board AI flow routes (ADR-0026): auto-seeding, round/written (keeping journaled edits), retry,
// refine, resize, make-editable layering, multi-page placement, cancellation, picked sections, and conflicts.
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
  type Rect,
  REFINE_CALL,
} from '@dazbee/schema'

import { db, requestOf } from '../test-api.ts'
import { storedDesign } from '../workspace/designs.ts'
import { addPicture, addTeam, aiApp, ask, endJob, madePicture, makeCall, type Team } from './test-ai-api.ts'

const EMPTY_CONTENT = { sections: {}, pictures: {}, notes: {}, connectors: {}, comments: {} }

const postAi = (team: Team, boardId: string, body: Record<string, unknown>) =>
  ask(team, team.editor, 'POST', `/boards/${boardId}/ai/jobs`, body)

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

const getBoard = async (team: Team, boardId: string) =>
  OpenedBoard.parse((await ask(team, team.editor, 'GET', `/boards/${boardId}`)).json)

const startRound = (
  team: Team,
  boardId: string,
  sectionId: string,
  takeIds: string[],
  extra: Record<string, unknown> = {},
) =>
  postAi(team, boardId, {
    kind: 'round',
    sectionId,
    takeIds,
    words: 'Harbour Coffee summer iced latte campaign',
    pictures: [team.picture],
    size: { width: 1080, height: 1080 },
    mode: 'fast',
    ...extra,
  })

async function markWritten(team: Team, boardId: string, takeId: string, jobId: string, callIndex: number) {
  expect(
    (await ask(team, team.editor, 'POST', `/boards/${boardId}/ai/takes/${takeId}/written`, { jobId, callIndex }))
      .status,
  ).toBe(204)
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

const holds = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

describe('board AI flow and make-editable layering', () => {
  it('auto-seeds a blank board, runs round/written (keeping journaled edits), retries, refines, resizes, and promotes to layering', async () => {
    const team = await addTeam()
    const board = await makeBoard(team, 'Summer Moodboard')
    expect([board.pictureCount, (await ask(team, team.reviewer, 'GET', `/boards/${board.id}/ai`)).status]).toEqual([
      0, 403,
    ])

    const startedRes = await startRound(team, board.id, 'sec_1', ['t1', 't2', 't3', 't4'])
    expect(startedRes.status).toBe(201)
    const started = AiJobStarted.parse(startedRes.json)
    expect(started.briefId).toBeTruthy()
    const seeded = await getBoard(team, board.id)
    expect([seeded.sectionCount, seeded.pictureCount, seeded.content.pictures.t1?.ai?.state]).toEqual([1, 4, 'waiting'])

    expect(BoardWorking.array().parse((await ask(team, team.editor, 'GET', '/ai/boards')).json)).toEqual([
      { boardId: board.id, work: 'running' },
    ])
    expect(MyAiJob.array().parse((await requestOf(aiApp, team.editor, 'GET', '/me/ai/jobs')).json)).toContainEqual(
      expect.objectContaining({
        id: started.job,
        kind: 'round',
        boardId: board.id,
        boardName: 'Summer Moodboard',
        designId: null,
      }),
    )

    const draftAsset = await addPicture(team)
    await makeCall(started.job, ROUND_CALL.draft(0), { output: madePicture(team, draftAsset) })
    await makeCall(started.job, ROUND_CALL.draft(1), { output: 'failed' })
    await endJob(started.job, 'done')

    const before = await loadBoardRows(db, board.id)
    if (!before) throw new Error('the board has no sync rows')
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
              changes: [
                {
                  op: 'create',
                  part: 'note',
                  id: 'note_1',
                  record: { x: 0, y: 1200, width: 200, height: 120, order: 'a0', text: 'Keep me' },
                },
              ],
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
    expect([
      aiState.takes.find((t) => t.takeId === 't1')?.state,
      aiState.takes.find((t) => t.takeId === 't2')?.state,
    ]).toEqual(['arrived', 'failed'])
    expect((await postAi(team, board.id, { kind: 'try-again', takeId: 't2' })).status).toBe(201)

    const refineStart = await postAi(team, board.id, {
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
    expect(
      AiRefineView.array().parse((await ask(team, team.editor, 'GET', `/boards/${board.id}/ai/takes/t1/refines`)).json),
    ).toMatchObject([{ resultAssetId: refinedAsset, summary: 'Warmed lighting' }])

    expect(
      (
        await postAi(team, board.id, {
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

    expect((await postAi(team, board.id, { kind: 'try-again', takeId: 'p2_t2' })).status).toBe(201)
    expect((await getBoard(team, board.id)).content.pictures.p2_t2?.ai?.state).toBe('waiting')

    const refineRes = await postAi(team, board.id, {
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
        await postAi(team, board.id, {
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

  it('grows picked existing sections for rounds and more-like-this, and refuses uploaded-id conflicts with 409', async () => {
    const team = await addTeam()
    const kept = await addPicture(team)

    const upload = { name: 'Upload', x: 0, y: 0, width: 300, height: 200, order: 'a0', pageId: 'p1', assetId: kept }
    const bConflict = await makeBoard(team, 'Upload first', { pictures: { up1: upload } })
    expect((await startRound(team, bConflict.id, 'sec_new', ['up1', 't2', 't3', 't4'])).status).toBe(409)
    expect((await getBoard(team, bConflict.id)).content.pictures).toEqual({ up1: upload })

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
    const bPicked = await makeBoard(team, 'Picked section', { sections: { sec_1: section }, pictures: { r1: ref } })
    expect((await startRound(team, bPicked.id, 'sec_1', ['t1', 't2', 't3', 't4'])).status).toBe(201)
    const aPicked = await getBoard(team, bPicked.id)
    const grown = aPicked.content.sections.sec_1
    if (!grown) throw new Error('no section')
    for (const id of ['t1', 't2', 't3', 't4']) {
      const take = aPicked.content.pictures[id]
      if (!take) throw new Error(`no ${id}`)
      expect([take.sectionId, take.y >= ref.y + ref.height, holds(grown, take)]).toEqual(['sec_1', true, true])
    }

    const bMlt = await makeBoard(team, 'More like this', { sections: { sec_1: section }, pictures: { r1: ref } })
    expect(
      (
        await postAi(team, bMlt.id, {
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
    const aMlt = await getBoard(team, bMlt.id)
    expect(aMlt.content.pictures.m1).toMatchObject({ y: ref.y, sectionId: 'sec_1' })
    expect(aMlt.content.pictures.m1?.x).toBeGreaterThan(ref.x + ref.width)
  })
})
