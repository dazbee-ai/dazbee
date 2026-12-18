import type { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { compactTree } from '@dazbee/doc'
import { sectionedDesign, testDesign } from '@dazbee/doc/test-design'
import { openAgentTab } from '@dazbee/editor/agent-tab'
import type { TestSocket } from '@dazbee/editor/test-link'
import { frameWarnings } from '@dazbee/export'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'
import {
  type Design,
  type DesignInput,
  parseDesign,
  type Presence,
  type ServerMessage,
  SYNC_CLOSE,
} from '@dazbee/schema'

import { MAX_DESIGN_CALLS_WAITING, MAX_TREE_BYTES } from '../limits.ts'
import { REOPENED } from '../open-design.ts'
import type { RenderThread } from '../render-queue.ts'
import type { RenderAnswer, RenderJob } from '../render-worker.ts'
import { TEST_BOTTLE_PNG, TEST_SYNC_TOKEN_MS } from '../test-api.ts'
import { type TestClient, type TestServer, testServer, textOf } from '../test-client.ts'

let server: TestServer

afterEach(async () => {
  await server.endpoint.close()
})

const FRAMES = [
  { id: 'sq', name: 'Square', width: 1080, height: 1080, x: 0, y: 0 },
  { id: 'banner', name: 'Banner', width: 320, height: 50, x: 1280, y: 0 },
]
const TOKEN_LEFT_MS = 5 * 60 * 1000
const LAUNCH = { brand: 'brand-summer', design: 'design-launch' }
const SNOW = { brand: 'brand-winter', design: 'design-snow' }

async function agentOf(options?: Parameters<TestServer['api']['addAccess']>[0], designs?: Record<string, DesignInput>) {
  server = testServer(designs ? { designs } : {})
  return server.connect(server.api.addAccess(options).token())
}

function storedDesign(designId: string): Design {
  const parsed = parseDesign(server.sync(designId).state())
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

async function refusal(agent: TestClient, tool: string, args?: Record<string, unknown>) {
  const result = await agent.call(tool, args)
  expect(result.isError).toBe(true)
  return textOf(result)
}

/** An instant fake render worker for presence checks without spawning Skia. */
function instantRenderWorker(): RenderThread {
  const listeners: ((answer: RenderAnswer) => void)[] = []
  const thread: RenderThread = {
    postMessage(job: RenderJob) {
      setImmediate(() => {
        for (const listener of listeners)
          listener({ id: job.id, png: TEST_BOTTLE_PNG, width: 4, height: 4, scale: 1, drawMs: 1 })
      })
    },
    on(event: string, listener: (answer: never) => void) {
      if (event === 'message') listeners.push(listener as (answer: RenderAnswer) => void)
      return thread
    },
    ref() {},
    unref() {},
    terminate: async () => 0,
  }
  return thread
}

describe('open_design', () => {
  it('opens the design with pages, frames, brand kit tokens and mayEdit flag for edit vs view accesses', async () => {
    const agent = await agentOf()
    expect(await agent.json('open_design', LAUNCH)).toEqual({
      name: 'Launch',
      mayEdit: true,
      pages: [{ id: 'p1', name: 'Page 1', frames: FRAMES, sections: [], connectors: [] }],
      tokens: [
        { token: 'brand:primary', name: 'Primary', value: '#FF5A36FF' },
        { token: 'brand:heading', name: 'Heading', value: 'Brand Serif' },
        {
          token: 'brand:headline',
          name: 'Headline',
          value: {
            fontFamily: 'Brand Serif',
            fontWeight: 700,
            fontStyle: 'normal',
            lineHeight: 1.1,
            letterSpacing: { unit: 'percent', value: -1 },
          },
        },
      ],
      waiting: 0,
      notices: [],
    })
    expect(server.api.syncTokenOf('sync-1')).toEqual({ designId: 'design-launch', writes: true, agent: 'test (agent)' })

    const viewOnly = await server.connect(server.api.addAccess({ writes: false }).token())
    expect(await viewOnly.json('open_design', LAUNCH)).toMatchObject({ name: 'Launch', mayEdit: false })
  })

  it('answers a design the access can’t see as not found without signing a sync token', async () => {
    const agent = await agentOf({ brandIds: ['brand-winter'] })
    expect(await refusal(agent, 'open_design', LAUNCH)).toBe('No such brand.')
    expect(await refusal(agent, 'open_design', { brand: 'brand-winter', design: 'design-launch' })).toBe(
      'There is no design “design-launch” in this brand; list_designs names them.',
    )
    expect(server.api.syncTokenOf('sync-1')).toBeUndefined()
  })

  it('hands over an access’s tab to a newer session, leaving the earlier tab intact if the newer open fails', async () => {
    server = testServer()
    const access = server.api.addAccess()
    const first = await server.connect(access.token())
    expect((await first.call('open_design', LAUNCH)).isError).toBeFalsy()

    // Failed open in a newer session must not disturb the earlier tab.
    const snow = server.sync('design-snow')
    const opening = snow.socket
    snow.socket = (url) => {
      const socket = opening(url)
      queueMicrotask(() => socket.closeWith(SYNC_CLOSE.designDeleted))
      return socket
    }
    const failing = await server.connect(access.token())
    expect((await failing.call('open_design', SNOW)).isError).toBe(true)
    expect((await first.call('read_design')).isError).toBeFalsy()

    // Successful open in a newer session takes over and closes the earlier tab.
    const second = await server.connect(access.token())
    expect((await second.call('open_design', LAUNCH)).isError).toBeFalsy()
    expect(await refusal(first, 'read_design')).toBe(
      'The design was opened again in another session of this agent, so it is closed here.',
    )
    expect(await refusal(first, 'read_design')).toBe('No design is open; call open_design first.')
    expect((await second.call('read_design')).isError).toBeFalsy()
  })

  it('refuses a newer session while the earlier session’s tab holds steps Dazbee hasn’t stored, and keeps them', async () => {
    server = testServer()
    const access = server.api.addAccess()
    const first = await server.connect(access.token())
    expect((await first.call('open_design', LAUNCH)).isError).toBeFalsy()
    const sync = server.sync('design-launch')
    sync.down()
    const renaming = first.call('run_command', { command: 'node.rename', input: { id: 'box', name: 'Kept' } })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const second = await server.connect(access.token())
    expect(await refusal(second, 'open_design', SNOW)).toBe(
      'This agent’s design in another session holds steps Dazbee hasn’t stored yet; try again once they are stored.',
    )
    sync.up()
    await renaming
    await vi.waitFor(() => expect(sync.nameOf('box')).toBe('Kept'), { timeout: 15_000 })
  })

  it('reopens after token and sync expiry (reporting undo lost once) and reports takeover if another session opened', async () => {
    server = testServer()
    const access = server.api.addAccess({ tokenMs: TOKEN_LEFT_MS })
    const agent = await server.connect(access.token())
    await agent.json('open_design', LAUNCH)
    const sync = server.sync('design-launch')
    const sockets = sync.sockets.length
    server.wait(Math.max(TOKEN_LEFT_MS, TEST_SYNC_TOKEN_MS) + 1)
    let asked = server.api.requests()
    sync.sockets.at(-1)?.closeWith(SYNC_CLOSE.tokenExpired)
    await vi.waitFor(() => expect(server.api.requests()).toBeGreaterThan(asked), { timeout: 5000 })
    await sync.settle()
    agent.token = access.token()
    const result = await agent.call('read_design')
    expect(result.isError).toBeFalsy()
    expect(JSON.parse(textOf(result))).toMatchObject({ name: 'Launch', pages: [{ frames: FRAMES }] })
    expect(result.content[1]).toEqual({ type: 'text', text: REOPENED })
    expect(sync.sockets.length).toBeGreaterThan(sockets)
    expect((await agent.call('read_design')).content).toHaveLength(1)

    // Expire again, then let a newer session take over before the first returns.
    server.wait(Math.max(TOKEN_LEFT_MS, TEST_SYNC_TOKEN_MS) + 1)
    asked = server.api.requests()
    sync.sockets.at(-1)?.closeWith(SYNC_CLOSE.tokenExpired)
    await vi.waitFor(() => expect(server.api.requests()).toBeGreaterThan(asked), { timeout: 5000 })
    await sync.settle()
    const second = await server.connect(access.token())
    expect((await second.call('open_design', LAUNCH)).isError).toBeFalsy()
    agent.token = access.token()
    expect(await refusal(agent, 'read_design')).toBe(
      'The design was opened again in another session of this agent, so it is closed here.',
    )
    expect((await second.call('read_design')).isError).toBeFalsy()
  })

  it('enforces MCP_AGENT_TABS and MCP_AGENT_TABS_PER_ACCESS, releasing slots when sessions end', async () => {
    const limits = { agentTabs: 4, agentTabsPerAccess: 2 }
    server = testServer({ limits })
    const first = server.api.addAccess()
    const second = server.api.addAccess()
    const third = server.api.addAccess()
    for (let i = 0; i < 2; i++) {
      const a = await server.connect(second.token())
      expect((await a.call('open_design', LAUNCH)).isError).toBeFalsy()
    }
    const firsts = [await server.connect(first.token()), await server.connect(first.token())]
    for (const agent of firsts) expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
    // Third tab for first access takes over its oldest.
    const takeover = await server.connect(first.token())
    expect((await takeover.call('open_design', LAUNCH)).isError).toBeFalsy()
    expect(await refusal(firsts[0] as TestClient, 'read_design')).toMatch(/opened again in another session/)
    expect((await firsts[1]?.call('read_design'))?.isError).toBeFalsy()
    // Global cap reached (4/4): third access is refused until a session terminates.
    const blocked = await server.connect(third.token())
    expect(await refusal(blocked, 'open_design', LAUNCH)).toMatch(/as many designs open for agents as it can hold/)
    await (firsts[1]?.client.transport as StreamableHTTPClientTransport).terminateSession()
    expect((await blocked.call('open_design', LAUNCH)).isError).toBeFalsy()
  })

  it('closes the tab when the design is deleted, saying so once', async () => {
    const agent = await agentOf()
    await agent.json('open_design', LAUNCH)
    const sync = server.sync('design-launch')
    sync.sockets.at(-1)?.closeWith(SYNC_CLOSE.designDeleted)
    await sync.settle()
    expect(await refusal(agent, 'read_design')).toBe(
      'The design was deleted, so it is closed; open another with open_design.',
    )
    expect(await refusal(agent, 'read_design')).toBe('No design is open; call open_design first.')
  })

  it('queues concurrent calls on the open design and refuses those past MAX_DESIGN_CALLS_WAITING', async () => {
    const agent = await agentOf()
    const release = server.api.hold()
    const calls = [
      agent.call('open_design', LAUNCH),
      agent.call('read_frame', { frame: 'sq' }),
      agent.call('read_frame', { frame: 'banner' }),
      agent.call('check_frame', { frame: 'sq' }),
      agent.call('read_design'),
    ]
    release()
    expect((await Promise.all(calls)).filter((result) => result.isError).map(textOf)).toEqual([])

    const hold = server.api.hold()
    const held = Array.from({ length: MAX_DESIGN_CALLS_WAITING }, () => agent.call('open_design', LAUNCH))
    expect(await refusal(agent, 'read_design')).toBe(
      'Other calls on the open design are still being answered; wait for their answers first.',
    )
    hold()
    for (const result of await Promise.all(held)) expect(result.isError).toBeFalsy()
  })
})

describe('close_design and read_design', () => {
  it('closes the open design, releases its slot immediately, and handles closing when none is open', async () => {
    server = testServer({ limits: { agentTabs: 1 } })
    const agent = await server.connect(server.api.addAccess().token())
    expect(await agent.json('close_design')).toEqual({ closed: false })
    expect(await refusal(agent, 'read_design')).toBe('No design is open; call open_design first.')
    await agent.json('open_design', LAUNCH)
    expect(await agent.json('close_design')).toEqual({ closed: true })
    expect(await refusal(agent, 'read_design')).toBe('No design is open; call open_design first.')
    const other = await server.connect(server.api.addAccess().token())
    expect((await other.call('open_design', LAUNCH)).isError).toBeFalsy()
  })

  it('reflects another tab’s edits and closes the design once the access loses its brand', async () => {
    server = testServer()
    const access = server.api.addAccess()
    const agent = await server.connect(access.token())
    await agent.json('open_design', LAUNCH)
    const sync = server.sync('design-launch')
    const other = await openAgentTab({
      ck: await loadCanvasKit(),
      designId: 'design-launch',
      url: 'ws://sync.test',
      token: () => Promise.resolve('bob'),
      socket: (url) => sync.socket(url),
      sources: {},
    })
    try {
      other.session.run('frame.update', { frameId: 'sq', name: 'Post' })
      await sync.settle()
      expect(await agent.json('read_design')).toMatchObject({ pages: [{ frames: [{ id: 'sq', name: 'Post' }, {}] }] })
    } finally {
      await other.close()
    }
    access.limitTo(['brand-winter'])
    expect(await refusal(agent, 'read_frame', { frame: 'sq' })).toBe(
      'This agent may no longer open the design, so it is closed.',
    )
    expect(await refusal(agent, 'read_design')).toBe('No design is open; call open_design first.')
  })

  it('lists drawn sections, connectors and stars cleanly and runs section/connector commands', async () => {
    const design = sectionedDesign()
    const tall = design.frames.tall as DesignInput['frames'][string]
    const agent = await agentOf(undefined, {
      'design-launch': {
        ...design,
        frames: { ...design.frames, tall: { ...tall, sectionId: 'gone' } },
        sections: { ...design.sections, empty: { pageId: 'p1', title: 'Empty', order: 'a2' } },
        connectors: { ...design.connectors, loose: { pageId: 'p1', from: 'gone', to: 'sq', order: 'a2' } },
      },
    })
    await agent.json('open_design', LAUNCH)
    const read = (await agent.json('read_design')) as {
      pages: { id: string; frames: Record<string, unknown>[]; sections: unknown[]; connectors: unknown[] }[]
    }
    expect(read.pages[0]?.sections).toEqual([
      { id: 'ads', title: 'Ads', frameIds: ['sq', 'story'] },
      { id: 'banners', title: 'Banners', frameIds: ['wide'] },
    ])
    expect(read.pages[0]?.connectors).toEqual([
      { id: 'sq-story', from: 'sq', to: 'story' },
      { id: 'ads-wide', from: 'ads', to: 'wide' },
    ])
    expect(read.pages[0]?.frames[1]).toMatchObject({ id: 'story', sectionId: 'ads', starred: true })
    expect(read.pages[0]?.frames[3]).not.toHaveProperty('sectionId')
    expect(read.pages[0]?.frames[3]).not.toHaveProperty('starred')

    await agent.json('run_command', {
      command: 'section.add',
      input: { pageId: 'p1', id: 'more', title: 'More', frameIds: ['tall', 'other'] },
    })
    await agent.json('run_command', {
      command: 'connector.add',
      input: { pageId: 'p1', from: 'banners', to: 'more', id: 'to-more' },
    })
    await agent.json('run_command', { command: 'frame.update', input: { frameId: 'tall', starred: true } })
    expect(storedDesign('design-launch').sections.more).toEqual({ pageId: 'p1', title: 'More', order: 'a3' })
    expect(storedDesign('design-launch').connectors['to-more']).toMatchObject({ from: 'banners', to: 'more' })
    expect(storedDesign('design-launch').frames.tall).toMatchObject({ sectionId: 'more', starred: true })
  })
})

describe('read_frame, read_layer and check_frame', () => {
  it('reads compact trees with fields/maxBytes, skips unknown fields with a note, and rejects bad inputs', async () => {
    const agent = await agentOf()
    await agent.json('open_design', LAUNCH)
    const design = storedDesign('design-launch')
    expect(await agent.json('read_frame', { frame: 'sq' })).toEqual(compactTree(design, 'sq'))
    const cut = { fields: ['x', 'fills'], maxBytes: 1024 }
    const tree = await agent.json('read_frame', { frame: 'sq', ...cut })
    expect(tree).toEqual(compactTree(design, 'sq', cut))
    expect(new TextEncoder().encode(JSON.stringify(tree)).length).toBeLessThanOrEqual(1024)

    const partial = await agent.call('read_frame', { frame: 'sq', fields: ['fontSize', 'nope'] })
    expect(partial.isError).toBeFalsy()
    expect(JSON.parse(textOf(partial)).children).toContainEqual(
      expect.objectContaining({ id: 'headline', fontSize: 84 }),
    )
    expect(partial.content.slice(1).map((block) => (block.type === 'text' ? block.text : ''))[0]).toMatch(/“nope”/)

    expect(await refusal(agent, 'read_frame', { frame: 'sq', maxBytes: MAX_TREE_BYTES + 1 })).toMatch(/^`maxBytes`/)
    expect(await refusal(agent, 'read_frame', { frame: 'nope' })).toBe(
      'The open design has no frame “nope”; read_design lists its frames.',
    )

    expect(await agent.json('read_layer', { id: 'headline' })).toEqual({
      id: 'headline',
      ...design.nodes['headline'],
      children: [],
    })
    expect(await agent.json('read_layer', { id: 'sq' })).toMatchObject({
      id: 'sq',
      type: 'frame',
      name: 'Square',
      children: ['box', 'headline'],
    })
  })

  it('check_frame matches frameWarnings (including missingFont) and checks image-filled frames', async () => {
    const design = testDesign() as {
      nodes: Record<string, { props: Record<string, unknown> }>
    }
    if (design.nodes.headline)
      design.nodes.headline.props.style = { fontFamily: 'Nowhere Sans', fontSize: 84, color: '#111111FF' }
    if (design.nodes.box)
      design.nodes.box.props = {
        ...design.nodes.box.props,
        fills: [{ type: 'image', assetId: 'asset-bottle', fit: 'fill', opacity: 1 }],
      }
    const agent = await agentOf(undefined, { 'design-launch': design as unknown as DesignInput })
    await agent.json('open_design', LAUNCH)
    const warnings = await agent.json('check_frame', { frame: 'sq' })
    const bytes = {
      fonts: loadFontFiles().map(({ family, bytes }) => ({ family, bytes })),
      fallbackFamilies: [...FALLBACK_FAMILIES],
      images: { 'asset-bottle': TEST_BOTTLE_PNG },
    }
    expect(warnings).toEqual(frameWarnings(await loadCanvasKit(), storedDesign('design-launch'), 'sq', bytes))
    expect(warnings).toContainEqual(expect.objectContaining({ layerId: 'headline', kind: 'missingFont' }))
  })
})

describe('agent presence', () => {
  async function watched(): Promise<{ agent: TestClient; bob: TestSocket }> {
    server = testServer({ startRenderWorker: instantRenderWorker })
    const agent = await server.connect(server.api.addAccess().token(), { name: 'claude', title: 'Claude' })
    expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
    const bob = server.sync('design-launch').socket('ws://sync.test/?design=design-launch')
    await new Promise<void>((resolve) => {
      bob.onopen = () => resolve()
    })
    bob.send(JSON.stringify({ type: 'hello', protocol: 1, token: 'bob', waiting: 0 }))
    return { agent, bob }
  }

  async function heard(bob: TestSocket): Promise<Extract<ServerMessage, { type: 'presence' }> | undefined> {
    await server.sync('design-launch').settle()
    return bob.got.filter((message) => message.type === 'presence').at(-1)
  }

  function shown(message: { presence: Presence } | undefined) {
    if (!message) return undefined
    const { pointer, selection, frame, note } = message.presence
    return { pointer, selection, frame, note }
  }

  async function shows(bob: TestSocket, expected: Partial<ReturnType<typeof shown>>) {
    await vi.waitFor(async () => expect(shown(await heard(bob))).toMatchObject(expected ?? {}), {
      timeout: 2000,
      interval: 20,
    })
  }

  it('emits nothing before work, then tracks edits, undo, reads, checks and renders with notes', async () => {
    const { agent, bob } = await watched()
    expect(await heard(bob)).toBeUndefined()

    expect(
      (
        await agent.call('run_command', {
          command: 'node.rename',
          input: { id: 'box', name: 'Sun' },
          note: 'Naming the\tbox',
        })
      ).isError,
    ).toBeFalsy()
    const first = await heard(bob)
    expect(first?.agent).toBe(true)
    expect(shown(first)).toEqual({ pointer: [300, 200], selection: ['box'], frame: null, note: 'Naming the box' })

    await agent.call('batch', {
      steps: [{ command: 'node.update', input: { ids: ['box'], patch: { x: 80 } } }],
      note: 'Nudging the box',
    })
    await shows(bob, { pointer: [280, 200], selection: ['box'], note: 'Nudging the box' })
    await agent.call('run_command', { command: 'node.rename', input: { id: 'headline', name: 'Title' } })
    await agent.call('undo')
    await shows(bob, { selection: ['headline'], note: undefined })

    await agent.call('read_frame', { frame: 'banner' })
    await shows(bob, { pointer: [1600, 50], selection: [], frame: 'banner', note: undefined })
    await agent.call('check_frame', { frame: 'sq' })
    await shows(bob, { pointer: [1080, 1080], frame: 'sq' })
    await agent.call('read_layer', { id: 'box' })
    await shows(bob, { pointer: [280, 200], selection: ['box'], frame: null })
    expect((await agent.call('render_frame', { frame: 'banner', maxSize: 64 })).isError).toBeFalsy()
    await shows(bob, { pointer: [1600, 50], selection: [], frame: 'banner' })
  })

  it('ignores refused steps in presence and rejects notes over 200 characters', async () => {
    const { agent, bob } = await watched()
    await agent.call('read_layer', { id: 'box' })
    await shows(bob, { selection: ['box'] })
    const failed = await agent.call('run_command', {
      command: 'node.rename',
      input: { id: 'nothing-here', name: 'Sun' },
      note: 'Naming a layer',
    })
    expect(failed.isError).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(shown(await heard(bob))).toEqual({ pointer: [300, 200], selection: ['box'], frame: null, note: undefined })

    const longNote = await agent.call('run_command', {
      command: 'node.rename',
      input: { id: 'box', name: 'Sun' },
      note: 'x'.repeat(201),
    })
    expect(longNote.isError).toBe(true)
  })
})
