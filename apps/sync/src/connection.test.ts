// The sync server's connection auth, roles, token renewal, schema versions, hello/resume (I12),
// and rate/connection/size/ping limits (D3, D10, D11) over real sockets and Postgres.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { type Change, MEMBER_ROLES, SCHEMA_VERSION, SYNC_CLOSE } from '@dazbee/schema'
import { signSyncToken, SYNC_TOKEN_TTL_MS } from '@dazbee/sync-token'

import { LIMITS, type Limits } from './limits.ts'
import { BOB, changes, rename, storeSaved } from './test-saves.ts'
import { closeDatabase, pause, tokenFor } from './test-sync.ts'
import { openTab, startServer, type TestTab, typesOf, welcomeOf } from './test-tab.ts'

const servers: { destroy(): Promise<void> }[] = []
let shared: Awaited<ReturnType<typeof startServer>>

beforeAll(async () => {
  shared = await startServer()
  servers.push(shared.server)
})

afterAll(async () => {
  await Promise.all(servers.map((s) => s.destroy()))
  await closeDatabase()
})

async function started(limits: Partial<Limits> = {}, more: Parameters<typeof startServer>[0] = {}) {
  const run = await startServer({ limits: { ...LIMITS, idleMs: 0, ...limits }, ...more })
  servers.push(run.server)
  return run
}

async function joined(url: string, designId: string, token = tokenFor(designId)) {
  const tab = await openTab(url, designId)
  tab.hello(token)
  await tab.next('welcome')
  return tab
}

async function answers(tab: TestTab) {
  const from = tab.heard.length
  tab.send({ type: 'ping' })
  await tab.next('pong', from)
  return tab.closed === undefined
}

const sized = (id: number, base: number, bytes: number) => changes(id, base, [rename('l0', 'n'.repeat(bytes))])

describe('access and token lifecycle', () => {
  it('opens a design only with a valid token for it, closing invalid/expired/wrong-design/wrong-secret tokens silently', async () => {
    const design = await storeSaved()
    const other = await storeSaved()
    const tokens = [
      'not-a-token',
      tokenFor(design, { ttl: -1000 }),
      tokenFor(other),
      signSyncToken('someone-else-'.padEnd(32, 'y'), {
        designId: design,
        workspaceId: 'w',
        userId: 'u',
        role: 'editor',
        schemaVersion: SCHEMA_VERSION,
        name: 'Ann',
      }).token,
    ]
    for (const token of tokens) {
      const tab = await openTab(shared.url, design)
      tab.hello(token)
      expect(await tab.whenClosed()).toBe(SYNC_CLOSE.tokenExpired)
      expect(tab.heard).toEqual([])
    }
  })

  it('grants view access to Reviewer (rejecting writes) and edit access to Editor/Admin/Owner', async () => {
    const design = await storeSaved()
    for (const role of MEMBER_ROLES) {
      const tab = await joined(shared.url, design, tokenFor(design, { role }))
      expect(welcomeOf(tab).access).toBe(role === 'reviewer' ? 'view' : 'edit')
      if (role === 'reviewer') {
        tab.send(changes(1, 0, [rename('l0', 'No')]))
        expect(await tab.next('reject')).toMatchObject({ changeSetId: 1, reason: 'viewOnly' })
        expect(await answers(tab)).toBe(true)
      }
      tab.close()
    }
  })

  it('applies role changes via renewed token without reconnecting, and closes on cross-user/cross-design token swap', async () => {
    const design = await storeSaved()
    const other = await storeSaved()
    const tab = await joined(shared.url, design)
    tab.send(changes(1, 0, [rename('l0', 'Before')]))
    tab.send({ type: 'token', token: tokenFor(design, { role: 'reviewer' }) })
    tab.send(changes(2, 1, [rename('l0', 'While viewing')]))
    expect(await tab.next('access')).toEqual({ type: 'access', access: 'view' })
    expect(await tab.next('reject')).toMatchObject({ changeSetId: 2, reason: 'viewOnly' })
    tab.send({ type: 'token', token: tokenFor(design, { role: 'owner' }) })
    tab.send(changes(3, 1, [rename('l0', 'After')]))
    const from = tab.heard.length
    expect(await tab.next('access', from)).toEqual({ type: 'access', access: 'edit' })
    expect(await tab.next('accepted', from)).toMatchObject({ changeSetId: 3, seq: 2 })
    tab.close()

    for (const badToken of [tokenFor(design, { userId: BOB.userId }), tokenFor(other), 'not-a-token']) {
      const victim = await joined(shared.url, design)
      victim.send({ type: 'token', token: badToken })
      expect(await victim.whenClosed()).toBe(SYNC_CLOSE.tokenExpired)
    }
  })

  it('closes at token expiry without renewal and refuses messages once expired even before timers fire', async () => {
    const { url } = await started({}, { renewal: { beforeMs: 80, everyMs: 40 } })
    const design = await storeSaved()
    const expiring = await joined(url, design, tokenFor(design, { ttl: 300 }))
    expect(await expiring.whenClosed()).toBe(SYNC_CLOSE.tokenExpired)
    expect(typesOf(expiring)).toContain('token')

    const tab = await joined(shared.url, design)
    tab.send(changes(1, 0, [rename('l0', 'In time')]))
    await tab.next('accepted')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + SYNC_TOKEN_TTL_MS + 1 })
    try {
      tab.send(changes(2, 1, [rename('l0', 'Late')]))
      expect(await tab.whenClosed()).toBe(SYNC_CLOSE.tokenExpired)
    } finally {
      vi.useRealTimers()
    }
    await shared.server.designs.settled()
    expect(tab.heard.filter((m) => m.type === 'accepted')).toHaveLength(1)
  })
})

describe('schema versions and hello/resume invariants', () => {
  it('closes tabs with older/invalid schema versions (tabTooOld) and accepts newer tabs', async () => {
    const design = await storeSaved()
    for (const version of [String(SCHEMA_VERSION - 1), 'abc', null]) {
      const tab = await openTab(shared.url, design, { version })
      expect(await tab.whenClosed()).toBe(SYNC_CLOSE.tabTooOld)
      expect(tab.heard).toEqual([])
    }
    const newerToken = tokenFor(design, { schemaVersion: SCHEMA_VERSION + 1 })
    const atHello = await openTab(shared.url, design)
    atHello.hello(newerToken)
    expect(await atHello.whenClosed()).toBe(SYNC_CLOSE.tabTooOld)
    const atRenewal = await joined(shared.url, design)
    atRenewal.send({ type: 'token', token: newerToken })
    expect(await atRenewal.whenClosed()).toBe(SYNC_CLOSE.tabTooOld)

    const future = await openTab(shared.url, design, { version: SCHEMA_VERSION + 1 })
    future.hello(tokenFor(design))
    expect((await future.next('welcome')).type).toBe('welcome')
    future.close()
  })

  it('rejects missing hello timeout, early messages, missing/forged design ids (no log injection)', async () => {
    const { url, lines } = await started({ helloMs: 120 })
    const design = await storeSaved()
    const silent = await openTab(url, design)
    expect(await silent.whenClosed()).toBe(SYNC_CLOSE.protocol)
    const early = await openTab(url, design)
    early.send(changes(1, 0, [rename('l0', 'Early')]))
    expect(await early.whenClosed()).toBe(SYNC_CLOSE.protocol)
    const unnamed = await openTab(url, design, { design: null })
    expect(await unnamed.whenClosed()).toBe(SYNC_CLOSE.protocol)
    const forged = await openTab(url, design, { design: `${design}\nforged log line` })
    expect(await forged.whenClosed()).toBe(SYNC_CLOSE.protocol)
    expect(lines.some((line) => line.includes('forged'))).toBe(false)
  })

  it('replaces own resumed socket cleanly, blocks cross-member session hijack (I12), and tags agent presence', async () => {
    const design = await storeSaved()
    const ann = await joined(shared.url, design)
    const bob = await joined(shared.url, design, tokenFor(design, { userId: BOB.userId, name: 'Bob' }))
    const { syncId, tabId, secret } = welcomeOf(ann)

    // Same member resumes -> old socket replaced without emitting 'left'
    const again = await openTab(shared.url, design)
    again.hello(tokenFor(design), { syncId, tabId, seq: 0, secret })
    expect((await again.next('welcome')).tabId).toBe(tabId)
    expect(await ann.whenClosed()).toBe(SYNC_CLOSE.replaced)
    expect(bob.heard.filter((m) => m.type === 'left' && m.tabId === tabId)).toEqual([])

    // Another member holding tabId + secret gets a brand-new tab & secret (I12)
    again.close()
    await again.whenClosed()
    const hijack = await openTab(shared.url, design)
    hijack.hello(tokenFor(design, { userId: BOB.userId }), { syncId, tabId, seq: 0, secret })
    const hijackWelcome = await hijack.next('welcome')
    expect(hijackWelcome.tabId).not.toBe(tabId)
    expect(hijackWelcome.secret).not.toBe(secret)

    // Agent tab is named as agent and sends agent-marked presence to its member
    const claude = await joined(shared.url, design, tokenFor(design, { agent: 'Claude (agent)' }))
    const here = { page: 'p1', pointer: [300, 200], selection: ['box'], frame: null, note: 'Colouring' }
    claude.send({ type: 'presence', ...here })
    const heard = await bob.next('presence')
    expect(heard).toMatchObject({ tabId: welcomeOf(claude).tabId, agent: true, presence: here })
    for (const tab of [bob, hijack, claude]) tab.close()
  })
})

describe('connection limits', () => {
  it('closes only the socket exceeding message rate and applies no change set past the burst', async () => {
    const { url, server } = await started({ messagesPerSecond: 1, messageBurst: 3 })
    const design = await storeSaved()
    const calm = await joined(url, design, tokenFor(design, { userId: BOB.userId }))
    const fast = await joined(url, design)
    fast.send(changes(1, 0, [rename('l0', 'One')]))
    fast.send(changes(2, 0, [rename('l1', 'Two')]))
    fast.send(changes(3, 0, [rename('l0', 'Three')]))
    expect(await fast.whenClosed()).toBe(SYNC_CLOSE.tooManyMessages)
    expect(await answers(calm)).toBe(true)
    await server.designs.settled()
    const nodes = (server.designs.host(design)?.server()?.state().toRecords().nodes ?? {}) as Record<
      string,
      { name: string }
    >
    expect([nodes.l0?.name, nodes.l1?.name]).toEqual(['One', 'Two'])
    calm.close()
  })

  it('enforces connectionsPerMember and connectionsPerMinute, isolating agent tabs from human tabs', async () => {
    const { url } = await started({ connectionsPerMember: 1, connectionsPerMinute: 2 })
    const design = await storeSaved()
    const claude = await joined(url, design, tokenFor(design, { agent: 'Claude (agent)' }))
    const secondAgent = await openTab(url, design)
    secondAgent.hello(tokenFor(design, { agent: 'Codex (agent)' }))
    expect(await secondAgent.whenClosed()).toBe(SYNC_CLOSE.tooManyConnections)
    const thirdAgent = await openTab(url, design)
    thirdAgent.hello(tokenFor(design, { agent: 'Claude (agent)' }))
    expect(await thirdAgent.whenClosed()).toBe(SYNC_CLOSE.tooManyMessages)

    // Human tab still succeeds and frees its slot on close
    const ann = await joined(url, design)
    expect(typesOf(ann)).toContain('welcome')
    ann.close()
    await ann.whenClosed()
    await pause(50)
    const annAgain = await joined(url, design)
    expect(typesOf(annAgain)).toContain('welcome')
    for (const tab of [claude, annAgain]) tab.close()
  })

  it('enforces messageBytes, frame size (1009), nesting depth, binary frame, and pre-welcome limits', async () => {
    const { url } = await started(
      { statelessBytes: 1_000, authenticatingBytes: 3_000 },
      { host: { limits: { messageBytes: 2_000 } } },
    )
    const design = await storeSaved()
    const tab = await joined(url, design)
    tab.send(sized(1, 0, 3_000))
    expect(await tab.next('reject')).toMatchObject({ changeSetId: 1, reason: 'tooManyChanges' })
    expect(await answers(tab)).toBe(true)
    tab.send(sized(2, 0, 70 * 1024))
    expect(await tab.whenClosed()).toBe(1009)

    let deep: unknown = 1
    for (let n = 0; n < 12; n++) deep = [deep]
    const nested = await joined(url, design)
    nested.send(changes(1, 0, [{ op: 'set', value: { part: 'layer', id: 'l0', key: 'name' }, to: deep } as Change]))
    expect(await nested.whenClosed()).toBe(SYNC_CLOSE.protocol)

    const binary = await joined(url, design)
    binary.socket.send(Buffer.from(JSON.stringify({ type: 'ping' })), { binary: true })
    expect(await binary.whenClosed()).toBe(SYNC_CLOSE.protocol)

    const largeHello = await openTab(url, design)
    largeHello.send({ type: 'hello', protocol: 1, token: 'n'.repeat(2_000), waiting: 0 })
    expect(await largeHello.whenClosed()).toBe(SYNC_CLOSE.protocol)
  })

  it('keeps an idle tab connected through pings and terminates a tab that never pongs', async () => {
    const { url, lines } = await started({}, { pingEveryMs: 120 })
    const design = await storeSaved()
    const idle = await joined(url, design)
    const deaf = await openTab(url, design, { autoPong: false })
    deaf.hello(tokenFor(design, { userId: BOB.userId }))
    await deaf.next('welcome')
    expect(await deaf.whenClosed()).toBe(1006)
    expect(idle.closed).toBeUndefined()
    expect(lines.some((line) => line.includes('said nothing for two pings'))).toBe(true)
    idle.close()
  })
})
