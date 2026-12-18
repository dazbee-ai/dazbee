import { gzipSync } from 'node:zlib'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Client } from '@dazbee/doc'
import { type Change, DESIGN_PARAM, type Member, SCHEMA_VERSION, SYNC_CLOSE, type SyncToken } from '@dazbee/schema'

import {
  type LinkSocket,
  openSyncLink,
  PING_EVERY_MS,
  RECONNECT_FIRST_MS,
  RECONNECT_LAST_MS,
  type SyncLink,
  type SyncLinkOptions,
} from './sync-link.ts'
import { type MemorySync, memorySync } from './test-link.ts'
import { TokenRefused, tokenSource } from './token-source.ts'

describe('sync-link', () => {
  const rename = (id: string, to: string): Change => ({ op: 'set', value: { part: 'layer', id, key: 'name' }, to })
  const nameOf = (c: Client, id: string) => (c.working().get('layer', id) as { name: string } | undefined)?.name

  let mem: MemorySync
  const links: SyncLink[] = []

  beforeEach(() => {
    vi.useFakeTimers()
    mem = memorySync()
  })
  afterEach(() => {
    for (const link of links.splice(0)) link.destroy()
    vi.useRealTimers()
  })

  /** A link to the server in memory as `token`'s member, connected. */
  async function linked(more: Partial<SyncLinkOptions> = {}, token = 'ann') {
    const link = openSyncLink({
      url: 'ws://sync.test',
      designId: 'd1',
      token: () => Promise.resolve(token),
      socket: mem.socket,
      random: () => 1,
      ...more,
    })
    links.push(link)
    link.connect()
    await mem.settle()
    return link
  }

  /** One step that renames `id`, sent through the link. */
  function step(link: SyncLink, id: string, to: string) {
    const c = link.client() as Client
    c.open()
    c.write(rename(id, to))
    link.send(c.end('Rename'))
  }

  /** Waits `ms` of fake time, and for what it set going. */
  async function wait(ms: number) {
    await vi.advanceTimersByTimeAsync(ms)
    await mem.settle()
  }

  const changeSetsSent = () => mem.sockets.flatMap((s) => s.sent.filter((m) => m.type === 'changes'))

  describe('connecting', () => {
    it('says hello as a new tab on a first visit, and makes the client from the welcome', async () => {
      const made: Client[] = []
      const link = openSyncLink({
        url: 'ws://sync.test/ws',
        designId: 'd1',
        token: () => Promise.resolve('ann'),
        socket: mem.socket,
      })
      links.push(link)
      link.onClient((c) => made.push(c))
      expect(link.client()).toBeUndefined()
      link.connect()
      await mem.settle()
      const [socket] = mem.sockets
      expect(socket?.url).toBe(`ws://sync.test/ws?schemaVersion=${SCHEMA_VERSION}&${DESIGN_PARAM}=d1`)
      expect(socket?.sent[0]).toEqual({ type: 'hello', protocol: 1, token: 'ann', waiting: 0 })
      expect(made).toEqual([link.client()])
      expect(link.status()).toBe('connected')
      expect(link.synced()).toBe(true)
      expect(nameOf(link.client() as Client, 'box')).toBe('Box')
    })

    it('opens offline at once from a saved client, and resumes as that tab', async () => {
      const first = await linked()
      step(first, 'box', 'Saved box')
      await mem.settle()
      const saved = (first.client() as Client).save()
      first.destroy()
      const link = openSyncLink({
        url: 'ws://s',
        designId: 'd1',
        token: () => Promise.resolve('ann'),
        socket: mem.socket,
        start: saved,
      })
      links.push(link)
      expect(nameOf(link.client() as Client, 'box')).toBe('Saved box')
      expect(link.status()).toBe('disconnected')
      link.connect()
      await mem.settle()
      const hello = mem.sockets.at(-1)?.sent[0]
      expect(hello).toMatchObject({ type: 'hello', resume: { tabId: saved.tabId, secret: saved.secret } })
      expect(link.client()?.tabId()).toBe(saved.tabId)
      expect(link.status()).toBe('connected')
    })
  })

  describe('a dropped connection', () => {
    it('resumes after a backoff, and sends what was made offline once', async () => {
      const link = await linked({ random: () => 0.5 })
      const tabId = link.client()?.tabId()
      mem.sockets[0]?.cut()
      await mem.settle()
      expect(link.status()).toBe('disconnected')
      step(link, 'box', 'Offline box')
      expect(changeSetsSent()).toHaveLength(0)
      await wait(RECONNECT_FIRST_MS * 0.5 - 1)
      expect(mem.sockets).toHaveLength(1)
      await wait(1)
      expect(mem.sockets).toHaveLength(2)
      expect(link.client()?.tabId()).toBe(tabId)
      expect(changeSetsSent()).toHaveLength(1)
      expect(link.synced()).toBe(true)
      expect(mem.nameOf('box')).toBe('Offline box')
    })

    it('reconnects after a close the server asks it to come back from', async () => {
      for (const code of [
        SYNC_CLOSE.tokenExpired,
        SYNC_CLOSE.tooManyMessages,
        SYNC_CLOSE.storeFailed,
        SYNC_CLOSE.serverBusy,
        1009,
      ]) {
        const link = await linked()
        const before = mem.sockets.length
        mem.sockets.at(-1)?.closeWith(code)
        await wait(RECONNECT_FIRST_MS)
        expect(mem.sockets.length, `after ${code}`).toBe(before + 1)
        expect(link.status()).toBe('connected')
        link.destroy()
      }
    })

    it('is Outdated when the server refuses a tab older than the design at hello', async () => {
      const link = await linked({}, 'old')
      await wait(RECONNECT_LAST_MS)
      expect(link.status()).toBe('Outdated')
      expect(mem.sockets).toHaveLength(1)
    })

    it('stops when the API turns the member away, and tries again when the API only failed', async () => {
      const refused = await linked({ token: () => Promise.reject(new TokenRefused()) })
      await wait(RECONNECT_LAST_MS)
      expect(refused.ended()).toBe('refused')
      expect(refused.status()).toBe('NoAccess')
      expect(mem.sockets).toHaveLength(0)
      const tries: number[] = []
      const flaky = await linked({
        token: () => {
          tries.push(Date.now())
          return tries.length < 3 ? Promise.reject(new Error('the API is down')) : Promise.resolve('ann')
        },
      })
      await wait(RECONNECT_FIRST_MS + 2 * RECONNECT_FIRST_MS)
      expect(tries).toHaveLength(3)
      expect(flaky.status()).toBe('connected')
    })

    it('drops a socket that hears nothing for two pings, and connects again', async () => {
      const link = await linked()
      const first = mem.sockets[0]
      await wait(PING_EVERY_MS)
      expect(first?.sent.at(-1)).toEqual({ type: 'ping' })
      first?.hold()
      await wait(2 * PING_EVERY_MS)
      expect(first?.closed).toBe(false)
      // The next ping finds it silent for more than two pings.
      await wait(PING_EVERY_MS)
      expect(first?.closed).toBe(true)
      await wait(RECONNECT_FIRST_MS)
      expect(mem.sockets).toHaveLength(2)
      expect(link.status()).toBe('connected')
    })
  })

  describe('sending', () => {
    it('sends 300 change sets made offline at a pace: 200 at once, then 60 a second', async () => {
      const link = await linked()
      mem.sockets[0]?.cut()
      await mem.settle()
      for (let n = 1; n <= 300; n++) step(link, 'box', `Box ${n}`)
      await wait(RECONNECT_FIRST_MS)
      expect(changeSetsSent()).toHaveLength(200)
      await wait(1000)
      expect(changeSetsSent().length).toBeGreaterThanOrEqual(259)
      expect(changeSetsSent().length).toBeLessThanOrEqual(261)
      await wait(1000)
      expect(changeSetsSent()).toHaveLength(300)
      expect(link.synced()).toBe(true)
      expect(nameOf(link.client() as Client, 'box')).toBe('Box 300')
    })

    it('answers the server asking for a fresh token', async () => {
      await linked()
      mem.sockets[0]?.deliver({ type: 'token' })
      await mem.settle()
      expect(mem.sockets[0]?.sent.at(-1)).toEqual({ type: 'token', token: 'ann' })
    })
  })

  describe('the gate', () => {
    it('holds each send until the gate lets it, in order', async () => {
      const link = await linked()
      let open = () => {}
      link.setGate(() => new Promise<void>((resolve) => (open = resolve)))
      step(link, 'box', 'One')
      await mem.settle()
      expect(changeSetsSent()).toHaveLength(0)
      expect(link.synced()).toBe(false)
      open()
      await mem.settle()
      expect(changeSetsSent()).toHaveLength(1)
      expect(mem.nameOf('box')).toBe('One')
    })
  })

  describe('frames', () => {
    it('reads gzipped frames, any message, in order with the text ones', async () => {
      // A welcome borrowed from a tab on the server in memory.
      await linked({}, 'bob')
      const welcome = mem.sockets[0]?.got[0]
      let socket: LinkSocket | undefined
      const fake = (): LinkSocket => {
        socket = { binaryType: 'blob', send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null }
        queueMicrotask(() => socket?.onopen?.())
        return socket
      }
      const link = openSyncLink({ url: 'ws://s', designId: 'd1', token: () => Promise.resolve('ann'), socket: fake })
      links.push(link)
      link.connect()
      await mem.settle()
      const zipped = (message: unknown) => {
        const bytes = gzipSync(JSON.stringify(message))
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      }
      socket?.onmessage?.({ data: zipped(welcome) })
      socket?.onmessage?.({ data: JSON.stringify({ type: 'joined', tabId: 9, name: 'Bob' }) })
      socket?.onmessage?.({ data: zipped({ type: 'joined', tabId: 10, name: 'Cy' }) })
      socket?.onmessage?.({ data: JSON.stringify({ type: 'left', tabId: 10 }) })
      await vi.waitFor(() => expect(link.client()?.tabs().get(9)).toBe('Bob'), { timeout: 3000 })
      await mem.settle()
      expect([...(link.client()?.tabs().keys() ?? [])]).not.toContain(10)
      expect(link.status()).toBe('connected')
    })

    it("ignores what an old socket hears once it connected again: the server's replaced close among it", async () => {
      const link = await linked()
      const old = mem.sockets[0]
      // The link drops the old socket itself (silence), and connects again before the server notices.
      old?.hold()
      await wait(3 * PING_EVERY_MS + RECONNECT_FIRST_MS)
      expect(mem.sockets).toHaveLength(2)
      old?.onclose?.({ code: SYNC_CLOSE.replaced, reason: '' })
      old?.release()
      await wait(RECONNECT_LAST_MS)
      expect(link.ended()).toBeNull()
      expect(link.status()).toBe('connected')
      expect(mem.sockets).toHaveLength(2)
    })
  })
})

describe('token-source', () => {
  function rig(answers: (SyncToken | Error | null)[], member?: Member) {
    let now = 0
    const fetched: number[] = []
    const fetch = () => {
      fetched.push(now)
      const answer = answers.length > 0 ? (answers.shift() as SyncToken | Error | null) : new Error('no more answers')
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
    }
    const wait = (ms: number) => {
      now += ms
      return Promise.resolve()
    }
    return { source: tokenSource({ fetch, now: () => now, wait, ...(member ? { member } : {}) }), fetched }
  }

  const ANN: Member = { userId: 'ann', workspaceId: 'w1' }
  const token = (name: string, expiresAt: number, member: Member = ANN): SyncToken => ({
    token: name,
    expiresAt: new Date(expiresAt).toISOString(),
    member,
  })
  const down = new Error('the API did not answer')

  describe('tokenSource', () => {
    it('fetches a token, and refuses at once when the first fetch fails, with no token to fall back on', async () => {
      expect(await rig([token('a', 600_000)]).source()).toBe('a')
      await expect(rig([down]).source()).rejects.toThrow('did not answer')
    })

    it('retries a failed fetch with backoff until the token it has expires, then gives up', async () => {
      const { source, fetched } = rig([token('a', 60_000), down, down, token('b', 660_000)])
      expect(await source()).toBe('a')
      expect(await source()).toBe('b')
      expect(fetched).toEqual([0, 0, 1000, 3000])

      const failing = rig([token('a', 10_000), down, down, down, down, down, token('late', 1)])
      expect(await failing.source()).toBe('a')
      await expect(failing.source()).rejects.toThrow('did not answer')
      expect(failing.fetched.at(-1)).toBeLessThan(10_000)
    })

    it('stops asking once the API says no: that ask fails at once, though the token in hand is good, and every ask after it fails without fetching', async () => {
      const { source, fetched } = rig([token('a', 600_000), null, token('b', 1_200_000)])
      expect(await source()).toBe('a')
      await expect(source()).rejects.toThrow()
      await expect(source()).rejects.toThrow()
      expect(fetched).toEqual([0, 0])
    })

    it('refuses a token for another member than the page’s, for good: someone else signed in since the page was kept (C44)', async () => {
      const { source, fetched } = rig(
        [token('bo', 60_000, { userId: 'bo', workspaceId: 'w1' }), token('ann', 60_000)],
        ANN,
      )
      await expect(source()).rejects.toThrow(TokenRefused)
      await expect(source()).rejects.toThrow(TokenRefused)
      expect(fetched).toHaveLength(1)
      const same = rig([token('ann', 60_000)], ANN)
      await expect(same.source()).resolves.toBe('ann')
    })

    it('gives every ask made while a fetch is on its way that same fetch', async () => {
      const { source, fetched } = rig([token('a', 60_000), token('b', 660_000)])
      await source()
      expect(await Promise.all([source(), source()])).toEqual(['b', 'b'])
      expect(fetched).toHaveLength(2)
    })
  })
})
