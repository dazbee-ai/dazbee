// Real WebSocket + Postgres end-to-end tests for Board multiplayer sync (ADR-0026):
// two editors and one reviewer editing concurrently, live presence and previews, token isolation,
// role enforcement, and journal fold back into `boards.content`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'

import {
  appendLockedBoardEntry,
  boards,
  brands,
  createBoardSave,
  loadBoardRows,
  lockBoardRows,
  migrateDatabase,
  newId,
  workspaces,
} from '@dazbee/db'
import { firstBoardSaved, openBoardClient, serverBoardWrite } from '@dazbee/doc/board-sync'
import {
  blankBoardContent,
  BOARD_PARAM,
  type BoardPicture,
  type BoardServerMessage,
  type MemberRole,
  PROTOCOL,
  SCHEMA_VERSION,
  SYNC_CLOSE,
  TAB_VERSION_PARAM,
} from '@dazbee/schema'
import { signBoardSyncToken, signSyncToken } from '@dazbee/sync-token'

import { closeDatabase, db, secret } from './test-sync.ts'
import { startServer } from './test-tab.ts'

const servers: { destroy(): Promise<void> }[] = []
beforeAll(() => migrateDatabase(db))
afterAll(async () => {
  await Promise.all(servers.map((s) => s.destroy()))
  await closeDatabase()
})

function boardToken(boardId: string, userId: string, name: string, role: MemberRole = 'editor') {
  return signBoardSyncToken(secret, {
    boardId,
    workspaceId: 'w-board-sync',
    userId,
    role,
    schemaVersion: SCHEMA_VERSION,
    name,
  }).token
}

function connectBoard(url: string, boardId: string) {
  return new Promise<{
    socket: WebSocket
    send: (msg: unknown) => void
    next: <T extends BoardServerMessage['type']>(type: T) => Promise<Extract<BoardServerMessage, { type: T }>>
    closed: Promise<number>
  }>((resolve, reject) => {
    const ws = new WebSocket(`${url}?${BOARD_PARAM}=${boardId}&${TAB_VERSION_PARAM}=${SCHEMA_VERSION}`)
    const inbox: BoardServerMessage[] = []
    const waiters: ((msg: BoardServerMessage) => void)[] = []
    const closed = new Promise<number>((res) => ws.on('close', (code) => res(code)))
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as BoardServerMessage
      const waiter = waiters.shift()
      if (waiter) waiter(msg)
      else inbox.push(msg)
    })
    ws.on('error', reject)
    ws.on('open', () => {
      resolve({
        socket: ws,
        send: (msg) => ws.send(JSON.stringify(msg)),
        next: async <T extends BoardServerMessage['type']>(type: T) => {
          for (;;) {
            const msg =
              inbox.length > 0
                ? (inbox.shift() as BoardServerMessage)
                : await new Promise<BoardServerMessage>((res) => waiters.push(res))
            if (msg.type === type) return msg as Extract<BoardServerMessage, { type: T }>
          }
        },
        closed,
      })
    })
  })
}

describe('board multiplayer sync server', () => {
  it('syncs concurrent edits, presence, previews, enforces roles and token kind, and folds into boards.content', async () => {
    const run = await startServer()
    servers.push(run.server)

    const wsId = `ws-${newId()}`
    const brandId = `br-${newId()}`
    const boardId = `bd-${newId()}`
    await db.insert(workspaces).values({ id: wsId, name: 'Sync Agency' })
    await db.insert(brands).values({ id: brandId, workspaceId: wsId, name: 'Sync Brand' })
    await db.insert(boards).values({
      id: boardId,
      workspaceId: wsId,
      brandId,
      projectId: null,
      name: 'Live Board',
      schemaVersion: SCHEMA_VERSION,
      content: blankBoardContent(),
    })
    await createBoardSave(db, boardId, firstBoardSaved(blankBoardContent(), `sync-${boardId}`))

    // A Design sync token is refused on a Board room.
    const wrongTab = await connectBoard(run.url, boardId)
    const designTok = signSyncToken(secret, {
      designId: boardId,
      workspaceId: wsId,
      userId: 'u-ann',
      role: 'editor',
      schemaVersion: SCHEMA_VERSION,
      name: 'Ann',
    }).token
    wrongTab.send({ type: 'hello', protocol: PROTOCOL, token: designTok, waiting: 0 })
    expect(await wrongTab.closed).toBe(SYNC_CLOSE.tokenExpired)

    // Connect two Editors (Ann & Bob) and one Reviewer (Rev).
    const tabA = await connectBoard(run.url, boardId)
    const tabB = await connectBoard(run.url, boardId)
    const tabR = await connectBoard(run.url, boardId)

    const clientA = openBoardClient(blankBoardContent(), { send: (m) => tabA.send(m) })
    const clientB = openBoardClient(blankBoardContent(), { send: (m) => tabB.send(m) })

    tabA.send(clientA.hello(boardToken(boardId, 'u-ann', 'Ann', 'editor')))
    clientA.receive(await tabA.next('welcome'))

    tabB.send(clientB.hello(boardToken(boardId, 'u-bob', 'Bob', 'editor')))
    clientB.receive(await tabB.next('welcome'))
    clientA.receive(await tabA.next('joined'))

    tabR.send({ type: 'hello', protocol: PROTOCOL, token: boardToken(boardId, 'u-rev', 'Rev', 'reviewer'), waiting: 0 })
    const welcomeR = await tabR.next('welcome')
    expect(welcomeR.access).toBe('view')

    // Ann creates a picture and Bob concurrently creates a Sticky Note.
    clientA.edit([
      {
        op: 'create',
        part: 'picture',
        id: 'take_1',
        record: {
          name: 'Glass Skin Hero',
          x: 100,
          y: 120,
          width: 1080,
          height: 1350,
          order: 'a0',
          assetId: 'asset_hero',
        },
      },
    ])
    clientB.edit([
      {
        op: 'create',
        part: 'note',
        id: 'note_1',
        record: { x: 1300, y: 80, width: 220, height: 140, order: 'a0', text: 'Ship this!' },
      },
    ])

    clientA.receive(await tabA.next('accepted'))
    clientA.receive(await tabA.next('accepted'))
    clientB.receive(await tabB.next('accepted'))
    clientB.receive(await tabB.next('accepted'))

    expect(clientA.content().pictures.take_1?.name).toBe('Glass Skin Hero')
    expect(clientA.content().notes.note_1?.text).toBe('Ship this!')
    expect(clientB.content().pictures.take_1?.name).toBe('Glass Skin Hero')
    expect(clientB.content().notes.note_1?.text).toBe('Ship this!')

    // Live presence & drag preview relay from Ann to Bob.
    clientA.setPresence({ pointer: [300, 400], selection: ['take_1'] })
    const presB = await tabB.next('presence')
    expect(presB.presence.pointer).toEqual([300, 400])

    clientA.preview([['s', 'picture', 'take_1', 'x', 260]])
    const prevB = await tabB.next('preview')
    expect(prevB.changes).toEqual([['s', 'picture', 'take_1', 'x', 260]])

    // Reviewer cannot mutate.
    tabR.send({
      type: 'changes',
      id: 1,
      base: 2,
      kind: 'edit',
      changes: [{ op: 'delete', part: 'picture', id: 'take_1' }],
    })
    expect((await tabR.next('reject')).reason).toBe('viewOnly')

    // Close all tabs and shut down the server (forces fold into board_saves + boards.content).
    tabA.socket.close()
    tabB.socket.close()
    tabR.socket.close()
    await Promise.all([tabA.closed, tabB.closed, tabR.closed])
    await run.server.destroy()

    const rows = await loadBoardRows(db, boardId)
    expect(rows?.saved.seq).toBe(2)
    expect(rows?.journal).toHaveLength(0)

    const { rows: pgRows } = await db.$client.query<{
      content: { pictures: Record<string, { name: string }>; notes: Record<string, { text: string }> }
    }>('select content from boards where id = $1', [boardId])
    expect(pgRows[0]?.content.pictures.take_1?.name).toBe('Glass Skin Hero')
    expect(pgRows[0]?.content.notes.note_1?.text).toBe('Ship this!')
  })

  it('reloads an open board changed outside the server: its tabs reconnect, get the change and keep their edits', async () => {
    const run = await startServer()
    servers.push(run.server)
    const wsId = `ws-${newId()}`
    const brandId = `br-${newId()}`
    const boardId = `bd-${newId()}`
    await db.insert(workspaces).values({ id: wsId, name: 'Sync Agency' })
    await db.insert(brands).values({ id: brandId, workspaceId: wsId, name: 'Sync Brand' })
    const take: BoardPicture = {
      name: 'Take 1',
      x: 0,
      y: 0,
      width: 1080,
      height: 1080,
      order: 'a0',
      ai: { state: 'waiting', versions: [] },
    }
    const content = { ...blankBoardContent(), pictures: { take_1: take } }
    await db
      .insert(boards)
      .values({ id: boardId, workspaceId: wsId, brandId, name: 'Live Board', schemaVersion: SCHEMA_VERSION, content })
    await createBoardSave(db, boardId, firstBoardSaved(content, `sync-${boardId}`))

    const tab = await connectBoard(run.url, boardId)
    let socket = tab
    const client = openBoardClient(content, { send: (m) => socket.send(m) })
    const token = boardToken(boardId, 'u-ann', 'Ann')
    tab.send(client.hello(token))
    client.receive(await tab.next('welcome'))
    const note = { x: 0, y: 1200, width: 200, height: 120, order: 'a0', text: 'Keep me' }
    client.edit([{ op: 'create', part: 'note', id: 'note_1', record: note }])
    client.receive(await tab.next('accepted'))

    // The API writes an AI picture into the take, as `writeBoard` does.
    await db.transaction(async (tx) => {
      const rows = await lockBoardRows(tx, boardId)
      if (!rows) throw new Error('the board has no sync rows')
      const write = serverBoardWrite(rows, { userId: 'u-api', workspaceId: wsId }, (now) => ({
        ...now,
        pictures: { take_1: { ...take, assetId: 'asset_new', ai: { state: 'ready', versions: [] } } },
      }))
      if (typeof write === 'string' || 'refused' in write) throw new Error('no write')
      await appendLockedBoardEntry(tx, boardId, write.entry, write.content)
    })
    expect(await tab.closed).toBe(SYNC_CLOSE.storeFailed)

    // A second edit made while disconnected is sent again once the tab resumes.
    client.edit([{ op: 'set', value: { part: 'note', id: 'note_1', key: 'text' }, to: 'Kept offline' }])
    const again = await connectBoard(run.url, boardId)
    socket = again
    again.send(client.hello(token))
    const welcome = await again.next('welcome')
    expect(welcome.catchUp).toEqual({ changeSets: [expect.objectContaining({ author: 0, seq: 2 })] })
    client.receive(welcome)
    client.receive(await again.next('accepted'))
    expect(client.pendingCount()).toBe(0)
    expect(client.content().pictures.take_1).toMatchObject({ assetId: 'asset_new', ai: { state: 'ready' } })
    expect(client.content().notes.note_1?.text).toBe('Kept offline')

    again.socket.close()
    await again.closed
    await run.server.destroy()
    const rows = await loadBoardRows(db, boardId)
    expect(rows?.saved.state.notes).toEqual({ note_1: { ...note, text: 'Kept offline' } })
    expect(rows?.saved.state.pictures).toMatchObject({ take_1: { assetId: 'asset_new', ai: { state: 'ready' } } })
  })
})
