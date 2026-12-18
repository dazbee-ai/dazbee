import { isDeepStrictEqual } from 'node:util'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  type CatalogEntry,
  commandCatalog,
  CommandError,
  openSession,
  readDesign,
  type Session,
  VIEW_ONLY,
} from '@dazbee/doc'
import { COMMAND_INPUTS, registerBuggyCommands, sweepWorld } from '@dazbee/doc/test-commands'
import { kindsDesign, testDesign } from '@dazbee/doc/test-design'
import { forkTestStore, openTestStore } from '@dazbee/doc/test-store'
import { seeded } from '@dazbee/doc/test-walk'
import { type AgentTab, openAgentTab } from '@dazbee/editor/agent-tab'
import type { MemorySync } from '@dazbee/editor/test-link'
import { type AgentWarning, runAgentBatchWithWarnings, whenWarned } from '@dazbee/export'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { resourceCache, textMeasure } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { brandVariables, type DesignInput, type DesignRecords, SYNC_CLOSE, type TextProps } from '@dazbee/schema'

import { REOPENED } from '../open-design.ts'
import { NOT_CONFIRMED } from '../store-wait.ts'
import { TEST_BRAND_KIT, TEST_SYNC_TOKEN_MS } from '../test-api.ts'
import { type TestClient, type TestServer, testServer, textOf } from '../test-client.ts'

let server: TestServer
const others: AgentTab[] = []

afterEach(async () => {
  for (const tab of others.splice(0)) await tab.close()
  await server.endpoint.close()
})

const TOKEN_LEFT_MS = 5 * 60 * 1000
const LAUNCH = { brand: 'brand-summer', design: 'design-launch' }
const TEXT_STYLE = { fontFamily: 'Noto Sans', fontSize: 40, color: '#111111FF' }
const CARD = [
  {
    command: 'node.create',
    as: 'card',
    input: {
      id: 'card',
      parentId: 'sq',
      layer: { type: 'box', name: 'Card', props: { x: 100, y: 200, width: 400, height: 300 } },
    },
  },
  {
    command: 'node.create',
    input: {
      id: 'card-title',
      parentId: { $ref: 'card' },
      layer: {
        type: 'text',
        name: 'Title',
        props: { x: 120, y: 220, width: 360, height: 60, text: 'New in', style: TEXT_STYLE },
      },
    },
  },
]
const BADGE = {
  id: 'badge-text',
  parentId: 'sq',
  layer: {
    type: 'text',
    name: 'Badge',
    props: { x: 120, y: 220, width: 360, height: 60, text: 'Fresh every day', style: TEXT_STYLE },
  },
}

const textNode = (id: string | undefined, y: number, fontFamily: string, text = 'Sale') => ({
  ...(id ? { id } : {}),
  parentId: 'sq',
  layer: {
    type: 'text',
    name: id ?? 'Headline',
    props: { x: 40, y, width: 600, height: 100, text, style: { fontFamily, fontSize: 48, color: '#111111FF' } },
  },
})

const run = (agent: TestClient, command: string, input: unknown) => agent.call('run_command', { command, input })
const accepted = (sync: MemorySync) => sync.journal.rows.journal.filter((e) => e.kind === 'accepted')
const changeSetsSent = (sync: MemorySync) => (sync.sockets[0]?.sent ?? []).filter((m) => m.type === 'changes')

async function connect(): Promise<TestClient> {
  server = testServer()
  return server.connect(server.api.addAccess().token())
}

async function withSecondTab(options?: Parameters<TestServer['api']['addAccess']>[0]) {
  server = testServer()
  const agent = await server.connect(server.api.addAccess(options).token())
  expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
  const sync = server.sync('design-launch')
  const other = await openAgentTab({
    ck: await loadCanvasKit(),
    designId: 'design-launch',
    url: 'ws://sync.test',
    token: () => Promise.resolve('bob'),
    socket: (url) => sync.socket(url),
    sources: {},
  })
  others.push(other)
  return { agent, sync, other }
}

function entryOf(name: string): CatalogEntry {
  const entry = commandCatalog().find((command) => command.name === name)
  if (!entry) throw new Error(`no command ${name}`)
  return entry
}

async function listed(agent: TestClient, filter?: string): Promise<string[]> {
  const result = await agent.call('list_commands', filter === undefined ? {} : { filter })
  expect(result.isError).toBeFalsy()
  return textOf(result)
    .split('\n')
    .map((line) => line.slice(0, line.indexOf(':')))
}

async function measured(props: TextProps, width: number | null = null) {
  const ck = await loadCanvasKit()
  const cache = resourceCache(ck)
  const resources = cache.resources({ fonts: loadFontFiles(), fallbackFamilies: [...FALLBACK_FAMILIES], images: {} })
  const size = textMeasure(ck, resources)(props, width)
  cache.delete()
  return size
}

describe('list_commands and describe_command', () => {
  it('lists every command except design.restore, filters case-insensitively, and handles empty matches', async () => {
    const agent = await connect()
    const names = commandCatalog()
      .map(({ name }) => name)
      .filter((name) => name !== 'design.restore')
    expect(await listed(agent)).toEqual(names)
    const rename = textOf(await agent.call('list_commands', { filter: 'node.rename' }))
    expect(rename.startsWith(`node.rename: ${entryOf('node.rename').description}`)).toBe(true)
    expect(rename).toMatch(/Input: .*\bid\b/)
    expect(await listed(agent, 'PAGE.')).toEqual([
      'page.add',
      'page.addMany',
      'page.update',
      'page.duplicate',
      'page.move',
      'page.delete',
      'frame.add',
      'section.add',
      'frame.setSection',
    ])
    expect(textOf(await agent.call('list_commands', { filter: 'restore' }))).not.toContain('design.restore:')
    expect(textOf(await agent.call('list_commands', { filter: 'no such thing' }))).toMatch(/^No command matches/)
  })

  it('describes command schemas and refuses unknown commands and design.restore with nearest suggestions', async () => {
    const agent = await connect()
    const entry = entryOf('frame.add')
    const input: Record<string, unknown> = { ...entry.input }
    delete input.$schema
    expect(await agent.json('describe_command', { command: 'frame.add' })).toEqual({ ...entry, input })
    const schema = JSON.stringify(
      (
        (await agent.json('describe_command', { command: 'node.create' })) as {
          input: { properties: { layer: unknown } }
        }
      ).input.properties.layer,
    )
    for (const prop of ['fontSize', 'fontFamily', 'align', 'shape', 'fills', 'justify'])
      expect(schema).toContain(`"${prop}"`)
    for (const command of ['node.explode', 'design.restore']) {
      const result = await agent.call('describe_command', { command })
      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain(`“${command}”`)
    }
    expect(textOf(await agent.call('describe_command', { command: 'frame.create' }))).toBe(
      'There is no command “frame.create” (the nearest are frame.update, node.create, frame.resize, frame.delete and frame.add); list_commands lists them all.',
    )
    expect(textOf(await agent.call('describe_command', { name: 'frame.add' }))).toBe(
      'Unknown argument `name` (describe_command takes command).',
    )
  })
})

describe('run_command', () => {
  it('stores changes, syncs to other tabs, and avoids false missingFont warnings on catalog fonts', async () => {
    const { agent, sync, other } = await withSecondTab()
    const renamed = await run(agent, 'node.rename', { id: 'box', name: 'Card' })
    expect(renamed.isError).toBeFalsy()
    expect(JSON.parse(textOf(renamed))).toEqual({ warnings: [] })
    expect(sync.state().nodes['box']).toMatchObject({ name: 'Card' })
    await sync.settle()
    expect(other.design().nodes['box']?.name).toBe('Card')

    const created = (await agent.json('run_command', {
      command: 'node.create',
      input: textNode(undefined, 40, 'Brand Serif'),
    })) as { warnings: AgentWarning[] }
    expect(created.warnings).toEqual([])
    const checked = (await agent.json('check_frame', { frame: 'sq' })) as AgentWarning[]
    expect(checked.filter(({ kind }) => kind === 'missingFont')).toEqual([])
  })

  it('refuses invalid inputs, wrong keys, unknown commands and design.restore without mutating state', async () => {
    const { agent, sync } = await withSecondTab()
    expect(textOf(await run(agent, 'node.rename', { id: 'nowhere', name: 'Card' }))).toMatch(
      /^node\.rename: .+; nothing was changed\.$/,
    )
    expect(textOf(await run(agent, 'node.update', { id: 'box', props: { x: 5 } }))).toBe(
      'node.update: the input takes ids and patch (and may take drawn and holders); got id and props; nothing was changed.',
    )
    const unknown =
      'There is no command “frame.create” (the nearest are frame.update, node.create, frame.resize, frame.delete and frame.add); list_commands lists them all, so nothing ran.'
    expect(textOf(await run(agent, 'frame.create', {}))).toBe(unknown)
    expect(textOf(await agent.call('batch', { steps: [...CARD, { command: 'frame.create', input: {} }] }))).toBe(
      unknown,
    )
    expect(textOf(await run(agent, 'design.restore', {}))).toMatch(/^design\.restore is a command agents can’t run/)
    expect(textOf(await agent.call('batch', { steps: [...CARD, { command: 'design.restore', input: {} }] }))).toMatch(
      /^design\.restore is a command agents can’t run/,
    )
    await sync.settle()
    expect(changeSetsSent(sync)).toHaveLength(0)
    expect(accepted(sync)).toHaveLength(0)
  })

  it('reports concurrent-edit rejections (Not kept) without mutating state', async () => {
    const { agent, sync, other } = await withSecondTab()
    const agentSocket = sync.sockets[0]
    agentSocket?.hold()
    other.session.run('node.delete', { ids: ['box'] })
    await sync.settle()
    const call = run(agent, 'node.update', { ids: ['box'], patch: { x: 5 } })
    await new Promise((resolve) => setTimeout(resolve, 60))
    agentSocket?.release()
    const result = await call
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/^Not kept: someone changed the same layers at the same time/)
    expect(sync.state().nodes['box']).toBeUndefined()
  })

  describe('with a command that faults', () => {
    registerBuggyCommands()

    it('tells a command’s fault as a tool error naming it, keeping nothing', async () => {
      const { agent, sync } = await withSecondTab()
      const result = await run(agent, 'test.throw', { id: 'box' })
      expect(result.isError).toBe(true)
      expect(textOf(result)).toMatch(/^test\.throw failed inside Dazbee, so nothing was kept/)
      expect(sync.state().nodes['box']).toMatchObject({ props: { x: 100 } })
      expect(accepted(sync)).toHaveLength(0)
    })
  })

  it('answers NOT_CONFIRMED when the design closes before the server stores a step', async () => {
    const { agent, sync } = await withSecondTab()
    const store = sync.journal.holdNext()
    const call = run(agent, 'node.rename', { id: 'box', name: 'Card' })
    await vi.waitFor(() => expect(changeSetsSent(sync)).toHaveLength(1))
    sync.sockets[0]?.closeWith(SYNC_CLOSE.designDeleted)
    const result = await call
    expect(result.isError).toBeFalsy()
    expect(result.content[1]).toEqual({ type: 'text', text: NOT_CONFIRMED })
    expect(textOf(await agent.call('read_design'))).toMatch(/^The design was deleted/)
    store()
  })

  it('refuses every write tool on a view-only access without sending changes', async () => {
    const { agent, sync } = await withSecondTab({ writes: false })
    for (const [tool, args] of [
      ['run_command', { command: 'node.rename', input: { id: 'box', name: 'Card' } }],
      ['batch', { steps: CARD }],
      ['undo', {}],
      ['redo', {}],
    ] as [string, Record<string, unknown>][]) {
      const result = await agent.call(tool, args)
      expect(result.isError).toBe(true)
      expect(textOf(result)).toBe(`${VIEW_ONLY.charAt(0).toUpperCase()}${VIEW_ONLY.slice(1)}.`)
    }
    await sync.settle()
    expect(changeSetsSent(sync)).toHaveLength(0)
  })
})

describe('batch, undo and redo', () => {
  it('waits for sync storage, matches runAgentBatchWithWarnings, and undoes/redoes atomically across tabs', async () => {
    const { agent, sync, other } = await withSecondTab()
    other.session.run('node.rename', { id: 'box', name: 'Bob’s' })
    await sync.settle()
    expect(textOf(await agent.call('undo'))).toBe('There is no step of this agent’s to undo')

    const copy = openSession(openTestStore(testDesign()))
    copy.run('node.rename', { id: 'box', name: 'Bob’s' })
    const bytes = {
      fonts: loadFontFiles().map(({ family, bytes }) => ({ family, bytes })),
      fallbackFamilies: [...FALLBACK_FAMILIES],
      images: {},
      variables: brandVariables(TEST_BRAND_KIT),
    }
    const expected = await whenWarned(
      runAgentBatchWithWarnings(await loadCanvasKit(), copy, CARD, {
        fontsLoaded: () => Promise.resolve(),
        bytes: () => bytes,
      }),
    )

    const store = sync.journal.holdNext()
    let answered = false
    const call = agent.call('batch', { steps: CARD }).finally(() => (answered = true))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(answered).toBe(false)
    store()
    const result = await call
    expect(result.isError).toBeFalsy()
    expect(JSON.parse(textOf(result))).toEqual(JSON.parse(JSON.stringify(expected)))
    await sync.settle()
    expect(other.design().nodes['card-title']?.parentId).toBe('card')

    expect(textOf(await agent.call('undo'))).toBe('Undid “add”')
    expect(sync.state().nodes['card']).toBeUndefined()
    await sync.settle()
    expect(other.design().nodes['card']).toBeUndefined()
    expect(textOf(await agent.call('redo'))).toBe('Redid “add”')
    expect(sync.state().nodes['card-title']).toMatchObject({ parentId: 'card' })
    expect(textOf(await agent.call('redo'))).toBe('There is no step of this agent’s to redo')
  })

  it('warns on missing fonts consistently with check_frame, handles image fills, and rolls back refused batches', async () => {
    const { agent, sync, other } = await withSecondTab()
    const failed = (await agent.json('batch', {
      steps: [...CARD, { command: 'node.rename', input: { id: 'nowhere', name: 'Never' } }],
    })) as { kept: boolean; steps: { ok: boolean }[] }
    expect(failed.kept).toBe(false)
    expect(failed.steps.map(({ ok }) => ok)).toEqual([true, true, false])

    const [card, title] = CARD
    const badRef = (await agent.json('batch', {
      steps: [card, { ...title, input: { ...title?.input, parentId: { $ref: 'card', field: 'id' } } }],
    })) as { kept: boolean; steps: { reason?: string }[] }
    expect(badRef.kept).toBe(false)
    expect(badRef.steps[1]?.reason).toContain('drop `field`')
    await sync.settle()
    expect(accepted(sync)).toHaveLength(0)
    expect(other.design().nodes['card']).toBeUndefined()

    const photo = {
      command: 'node.create',
      input: {
        parentId: 'sq',
        layer: {
          type: 'graphic',
          name: 'Photo',
          props: {
            x: 0,
            y: 0,
            width: 400,
            height: 400,
            shape: { kind: 'rect' },
            fills: [{ type: 'image', assetId: 'asset-bottle', fit: 'fill', opacity: 1 }],
          },
        },
      },
    }
    const answer = (await agent.json('batch', {
      steps: [
        photo,
        { command: 'node.create', input: textNode('in-catalog', 40, 'Brand Serif') },
        { command: 'node.create', input: textNode('not-in-catalog', 200, 'Nowhere Sans') },
      ],
    })) as { kept: boolean; warnings: AgentWarning[]; warningsError?: string }
    expect(answer.kept).toBe(true)
    expect(answer.warningsError).toBeUndefined()
    const catWarnings = answer.warnings.filter(({ layerId }) => layerId?.endsWith('catalog'))
    expect(catWarnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([['not-in-catalog', 'missingFont']])
    const checked = (await agent.json('check_frame', { frame: 'sq' })) as AgentWarning[]
    expect(checked.filter(({ layerId }) => layerId?.endsWith('catalog'))).toEqual(catWarnings)
  })

  it('tells that the design was reopened even when nothing is left to undo', async () => {
    server = testServer()
    const access = server.api.addAccess({ tokenMs: TOKEN_LEFT_MS })
    const agent = await server.connect(access.token())
    await agent.json('open_design', LAUNCH)
    const sync = server.sync('design-launch')
    server.wait(Math.max(TOKEN_LEFT_MS, TEST_SYNC_TOKEN_MS) + 1)
    const asked = server.api.requests()
    sync.sockets.at(-1)?.closeWith(SYNC_CLOSE.tokenExpired)
    await vi.waitFor(() => expect(server.api.requests()).toBeGreaterThan(asked), { timeout: 5000 })
    await sync.settle()
    agent.token = access.token()
    expect((await agent.call('undo')).content).toEqual([
      { type: 'text', text: 'There is no step of this agent’s to undo' },
      { type: 'text', text: REOPENED },
    ])
  })
})

describe('text effects', () => {
  it('applies, fits, clears and undoes curve, bounce, extrusion, turn, raise and image fills', async () => {
    const agent = await connect()
    await agent.json('open_design', LAUNCH)
    await run(agent, 'node.create', BADGE)
    const sync = server.sync('design-launch')
    const stored = (id = 'badge-text') => (sync.state().nodes[id] as { props?: TextProps } | undefined)?.props
    const patch = (p: Record<string, unknown>) => run(agent, 'node.update', { ids: ['badge-text'], patch: p })
    const edit = (id: string, op: Record<string, unknown>) => run(agent, 'text.edit', { id, op })
    const straight = stored() as TextProps

    const curve = { shape: 'circle', amount: 80 } as const
    expect((await patch({ curve })).isError).toBeFalsy()
    expect(stored()).toMatchObject({ x: 120, y: 220, ...(await measured({ ...straight, curve })), curve })
    expect((await patch({ curve: null })).isError).toBeFalsy()
    expect(stored()).not.toHaveProperty('curve')
    expect(textOf(await agent.call('undo'))).toBe('Undid “edit”')
    expect(stored()?.curve).toEqual(curve)
    await agent.call('undo')
    expect(stored()).toEqual(straight)

    const bounce = { style: 'random', amount: 60, seed: 4 } as const
    expect((await patch({ bounce })).isError).toBeFalsy()
    expect(stored()?.height).toBeCloseTo((await measured({ ...straight, bounce }, straight.width)).height, 2)
    expect((await edit('badge-text', { kind: 'style', at: 0, length: 1, style: { turn: -20 } })).isError).toBeFalsy()
    expect(stored()?.runs).toEqual([{ start: 0, end: 1, style: { turn: -20 } }])
    await agent.call('undo')
    expect((await patch({ bounce: null })).isError).toBeFalsy()

    const extrusion = { depth: 20, angle: 45 }
    expect((await patch({ extrusion })).isError).toBeFalsy()
    expect(stored()).toMatchObject({
      height: (await measured({ ...straight, extrusion }, straight.width)).height,
      extrusion,
    })
    expect((await patch({ extrusion: { depth: 120, angle: 45 } })).isError).toBe(true)
    expect((await patch({ extrusion: null })).isError).toBeFalsy()

    await run(agent, 'node.create', {
      ...BADGE,
      id: 'price-text',
      layer: { ...BADGE.layer, props: { ...BADGE.layer.props, text: '$99' } },
    })
    expect((await edit('price-text', { kind: 'style', at: 0, length: 1, style: { raise: 30 } })).isError).toBeFalsy()
    expect((await edit('price-text', { kind: 'insert', at: 1, text: '€' })).isError).toBeFalsy()
    expect(stored('price-text')).toMatchObject({ text: '$€99', runs: [{ start: 0, end: 2, style: { raise: 30 } }] })
    expect((await edit('price-text', { kind: 'style', at: 2, length: 2, style: { raise: 120 } })).isError).toBe(true)

    const tiled = { type: 'image', assetId: 'asset-bottle', fit: 'tile', tileScale: 0.5, opacity: 1 }
    const photo = { type: 'image', assetId: 'asset-bottle', fit: 'fill', opacity: 1 }
    const crop = { type: 'image', assetId: 'asset-bottle', fit: 'crop', opacity: 1 }
    const stops = [
      { offset: 0, color: '#FF0000FF' },
      { offset: 1, color: '#0000FFFF' },
    ]
    const gradient = { type: 'linear', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, stops }
    expect((await patch({ style: { ...TEXT_STYLE, image: tiled } })).isError).toBeFalsy()
    expect(stored()?.style).toEqual({ ...TEXT_STYLE, image: tiled })
    await edit('badge-text', { kind: 'style', at: 0, length: 5, style: { gradient } })
    await edit('badge-text', { kind: 'style', at: 0, length: 2, style: { image: photo } })
    expect(stored()?.runs).toEqual([
      { start: 0, end: 2, style: { image: photo } },
      { start: 2, end: 5, style: { gradient } },
    ])
    expect((await patch({ style: { ...TEXT_STYLE, image: crop } })).isError).toBe(true)
    expect((await edit('badge-text', { kind: 'style', at: 0, length: 2, style: { image: crop } })).isError).toBe(true)
    expect((await patch({ style: { ...TEXT_STYLE, gradient, image: photo } })).isError).toBe(true)
  })
})

describe('the command sweep', () => {
  const idsOf = (d: Pick<DesignRecords, 'pages' | 'frames' | 'nodes' | 'sections' | 'connectors'>) =>
    new Set([d.pages, d.frames, d.nodes, d.sections ?? {}, d.connectors ?? {}].flatMap(Object.keys))

  function newIdsIn(value: unknown, after: ReadonlySet<string>, before: ReadonlySet<string>): unknown {
    const names = new Map<string, string>()
    return JSON.parse(JSON.stringify(value ?? null), (_k, inner: unknown) => {
      if (typeof inner !== 'string' || before.has(inner) || !after.has(inner)) return inner
      if (!names.has(inner)) names.set(inner, `new id ${names.size + 1}`)
      return names.get(inner)
    })
  }

  function ranOn(session: Session, command: string, input: unknown, before: ReadonlySet<string>) {
    try {
      const result: unknown = session.run(command as never, input as never)
      return { result: newIdsIn(result, idsOf(session.design()), before) }
    } catch (error) {
      if (!(error instanceof CommandError)) throw error
      return { refused: `${error.command}: ${error.reason}; nothing was changed.` }
    }
  }

  it('answers what session.run gives on a copy of the design, for every command but design.restore', async () => {
    const world = openTestStore(kindsDesign())
    const made = openSession(world)
    const { random, ...inputs } = sweepWorld(made, seeded(1))
    made.destroy()
    server = testServer({
      designs: { 'design-launch': readDesign(world) as DesignInput },
      limits: { callsBurst: 10_000 },
    })
    const agent = await server.connect(server.api.addAccess().token())
    expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
    const sync = server.sync('design-launch')
    const before = idsOf(readDesign(world))
    const problems: string[] = []
    for (const [command, inputsOf] of Object.entries(COMMAND_INPUTS)) {
      if (command === 'design.restore' || !inputsOf) continue
      for (const [i, given] of inputsOf({ ...inputs, random }).entries()) {
        const input = JSON.parse(JSON.stringify(given)) as unknown
        const copy = openSession(forkTestStore(world))
        const expected = ranOn(copy, command, input, before)
        const result = await run(agent, command, input)
        const got = result.isError
          ? { refused: textOf(result) }
          : {
              result: newIdsIn(
                (JSON.parse(textOf(result)) as { result?: unknown }).result,
                idsOf(sync.state()),
                before,
              ),
            }
        if (!isDeepStrictEqual(got, expected)) problems.push(`${command} #${i}: ${JSON.stringify({ got, expected })}`)
        if (!result.isError) expect((await agent.call('undo')).isError).toBeFalsy()
        copy.destroy()
      }
    }
    expect(problems).toEqual([])
  })
})
