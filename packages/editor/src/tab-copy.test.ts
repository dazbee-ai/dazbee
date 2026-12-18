import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Client } from '@dazbee/doc'
import { testDesign } from '@dazbee/doc/test-design'
import { type DesignInput, type Member } from '@dazbee/schema'

import type { SyncLink } from './sync-link.ts'
import { OPEN_STEP_WRITE_MS, RELOAD_LOCK_WAIT_MS } from './tab-copy.ts'
import { memorySync } from './test-link.ts'
import { ANN, BOB, type Page, rename, session, type TestBrowser, testBrowser } from './test-tab-copy.ts'

describe('tab-copy', () => {
  const nameIn = (c: Client, id: string) => (c.working().get('layer', id) as { name: string } | undefined)?.name

  let browser: TestBrowser
  const settle = (ms?: number) => browser.settle(ms)
  const page: TestBrowser['page'] = (tab, member) => browser.page(tab, member)
  const openPage: TestBrowser['openPage'] = (tab, member) => browser.openPage(tab, member)
  const linkFor: TestBrowser['linkFor'] = (token, start) => browser.linkFor(token, start)
  const rows = () => browser.rows()
  const changeSetsOf = (tabId: number) => browser.changeSetsOf(tabId)

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    browser = testBrowser()
  })
  afterEach(() => {
    browser.destroy()
    vi.useRealTimers()
  })

  describe('a reload', () => {
    it('opens offline from its tab copy, as the same tab', async () => {
      const tab = session()
      const a = await page(tab)
      a.step('box', 'Kept')
      await settle()
      await a.unload()
      browser.mem.down()
      const b = await page(tab)
      expect(b.saved?.tabId).toBe(a.client().tabId())
      expect(nameIn(b.client(), 'box')).toBe('Kept')
      expect(b.link.status()).toBe('disconnected')
    })

    it('with change sets queued sends each once when it is back', async () => {
      const tab = session()
      const a = await page(tab)
      browser.mem.down()
      await settle()
      a.step('box', 'One')
      a.step('headline', 'Two')
      await settle()
      await a.unload()
      browser.mem.up()
      const b = await page(tab)
      await settle(1000)
      expect([browser.mem.nameOf('box'), browser.mem.nameOf('headline')]).toEqual(['One', 'Two'])
      expect(changeSetsOf(b.client().tabId()).map((m) => m.type === 'changes' && m.id)).toEqual([1, 2])
      expect(b.link.synced()).toBe(true)
    })

    it('with an undo waiting sends it after the step it undoes', async () => {
      const tab = session()
      const a = await page(tab)
      browser.mem.down()
      await settle()
      a.step('box', 'One')
      a.link.send(a.client().undo())
      await settle()
      await a.unload()
      browser.mem.up()
      const b = await page(tab)
      await settle(1000)
      expect(changeSetsOf(b.client().tabId()).map((m) => m.type === 'changes' && m.kind)).toEqual(['edit', 'undo'])
      expect(browser.mem.nameOf('box')).toBe('Box')
    })

    it("mid-step brings the open step's writes back as a step nobody undoes, and sends them", async () => {
      const tab = session()
      const a = await page(tab)
      a.client().open()
      a.client().write(rename('box', 'Dragging'))
      await settle(OPEN_STEP_WRITE_MS)
      a.crash()
      const b = await page(tab)
      await settle(1000)
      expect(browser.mem.nameOf('box')).toBe('Dragging')
      expect(b.client().canUndo()).toBe(false)
    })

    it("never takes up another member's tab copy, though the browser tab held it", async () => {
      const tab = session()
      const a = await page(tab)
      await a.unload()
      const bob = await page(tab, BOB)
      expect(bob.saved).toBeUndefined()
      expect(bob.client().tabId()).not.toBe(a.client().tabId())
      expect(await rows()).toEqual([a.client().tabId(), bob.client().tabId()].sort())
    })

    it('after a cancel does not send the cancelled writes', async () => {
      const tab = session()
      const a = await page(tab)
      a.client().open()
      a.client().write(rename('box', 'Cancelled'))
      await settle(OPEN_STEP_WRITE_MS)
      a.link.send(a.client().cancel())
      await settle()
      a.crash()
      await page(tab)
      await settle(1000)
      expect(browser.mem.nameOf('box')).toBe('Box')
    })
  })

  describe('writing', () => {
    it('stops writing and says so when the device is full', async () => {
      const a = await page(session())
      const stops: string[] = []
      a.kept.onStop((why) => stops.push(why))
      const put = IDBObjectStore.prototype.put
      let puts = 0
      IDBObjectStore.prototype.put = function () {
        puts++
        throw new DOMException('the device is full', 'QuotaExceededError')
      }
      try {
        a.step('box', 'One')
        await settle()
        a.step('box', 'Two')
        await settle()
      } finally {
        IDBObjectStore.prototype.put = put
      }
      expect(stops).toEqual(['full'])
      expect(a.kept.stopped()).toBe('full')
      expect(puts).toBe(1)
      // Steps still go to the server.
      expect(browser.mem.nameOf('box')).toBe('Two')
    })
  })

  describe('taking up and sending others', () => {
    /** Pages open at once that each made a step offline, in order (the last is the newest), then died. */
    async function leftOffline(steps: [Member, string, string][]) {
      const pages: Page[] = []
      for (const [member] of steps) pages.push(await page(session(), member))
      browser.mem.down()
      await settle()
      for (const [at, [, id, to]] of steps.entries()) {
        pages[at]?.step(id, to)
        await settle(1000)
      }
      for (const p of pages) p.crash()
      browser.mem.up()
      return pages
    }

    it("takes up the newest free tab copy of its member, and sends the others' work, each once", async () => {
      const [a, b, bob, c] = await leftOffline([
        [ANN, 'box', 'From A'],
        [ANN, 'headline', 'From B'],
        [BOB, 'banner-headline', 'From Bob'],
        [ANN, 'banner-box', 'From C'],
      ])
      const d = await page(session())
      expect(d.client().tabId()).toBe(c?.client().tabId())
      const notices = await d.copies.sendOthers((saved) => linkFor('ann', saved))
      await settle()
      expect([browser.mem.nameOf('box'), browser.mem.nameOf('headline'), browser.mem.nameOf('banner-box')]).toEqual([
        'From A',
        'From B',
        'From C',
      ])
      expect(browser.mem.nameOf('banner-headline')).toBe('Headline')
      for (const p of [a, b]) expect(changeSetsOf(p?.client().tabId() as number)).toHaveLength(1)
      expect(notices).toEqual([])
      // Bob's stays for Bob, D's is its own.
      expect(await rows()).toEqual([d.client().tabId(), bob?.client().tabId()].sort())
    })

    it("never takes up a tab copy whose lock is held, or another member's", async () => {
      const tab = session()
      const a = await page(tab)
      // The browser tab duplicated: a session with the same tab id, whose tab copy is still held.
      const dup = session()
      for (const [key, value] of tab.values) dup.setItem(key, value)
      const opening = openPage(dup)
      await settle()
      await settle(RELOAD_LOCK_WAIT_MS)
      const duplicate = await opening
      expect(duplicate.saved).toBeUndefined()
      expect(duplicate.client().tabId()).not.toBe(a.client().tabId())
      await settle()
      expect(dup.values.get('dazbee-tab-d1')).toBe(String(duplicate.client().tabId()))
      const bob = await page(session(), BOB)
      expect(bob.saved).toBeUndefined()
    })
  })

  describe('what a step writes (I10)', () => {
    /** The test design with 600 more layers: the big carousel's size. */
    function carousel(): DesignInput {
      const design = testDesign()
      const box = design.nodes.box as Record<string, unknown>
      for (let n = 0; n < 600; n++) {
        design.nodes[`l${n}`] = {
          ...box,
          link: `l${n}`,
          index: `b${String(n).padStart(4, '0')}`,
          name: `Layer ${n}`,
        } as never
      }
      return design
    }

    it('writes only what changed: the whole design once, then never again for a step', async () => {
      browser.mem = memorySync(carousel())
      // Bytes as IndexedDB is handed them, per write, and whether the `tab` entry is among them.
      const put = IDBObjectStore.prototype.put
      let bytes = 0
      let tabEntry = false
      IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
        bytes += JSON.stringify(value).length
        if (Array.isArray(key) && key[1] === 'tab') tabEntry = true
        return put.call(this, value, key)
      }
      let a: Page
      let bob: SyncLink
      try {
        a = await page(session())
        // The first write holds the whole design, once.
        expect(tabEntry).toBe(true)
        expect(bytes).toBeGreaterThan(100 * 1024)
        bob = linkFor('bob')
        bob.connect()
        await settle()
      } catch (error) {
        IDBObjectStore.prototype.put = put
        throw error
      }
      const measure = async (run: () => void) => {
        bytes = 0
        tabEntry = false
        run()
        await settle()
        return { bytes, tabEntry }
      }
      try {
        const other = await measure(() => {
          const c = bob.client() as Client
          c.open()
          c.write(rename('l7', 'Bob was here'))
          bob.send(c.end('Rename'))
        })
        expect(other.tabEntry).toBe(false)
        expect(other.bytes).toBeGreaterThan(0)
        expect(other.bytes).toBeLessThan(500)
        const oneValue = await measure(() => a.step('l1', 'One value'))
        expect(oneValue.tabEntry).toBe(false)
        expect(oneValue.bytes).toBeGreaterThan(0)
        expect(oneValue.bytes).toBeLessThan(1024)
        const drag = await measure(() => {
          a.client().open()
          for (let n = 0; n < 50; n++) {
            a.client().write({ op: 'set', value: { part: 'layer', id: `l${n}`, key: 'props', prop: 'x' }, to: 500 + n })
          }
          a.link.send(a.client().end('Move'))
        })
        expect(drag.tabEntry).toBe(false)
        expect(drag.bytes).toBeGreaterThan(50 * 20)
        expect(drag.bytes).toBeLessThan(20 * 1024)
      } finally {
        IDBObjectStore.prototype.put = put
      }
      expect(JSON.stringify(browser.mem.state()).length).toBeGreaterThan(100 * 1024)
    })
  })
})
