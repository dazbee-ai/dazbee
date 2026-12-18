// The sync server end to end over real sockets, Postgres, and a spawned `main.ts` process (D3, D7, D10):
// HTTP health & malformed upgrade safety, preview/presence routing & role enforcement, multi-tab
// edit/undo/redo across restart, and SIGTERM graceful fold with offline resend deduplication.
import { type ChildProcess, spawn } from 'node:child_process'
import { request } from 'node:http'
import { connect, createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { loadDesignRows } from '@dazbee/db'
import { storedDesign } from '@dazbee/doc/sync'
import { type DesignRecords, type Entry } from '@dazbee/schema'

import { BOB, rename, storeSaved } from './test-saves.ts'
import { closeDatabase, db, pause, secret, tokenFor, until } from './test-sync.ts'
import { clientTab, openTab, quiet, startServer, typesOf, welcomeOf } from './test-tab.ts'

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url))
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://dazbee:dazbee-local@127.0.0.1:55432/dazbee'

const servers: { destroy(): Promise<void> }[] = []
afterAll(async () => {
  await Promise.all(servers.map((s) => s.destroy()))
  await closeDatabase()
})

async function started(options: Parameters<typeof startServer>[0] = {}) {
  const run = await startServer(options)
  servers.push(run.server)
  return run
}

async function joined(url: string, designId: string, token = tokenFor(designId)) {
  const tab = await openTab(url, designId)
  tab.hello(token)
  await tab.next('welcome')
  return tab
}

function get(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    request(url.replace('ws:', 'http:'), (response) => {
      let body = ''
      response.on('data', (chunk: Buffer) => (body += chunk.toString()))
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
    })
      .on('error', reject)
      .end()
  })
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })
}

async function startMain(): Promise<{
  child: ChildProcess
  url: string
  stop: () => Promise<number | null>
}> {
  const port = await freePort()
  const child = spawn(process.execPath, [MAIN], {
    env: { ...process.env, DATABASE_URL, SYNC_PORT: String(port), SYNC_TOKEN_SECRET: secret },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()))
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()))
  await until(() => output.includes('sync server on'), 30_000)
  const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)))
  return {
    child,
    url: `ws://127.0.0.1:${port}`,
    stop: () => {
      child.kill('SIGTERM')
      return exited
    },
  }
}

const preview = (after: number, changes: unknown[] = []) => ({ type: 'preview', after, changes })
const names = (design: DesignRecords) =>
  Object.fromEntries(Object.entries(design.nodes).map(([id, node]) => [id, (node as { name: string }).name]))
const isSecond = (entry: Entry) => entry.kind === 'accepted' && entry.changeSet.seq === 2

describe('sync server end to end', () => {
  it('answers HTTP health, survives a malformed upgrade, and routes previews and presence with role/size rules', async () => {
    const { url } = await started({ host: { limits: { previewBytes: 300 } } })
    expect(await get(url)).toEqual({ status: 200, body: 'up' })
    const port = new URL(url).port
    await new Promise<void>((resolve) => {
      const socket = connect(Number(port), '127.0.0.1', () => {
        socket.end('GET http://[ HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
      })
      socket.on('close', () => resolve())
      socket.on('error', () => resolve())
    })
    expect(await get(url)).toEqual({ status: 200, body: 'up' })

    const design = await storeSaved()
    const ann = await joined(url, design, tokenFor(design, { name: 'Ann Archer' }))
    const annAgain = await joined(url, design, tokenFor(design, { name: 'Ann Archer' }))
    const bob = await joined(url, design, tokenFor(design, { userId: BOB.userId, name: 'Bob Baker' }))
    const viewer = await joined(url, design, tokenFor(design, { userId: 'user-3', role: 'reviewer' }))

    // Previews: drop Reviewer's and oversized, broadcast valid preview to others only
    const moved: unknown[] = [['s', 'layer', 'l0', 'props', 'x', 50]]
    viewer.send(preview(0, moved))
    ann.send(preview(0, [['s', 'layer', 'l0', 'name', null, 'n'.repeat(400)]]))
    ann.send(preview(0, moved))
    expect(await bob.next('preview')).toEqual({
      type: 'preview',
      tabId: welcomeOf(ann).tabId,
      after: 0,
      changes: moved,
    })
    expect(typesOf(ann)).not.toContain('preview')

    // Presence: broadcast to other members (including Reviewer), not sender's own other tab
    const here = { page: 'p1', pointer: [12.5, 40], selection: ['l0'], frame: null }
    ann.send({ type: 'presence', ...here })
    expect(await bob.next('presence')).toMatchObject({ tabId: welcomeOf(ann).tabId, presence: here })
    viewer.send({ type: 'presence', ...here, pointer: null })
    expect(await ann.next('presence')).toMatchObject({ tabId: welcomeOf(viewer).tabId })
    await pause(80)
    expect(annAgain.heard.filter((m) => m.type === 'presence').map((m) => m.type === 'presence' && m.tabId)).toEqual([
      welcomeOf(viewer).tabId,
    ])
    for (const tab of [ann, annAgain, bob, viewer]) tab.close()
  })

  it('syncs concurrent edits, undo and redo across two tabs through a server restart, folding to DB', async () => {
    const first = await started()
    const design = await storeSaved()
    const ann = await clientTab(first.url, design, tokenFor(design, { name: 'Ann' }))
    const bob = await clientTab(first.url, design, tokenFor(design, { userId: BOB.userId, name: 'Bob' }))
    ann.edit(rename('l0', 'Ann 1'))
    bob.edit(rename('l1', 'Bob 1'))
    await quiet(ann, bob)
    ann.send(ann.client().undo())
    bob.edit(rename('l0', 'Bob 2'))
    await quiet(ann, bob)
    bob.send(bob.client().undo())
    ann.send(ann.client().redo())
    await quiet(ann, bob)

    await first.server.destroy()
    const second = await started()
    await ann.reconnect(second.url)
    await bob.reconnect(second.url)
    ann.edit(rename('l1', 'Ann 3'))
    bob.edit(rename('l0', 'Bob 3'))
    await quiet(ann, bob)
    bob.send(bob.client().undo())
    await quiet(ann, bob)

    const shown = ann.client().working().toRecords()
    expect(bob.client().working().toRecords()).toEqual(shown)
    expect(names(shown).l1).toBe('Ann 3')
    expect(second.server.designs.host(design)?.server()?.state().toRecords()).toEqual(shown)
    await second.server.destroy()
    const rows = await loadDesignRows(db, design)
    expect(rows?.journal).toEqual([])
    expect(rows?.saved.state).toEqual(shown)
    ann.close()
    bob.close()
  })

  it('starts main.ts, answers health, and preserves unstored + offline edits across SIGTERM and restart once each', async () => {
    const first = await startMain()
    let second: Awaited<ReturnType<typeof startMain>> | undefined
    try {
      expect((await fetch(first.url.replace('ws:', 'http:'))).ok).toBe(true)
      const designId = await storeSaved()
      const token = tokenFor(designId)
      const tab = await clientTab(first.url, designId, token)
      tab.edit(rename('l0', 'Stored'))
      await quiet(tab)
      tab.deafen()
      tab.edit(rename('l1', 'Stored, answer lost'))
      const stored = async () => (await loadDesignRows(db, designId))?.journal.some(isSecond) ?? false
      expect(await until(stored)).toBe(true)
      const firstCode = await first.stop()
      if (process.platform !== 'win32') expect(firstCode).toBe(0)
      tab.client().disconnect()
      tab.edit(rename('l0', 'Made offline'))
      expect(tab.client().queued()).toBeGreaterThan(0)
      second = await startMain()
      await tab.reconnect(second.url)
      await quiet(tab)
      const shown = tab.client().working().toRecords()
      expect(shown.nodes.l0).toMatchObject({ name: 'Made offline' })
      expect(shown.nodes.l1).toMatchObject({ name: 'Stored, answer lost' })
      const secondCode = await second.stop()
      tab.close()
      const rows = await loadDesignRows(db, designId)
      if (!rows) throw new Error('no rows')
      if (process.platform !== 'win32') {
        expect(secondCode).toBe(0)
        expect(rows.journal).toEqual([])
        expect(rows.saved.seq).toBe(3)
        expect(rows.saved.state).toEqual(shown)
      } else {
        const persisted = storedDesign(rows)
        expect(persisted.seq).toBe(3)
        expect(persisted.design.nodes.l0).toMatchObject({ name: 'Made offline' })
        expect(persisted.design.nodes.l1).toMatchObject({ name: 'Stored, answer lost' })
      }
    } finally {
      for (const run of [first, second]) if (run?.child.exitCode === null) run.child.kill('SIGKILL')
    }
  })
})
