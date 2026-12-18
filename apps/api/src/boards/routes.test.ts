// Board routes (1-board-per-project, Make editable, snapshots, sync-token isolation, unified Recents,
// sync journal preservation), bridge snapshot helpers, and link-card OG/SSRF/redirect safety.
import { afterAll, describe, expect, it } from 'vitest'

import { PUBLIC_ADDRESS, testSites } from '@dazbee/ai/test-sites'
import { appendBoardRows, loadBoardRows } from '@dazbee/db'
import { storedBoard } from '@dazbee/doc/board-sync'
import {
  AssetSummary,
  blankBoardContent,
  type BoardPicture,
  BoardSummary,
  DesignSummary,
  LinkCard,
  MakeEditableResult,
  OpenedBoard,
  type PictureAi,
  ProjectSummary,
  RecentItem,
  SyncToken,
  UploadTicket,
} from '@dazbee/schema'
import { verifyBoardSyncToken, verifySyncToken } from '@dazbee/sync-token'

import { createApp } from '../app.ts'
import { sessionOfRequest } from '../sign-in/session.ts'
import { authorization, brand, call, db, run, sessionSecret, storage, syncSecret, workspace } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { storedDesign } from '../workspace/designs.ts'
import { updatedSnapshot, withPicture } from './bridge.ts'

const bCall = (method: string, path: string, body?: unknown) => call('a', method, `/brands/${brand.id}${path}`, body)
const pic = (name: string, x: number, height: number, order: string, extra: Record<string, unknown> = {}) => ({
  name,
  x,
  y: 0,
  width: 1080,
  height,
  order,
  ...extra,
})

const sites = await testSites()
const cardApp = createApp({
  db,
  storage,
  sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
  syncSecret,
  build: 'test-build',
  outsideFetch: sites.settings,
})

afterAll(async () => {
  await sites.close()
})

describe('boards, make-editable, snapshots, and journal preservation', () => {
  it('enforces one board per project, promotes takes, snapshots/updates frames, isolates sync tokens, and lists recents', async () => {
    const project = ProjectSummary.parse((await bCall('POST', '/projects', { name: 'Summer Cold Brew' })).json)
    const boardRes = await bCall('POST', '/boards', {
      name: 'Exploration',
      projectId: project.id,
      content: {
        sections: { sec_1: { title: 'Minimal', x: -32, y: -64, width: 2264, height: 2040, order: 'a0' } },
        pictures: {
          take_1: pic('Feed', 0, 1350, 'a0', {
            sectionId: 'sec_1',
            assetId: 'asset_feed',
            ai: { state: 'ready', versions: [] },
          }),
          take_2: pic('Story', 1120, 1920, 'a1', {
            sectionId: 'sec_1',
            assetId: 'asset_story',
            ai: { state: 'ready', versions: [] },
          }),
          take_wait: pic('Pending', 2240, 1080, 'a2', { ai: { state: 'waiting', versions: [] } }),
        },
        notes: {},
        connectors: {},
        comments: {},
      },
    })
    expect(boardRes.status).toBe(201)
    const board = OpenedBoard.parse(boardRes.json)
    expect([board.pictureCount, board.sectionCount, board.previewAssetIds]).toEqual([
      3,
      1,
      ['asset_feed', 'asset_story'],
    ])

    // 1-board-per-project 409 on create & PATCH move.
    expect((await bCall('POST', '/boards', { name: 'Dup', projectId: project.id })).status).toBe(409)
    const draftBoard = OpenedBoard.parse((await bCall('POST', '/boards', { name: 'Loose Draft' })).json)
    expect(draftBoard.projectId).toBeNull()
    expect((await bCall('PATCH', `/boards/${draftBoard.id}`, { projectId: project.id })).status).toBe(409)

    // Make editable refuses waiting take, promotes 2-take batch into 1 2-frame Design.
    expect((await bCall('POST', `/boards/${board.id}/make-editable`, { takeIds: ['take_wait'] })).status).toBe(400)
    const promoted = MakeEditableResult.parse(
      (
        await bCall('POST', `/boards/${board.id}/make-editable`, {
          takeIds: ['take_1', 'take_2'],
          name: 'Glass Skin Minimal',
        })
      ).json,
    )
    expect(promoted.design).toMatchObject({
      name: 'Glass Skin Minimal',
      projectId: project.id,
      sourceBoardId: board.id,
      sourceTakeId: 'take_1',
    })
    expect([
      promoted.board.content.pictures.take_1?.ai?.designId,
      promoted.board.content.pictures.take_2?.ai?.designId,
    ]).toEqual([promoted.design.id, promoted.design.id])
    const doc = await storedDesign(db, promoted.design.id)
    expect([Object.keys(doc?.frames ?? {}).length, Object.keys(doc?.nodes ?? {}).length]).toEqual([2, 2])

    // Project vs draft filtering, move into project, and unified recents.
    const draftDesign = DesignSummary.parse((await bCall('POST', '/designs', { name: 'Loose Scratch' })).json)
    const designIds = async (q: string) =>
      DesignSummary.array()
        .parse((await bCall('GET', `/designs${q}`)).json)
        .map((d) => d.id)
    expect(await designIds(`?projectId=${project.id}`)).toEqual([promoted.design.id])
    const draftIds = await designIds('?drafts=true')
    expect(draftIds).toContain(draftDesign.id)
    expect(draftIds).not.toContain(promoted.design.id)
    expect(
      DesignSummary.parse((await bCall('PATCH', `/designs/${draftDesign.id}`, { projectId: project.id })).json)
        .projectId,
    ).toBe(project.id)

    const allRecents = RecentItem.array().parse((await bCall('GET', `/recents?projectId=${project.id}`)).json)
    expect(allRecents.some((r) => r.kind === 'board' && r.item.id === board.id)).toBe(true)
    expect(allRecents.some((r) => r.kind === 'design' && r.item.id === promoted.design.id)).toBe(true)
    const onlyBoards = RecentItem.array().parse(
      (await bCall('GET', `/recents?kind=boards&projectId=${project.id}`)).json,
    )
    expect(onlyBoards).toHaveLength(1)
    expect(BoardSummary.parse(onlyBoards[0]?.item).id).toBe(board.id)

    // Snapshot frame onto board, dedup asset on repeat, update-in-place, and update fresh design.
    const snap = async (body: Record<string, unknown>) => {
      const res = await bCall('POST', `/boards/${board.id}/snapshot`, body)
      expect(res.status).toBe(201)
      const json = res.json as { takeId: string; assetId: string; board: unknown }
      return { takeId: json.takeId, assetId: json.assetId, board: OpenedBoard.parse(json.board) }
    }
    const s1 = await snap({
      designId: draftDesign.id,
      frameId: 'f1',
      name: 'Edited snapshot',
      sectionTitle: 'Snapshots',
    })
    const snapSec = s1.board.content.pictures[s1.takeId]?.sectionId
    expect(s1.board.content.pictures[s1.takeId]).toMatchObject({
      assetId: s1.assetId,
      name: 'Edited snapshot',
      ai: { designId: draftDesign.id },
    })
    expect(snapSec && s1.board.content.sections[snapSec]?.title).toBe('Snapshots')

    const s2 = await snap({ designId: draftDesign.id, frameId: 'f1', name: 'Edited snapshot 2', sectionId: snapSec })
    expect(s2.assetId).toBe(s1.assetId)
    const count = Object.keys(s2.board.content.pictures).length

    const upd = await snap({ designId: draftDesign.id, update: true, sectionTitle: 'Snapshots' })
    expect(upd.takeId).toBe(s2.takeId)
    expect(Object.keys(upd.board.content.pictures)).toHaveLength(count)
    expect(upd.board.content.pictures[s2.takeId]).toMatchObject({
      x: s2.board.content.pictures[s2.takeId]?.x,
      y: s2.board.content.pictures[s2.takeId]?.y,
      sectionId: snapSec,
      name: 'Edited snapshot 2',
      ai: { snapshotOf: draftDesign.id },
    })

    const freshDesign = DesignSummary.parse((await bCall('POST', '/designs', { name: 'Fresh' })).json)
    const fresh = await snap({ designId: freshDesign.id, update: true, sectionTitle: 'Fresh snapshots' })
    expect(Object.keys(fresh.board.content.pictures)).toHaveLength(count + 1)

    // Sync token isolation & optimistic-lock 409.
    const tok = SyncToken.parse((await bCall('POST', `/boards/${board.id}/sync-token`, {})).json)
    expect(verifyBoardSyncToken(syncSecret, tok.token, board.id)).toMatchObject({
      ok: true,
      payload: { boardId: board.id },
    })
    expect(verifySyncToken(syncSecret, tok.token, board.id).ok).toBe(false)
    expect(
      (await bCall('PATCH', `/boards/${board.id}`, { name: 'Stale', expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }))
        .status,
    ).toBe(409)

    for (const p of [
      `/designs/${freshDesign.id}`,
      `/designs/${promoted.design.id}`,
      `/designs/${draftDesign.id}`,
      `/boards/${board.id}`,
      `/boards/${draftBoard.id}`,
      `/projects/${project.id}`,
    ])
      await bCall('DELETE', p)
  })

  it('preserves unfolded tab journal edits across Make editable and whole-board PATCH without breaking sync resume', async () => {
    const take = pic('Feed', 0, 1080, 'a0')
    const board = OpenedBoard.parse(
      (
        await bCall('POST', '/boards', {
          name: 'Live board',
          content: { pictures: { take_1: { ...take, assetId: 'asset_feed' } } },
        })
      ).json,
    )
    const note = { x: 0, y: 1200, width: 200, height: 120, order: 'a0', text: 'Keep me' }
    expect(
      await appendBoardRows(
        db,
        board.id,
        [
          {
            entry: 1,
            kind: 'accepted',
            member: { userId: 'u-tab', workspaceId: brand.workspaceId },
            changeSet: {
              seq: 1,
              author: 1,
              changeSetId: 1,
              changes: [{ op: 'create', part: 'note', id: 'note_1', record: note }],
            },
            bytes: 100,
          },
        ],
        0,
      ),
    ).toBe('stored')
    const syncId = (await loadBoardRows(db, board.id))?.saved.syncId

    const { design } = MakeEditableResult.parse(
      (await bCall('POST', `/boards/${board.id}/make-editable`, { takeIds: ['take_1'] })).json,
    )
    const saved = await bCall('PATCH', `/boards/${board.id}`, {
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
    expect([rows.journal.map((e) => e.entry), rows.saved.syncId]).toEqual([[1, 2, 3], syncId])

    await bCall('DELETE', `/designs/${design.id}`)
    await bCall('DELETE', `/boards/${board.id}`)
  })
})

describe('bridge snapshot helpers', () => {
  it('picks latest ready snapshot by timestamp, ignores non-ready/make-editable takes, and appends versions on asset change only', () => {
    const take = (
      order: string,
      ai: Partial<PictureAi> = {},
      patch: Partial<Omit<BoardPicture, 'ai'>> = {},
    ): BoardPicture => ({
      name: 'Take',
      x: 10,
      y: 20,
      width: 1080,
      height: 1080,
      order,
      ...patch,
      ai: { state: 'ready', versions: [], ...ai },
    })
    const boardWith = (pictures: Record<string, BoardPicture>) => ({ ...blankBoardContent(), pictures })
    const picture = { assetId: 'ast_new', width: 1080, height: 1350 }

    const content = boardWith({
      early: take('a9', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z', designId: 'des_1' }),
      late: take(
        'a1',
        { snapshotOf: 'des_1', snapshotAt: '2026-12-02T10:00:00.000Z', designId: 'des_1' },
        { name: 'Renamed' },
      ),
      other: take('a5', { snapshotOf: 'des_2', snapshotAt: '2026-12-03T10:00:00.000Z' }),
    })
    const updated = updatedSnapshot(content, 'des_1', picture, '2026-12-06T10:00:00.000Z')
    expect(updated?.[0]).toBe('late')
    expect(updated?.[1]).toMatchObject({
      name: 'Renamed',
      assetId: 'ast_new',
      ai: { snapshotAt: '2026-12-06T10:00:00.000Z' },
    })
    expect(updatedSnapshot(content, 'des_1', { ...picture, name: 'Given' })?.[1].name).toBe('Given')

    expect(updatedSnapshot(boardWith({}), 'des_1', picture)).toBeUndefined()
    expect(
      updatedSnapshot(boardWith({ ai: take('a0', { designId: 'des_1' }, { assetId: 'ast_ai' }) }), 'des_1', picture),
    ).toBeUndefined()
    for (const state of ['waiting', 'running', 'failed'] as const) {
      expect(
        updatedSnapshot(
          boardWith({ snap: take('a0', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z', state }) }),
          'des_1',
          picture,
        ),
      ).toBeUndefined()
    }

    const old = take('a0', { designId: 'des_1' }, { assetId: 'ast_old', sectionId: 'sec_1' })
    const next = withPicture(old, { assetId: 'ast_new', name: 'New', width: 1080, height: 1350 }, 'T')
    expect(next).toMatchObject({ x: 10, y: 20, sectionId: 'sec_1', assetId: 'ast_new', height: 1350, name: 'New' })
    expect(next.ai?.versions.map((v) => v.assetId)).toEqual(['ast_old', 'ast_new'])
    const same = withPicture(take('a0', {}, { assetId: 'ast_same' }), {
      assetId: 'ast_same',
      name: 'Take',
      width: 1080,
      height: 1080,
    })
    expect(same.ai?.versions).toEqual([{ assetId: 'ast_same', createdAt: expect.any(String) }])
  })
})

describe('POST /brands/:brandId/boards/link-card', { timeout: 30_000 }, () => {
  function serve(host: string, path: string, body: Uint8Array | string, contentType: string) {
    sites.resolveTo(host, [PUBLIC_ADDRESS])
    sites.serve(host, path, (_req, res) => res.writeHead(200, { 'content-type': contentType }).end(body))
  }

  async function readCard(url: string) {
    const response = await cardApp.request(`/workspaces/${workspace.id}/brands/${brand.id}/boards/link-card`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authorization('a') },
      body: JSON.stringify({ url }),
    })
    return { status: response.status, json: (await response.json()) as unknown }
  }

  it('extracts OG card hiding new card assets from library, preserves existing assets across redirects, skips non-HTML, and guards bad/private URLs', async () => {
    serve(
      'cards.test',
      '/story',
      `<html><head><title>Plain</title><meta property="og:title" content="Summer &amp; lunches">
       <meta property="og:site_name" content="Table Stories"><meta property="og:image" content="/share.png"></head></html>`,
      'text/html',
    )
    serve('cards.test', '/share.png', png(4, 3, `${run}-card`), 'image/png')
    const og = await readCard('https://cards.test/story')
    expect(og.status).toBe(200)
    const card = LinkCard.parse(og.json)
    expect(card).toMatchObject({ url: 'https://cards.test/story', title: 'Summer & lunches', site: 'Table Stories' })
    expect(card.assetId).not.toBeNull()
    const listIds = async () =>
      AssetSummary.array()
        .parse(
          await (
            await cardApp.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets`, {
              headers: authorization('a'),
            })
          ).json(),
        )
        .map((a) => a.id)
    expect(await listIds()).not.toContain(card.assetId)

    // Existing Brand Library asset stays visible when matched via post-redirect relative og:image.
    const bytes = png(5, 4, `${run}-existing-brand-card`)
    const hash = sha256(bytes)
    const ticket = UploadTicket.parse(
      await (
        await cardApp.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/uploads`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...authorization('a') },
          body: JSON.stringify({ sha256: hash, byteSize: bytes.length, contentType: 'image/png' }),
        })
      ).json(),
    )
    if (ticket.upload) await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
    const existing = AssetSummary.parse(
      await (
        await cardApp.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...authorization('a') },
          body: JSON.stringify({ sha256: hash, name: 'Keep in library' }),
        })
      ).json(),
    )
    sites.resolveTo('redir.test', [PUBLIC_ADDRESS])
    sites.serve('redir.test', '/go', (_req, res) =>
      res.writeHead(302, { location: 'https://redir.test/blog/post' }).end(),
    )
    serve(
      'redir.test',
      '/blog/post',
      '<html><head><meta property="og:title" content="Post"><meta property="og:image" content="hero.png"></head></html>',
      'text/html; charset=utf-8',
    )
    serve('redir.test', '/blog/hero.png', bytes, 'image/png')
    expect(LinkCard.parse((await readCard('https://redir.test/go')).json).assetId).toBe(existing.id)
    expect(await listIds()).toContain(existing.id)

    // Non-HTML, unreachable/schemeless, and SSRF private IP fall back safely; invalid scheme/overlong -> 400.
    serve('cards.test', '/doc.pdf', '<title>Fake PDF</title>', 'application/pdf')
    expect(LinkCard.parse((await readCard('https://cards.test/doc.pdf')).json)).toEqual({
      url: 'https://cards.test/doc.pdf',
      title: 'cards.test',
      site: 'cards.test',
      assetId: null,
    })
    expect(LinkCard.parse((await readCard('www.nowhere.test/gone')).json)).toEqual({
      url: 'https://www.nowhere.test/gone',
      title: 'nowhere.test',
      site: 'nowhere.test',
      assetId: null,
    })
    sites.resolveTo('internal.test', ['10.0.0.5'])
    expect(LinkCard.parse((await readCard('https://internal.test/secret')).json)).toEqual({
      url: 'https://internal.test/secret',
      title: 'internal.test',
      site: 'internal.test',
      assetId: null,
    })
    expect((await readCard('ftp://files.test/a')).status).toBe(400)
    expect((await readCard(`cards.test/${'é'.repeat(1000)}`)).status).toBe(400)
  })
})
