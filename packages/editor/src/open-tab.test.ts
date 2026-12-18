import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Client, readDesign } from '@dazbee/doc'
import { type DesignRecords, type Member, SCHEMA_VERSION } from '@dazbee/schema'

import type { LinkNotice } from './core-interface.ts'
import { type OpenTab, openTab, type OpenTabOptions } from './open-tab.ts'
import { type Locks } from './tab-copy.ts'
import { ANN, type Session, session, type TestBrowser, testBrowser } from './test-tab-copy.ts'
import { TokenRefused } from './token-source.ts'

describe('open-tab', () => {
  interface TestTab extends OpenTab {
    notices: LinkNotice[]
    reported: unknown[]
    /** Starts hearing the notices, for a tab opened with `listenLate`. */
    listen(): void
    client(): Client
    /** One step that renames `id`, as a command's step writes the store. */
    step(id: string, to: string): void
    /** The page goes: what is due written, its locks let go. */
    unload(): Promise<void>
    /** The page dies at once: nothing more is written. */
    crash(): void
  }

  interface TabOptions extends Partial<Omit<OpenTabOptions, 'token'>> {
    /** The token's member, as the server in memory reads it: Ann's unless told. */
    token?: string | (() => Promise<string>)
    /** A browser with no Web Locks. */
    noLocks?: boolean
    /** The test listens to the notices only once it calls `listen`. */
    listenLate?: boolean
  }

  let browser: TestBrowser
  const settle = (ms?: number) => browser.settle(ms)
  const opened: TestTab[] = []

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    browser = testBrowser()
  })
  afterEach(async () => {
    for (const t of opened.splice(0)) await t.close()
    browser.destroy()
    vi.useRealTimers()
  })

  /** Opens the tab in browser tab `tab` as `openTab` opens it for the editor, without waiting. */
  function opening(tab: Session, { token = 'ann', noLocks = false, listenLate = false, ...options }: TabOptions = {}) {
    const locks: Locks = browser.locks.tab()
    const reported: unknown[] = []
    const notices: LinkNotice[] = []
    const tabOpened = openTab({
      designId: 'd1',
      member: ANN,
      url: 'ws://s',
      token: typeof token === 'string' ? () => Promise.resolve(token) : token,
      socket: (url) => browser.mem.socket(url),
      indexedDB: browser.factory,
      ...(noLocks ? {} : { locks }),
      session: tab,
      random: () => 0.001,
      report: (error) => reported.push(error),
      ...options,
    }).then((t): TestTab => {
      const listen = () => void t.linkNotices.on((notice) => notices.push(notice))
      if (!listenLate) listen()
      const client = () => t.link.client() as Client
      const testTab: TestTab = {
        ...t,
        notices,
        reported,
        listen,
        client,
        step(id, to) {
          client().open()
          t.store.set('layer', id, 'name', to)
          t.link.send(client().end('Rename'))
        },
        async unload() {
          await t.close()
          browser.locks.dropAll(locks)
          await settle()
        },
        crash() {
          t.link.destroy()
          browser.locks.dropAll(locks)
        },
      }
      opened.push(testTab)
      return testTab
    })
    return { tabOpened }
  }

  /** Opens the tab and lets it connect. */
  async function tabIn(tab: Session, options?: TabOptions): Promise<TestTab> {
    const t = await opening(tab, options).tabOpened
    await settle()
    return t
  }

  const nameIn = (t: OpenTab, id: string) => readDesign(t.store).nodes[id]?.name

  /** Whether a promise is still pending after the fake time and deliveries settle. */
  async function pending(promise: Promise<unknown>) {
    let done = false
    void promise.then(
      () => (done = true),
      () => (done = true),
    )
    await settle()
    return !done
  }

  describe('opening', () => {
    it('waits for the welcome on a first visit, and opens on the server’s design once it comes', async () => {
      browser.mem.down()
      const { tabOpened } = opening(session())
      expect(await pending(tabOpened)).toBe(true)
      browser.mem.up()
      await settle(1000)
      const t = await tabOpened
      expect(t.kept).toBe(false)
      expect(nameIn(t, 'box')).toBe('Box')
      expect(t.link.status()).toBe('connected')
    })

    it('opens at once from its tab copy after a reload, offline, as the same tab, and sends its queue once', async () => {
      const tab = session()
      const a = await tabIn(tab)
      browser.mem.down()
      await settle()
      a.step('box', 'Offline')
      await settle(1000)
      const tabId = a.client().tabId()
      await a.unload()
      const b = await opening(tab).tabOpened
      expect(b.kept).toBe(true)
      expect(nameIn(b, 'box')).toBe('Offline')
      expect(b.client().tabId()).toBe(tabId)
      browser.mem.up()
      await settle(1000)
      expect(browser.mem.nameOf('box')).toBe('Offline')
      expect(browser.changeSetsOf(tabId)).toHaveLength(1)
    })
  })

  describe('synced', () => {
    it('is false while a step is open or its change set waits, and true once the server stored it (C34)', async () => {
      const t = await tabIn(session())
      expect(t.synced()).toBe(true)
      t.client().open()
      expect(t.synced()).toBe(false)
      t.store.set('layer', 'box', 'name', 'Stored')
      t.link.send(t.client().end('Rename'))
      expect(t.synced()).toBe(false)
      let storedWhenSynced: string | undefined
      t.link.onStatus(() => {
        if (t.synced() && storedWhenSynced === undefined) storedWhenSynced = browser.mem.nameOf('box')
      })
      await settle()
      expect(t.synced()).toBe(true)
      expect(storedWhenSynced).toBe('Stored')
    })
  })

  describe('fetchVersion', () => {
    it('gives a stored version read as a stored design reads, a layer the schema refuses left out and told, and null for an unknown id', async () => {
      const records = structuredClone(browser.mem.state())
      const box = records.nodes.box as { name: string } | undefined
      if (box) box.name = 'As it was'
      // A layer of a kind the schema no longer takes.
      const nodes: Record<string, unknown> = records.nodes
      nodes.gizmo = { type: 'gizmo', parentId: 'sq', index: 'a9', name: 'Gizmo', props: {} }
      browser.mem.journal.rows.versions.push({
        id: 'v1',
        kind: 'auto',
        name: '',
        description: '',
        savedBy: null,
        syncId: 's0',
        seq: 0,
        schemaVersion: SCHEMA_VERSION,
        records: records as DesignRecords,
        keep: null,
      })
      const t = await tabIn(session())
      const read = t.fetchVersion('v1')
      const unknown = t.fetchVersion('v2')
      await settle()
      const version = await read
      expect(version?.design.nodes.box?.name).toBe('As it was')
      expect(version?.design.nodes.gizmo).toBeUndefined()
      expect(version?.leftOut.map((part) => part.id)).toEqual(['gizmo'])
      expect(await unknown).toBeNull()
      // The live design is untouched.
      expect(nameIn(t, 'box')).not.toBe('As it was')
    })
  })

  describe('access', () => {
    it('is read-only for a Reviewer from the welcome, and from a kept tab copy offline', async () => {
      const tab = session()
      const viewer: Member = { userId: 'vic', workspaceId: 'w1' }
      const t = await tabIn(tab, { token: 'viewer', member: viewer })
      expect(t.access.readOnly()).toBe(true)
      expect(t.access.quiet?.()).toBe(false)
      await t.unload()
      browser.mem.down()
      const kept = await opening(tab, { token: 'viewer', member: viewer }).tabOpened
      expect(kept.kept).toBe(true)
      expect(kept.access.readOnly()).toBe(true)
    })

    it('is read-only and quiet once the API turns the member away, opened from its tab copy', async () => {
      const tab = session()
      await (await tabIn(tab)).unload()
      const t = await opening(tab, { token: () => Promise.reject(new TokenRefused()) }).tabOpened
      await settle(60_000)
      expect(t.link.ended()).toBe('refused')
      expect(t.access.readOnly()).toBe(true)
      expect(t.access.quiet?.()).toBe(true)
    })
  })

  describe('notices', () => {
    it('tells a change set the server rejected (C36), told before the editor listened', async () => {
      const tab = session()
      const a = await tabIn(tab)
      browser.mem.down()
      await settle()
      a.step('box', 'Offline')
      await settle(1000)
      await a.unload()
      // Another tab deletes the layer meanwhile.
      browser.mem.up()
      const other = browser.linkFor('bob')
      other.connect()
      await settle()
      const bob = other.client() as Client
      bob.open()
      bob.write({ op: 'delete', part: 'layer', id: 'box' })
      other.send(bob.end('Delete'))
      await settle()
      // The editor listens only once the tab opened and the welcome landed.
      const b = await tabIn(tab, { listenLate: true })
      expect(b.notices).toEqual([])
      b.listen()
      expect(b.notices).toEqual([expect.objectContaining({ kind: 'rejected', changeSetKind: 'edit' })])
      expect(nameIn(b, 'box')).toBeUndefined()
    })

    it('tells a step too big to send, puts it back and sends nothing', async () => {
      const t = await tabIn(session(), { client: { limits: { messageBytes: 200 } } })
      t.step('box', 'x'.repeat(500))
      await settle()
      expect(t.notices).toEqual([{ kind: 'tooBig', step: 'Rename' }])
      expect(nameIn(t, 'box')).toBe('Box')
      expect(browser.changeSetsOf(t.client().tabId())).toEqual([])
    })
  })

  describe('other tab copies', () => {
    /** Two pages that each made a step offline and crashed: the older renamed the box, the newer the headline. */
    async function crashedTwo() {
      const crashed = [await tabIn(session()), await tabIn(session())]
      browser.mem.down()
      await settle()
      for (const [at, page] of crashed.entries()) {
        page.step(at === 0 ? 'box' : 'headline', `From crash ${at}`)
        await settle(1000)
      }
      const ids = crashed.map((page) => page.client().tabId())
      for (const page of crashed) page.crash()
      browser.mem.up()
      return ids
    }

    it('sends crashed pages’ queues after the first welcome, each on a link of its own, then deletes their tab copies', async () => {
      const ids = await crashedTwo()
      // The newest free tab copy is taken up as this tab's; the other's work is sent on a link of its own.
      const t = await tabIn(session())
      await settle(1000)
      expect(t.client().tabId()).toBe(ids[1])
      expect([browser.mem.nameOf('box'), browser.mem.nameOf('headline')]).toEqual(['From crash 0', 'From crash 1'])
      expect(browser.changeSetsOf(ids[0] as number)).toHaveLength(1)
      expect(await browser.rows()).toEqual([t.client().tabId()])
    })
  })
})
