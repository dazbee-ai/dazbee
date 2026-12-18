import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { VIEW_ONLY } from '@dazbee/doc'
import { testDesign } from '@dazbee/doc/test-design'
import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { artworks } from '@dazbee/graphics/artwork'
import { illustrationOf } from '@dazbee/graphics/illustrations'
import { stickerPicture } from '@dazbee/graphics/pictures'

import { TEST_ASSETS, TEST_CARD_SVG, TEST_LOGO_SVG } from '../test-api.ts'
import { type TestClient, type TestServer, testServer, textOf } from '../test-client.ts'

interface Layers {
  nodes: Readonly<Record<string, unknown>>
}
interface StoredLayer {
  type?: string
  name?: string
  parentId?: unknown
  index?: unknown
  link?: unknown
  bindings?: Record<string, unknown>
  props?: Record<string, unknown>
  [key: string]: unknown
}
interface Placed {
  layer: string
  box: { x: number; y: number; width: number; height: number }
  bound?: string
  colour?: string
  blend?: string
  accent?: string
  asset?: { id: string; name: string }
  warnings?: unknown[]
}
interface Painted {
  fills?: unknown
  strokes?: unknown
  bindings?: Record<string, unknown> | undefined
}
interface Found {
  graphics: { graphic: string; kind: string; set: string; styles: string[] }[]
}

const LAUNCH = { brand: 'brand-summer', design: 'design-launch' }
const MIDDLE = { frameId: 'sq', x: 540, y: 540 }
const PRIMARY = '#FF5A36FF'

let shared: TestServer
let sharedAgent: TestClient
let server: TestServer | undefined
let editors: TestEditor[] = []

beforeAll(async () => {
  shared = testServer({ limits: { callsBurst: 1000 } })
  sharedAgent = await shared.connect(shared.api.addAccess().token())
})

afterEach(async () => {
  for (const t of editors) t.end()
  editors = []
  await server?.endpoint.close()
  server = undefined
})

afterAll(async () => {
  await shared.endpoint.close()
})

async function opened(options?: Parameters<TestServer['api']['addAccess']>[0]) {
  const srv = testServer({ limits: { callsBurst: 1000 } })
  server = srv
  const agent = await srv.connect(srv.api.addAccess(options).token())
  expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
  return { srv, agent, sync: srv.sync('design-launch') }
}

async function editorOnLaunch() {
  const t = await testEditor(testDesign())
  editors.push(t)
  return t
}

const placeGraphic = (agent: TestClient, args: Record<string, unknown>) =>
  agent.json('place_graphic', { frame: 'sq', ...args }) as Promise<Placed>

const placeAsset = (agent: TestClient, args: Record<string, unknown>) =>
  agent.json('place_asset', { frame: 'sq', ...args }) as Promise<Placed>

const noteOf = (result: { content: { type: string; text?: string }[] }) =>
  result.content.slice(1).map((b) => (b.type === 'text' ? (b.text ?? '') : ''))[0]

function assetOf(id: string) {
  const asset = TEST_ASSETS.find((a) => a.id === id)
  if (!asset) throw new Error(`no test asset ${id}`)
  return asset
}

const layerOf = (design: Layers, id: string) => design.nodes[id] as StoredLayer | undefined

function childrenIn(design: Layers, id: string): string[] {
  return Object.keys(design.nodes)
    .filter((child) => layerOf(design, child)?.parentId === id)
    .sort((a, b) => (String(layerOf(design, a)?.index) < String(layerOf(design, b)?.index) ? -1 : 1))
}

function under(design: Layers, id: string): StoredLayer[] {
  return childrenIn(design, id).flatMap((child) => [layerOf(design, child) as StoredLayer, ...under(design, child)])
}

function shapeOf(design: Layers, id: string): unknown {
  const node = layerOf(design, id)
  if (!node) return undefined
  const rest: StoredLayer = { ...node }
  delete rest.parentId
  delete rest.index
  delete rest.link
  return { ...rest, children: childrenIn(design, id).map((child) => shapeOf(design, child)) }
}

function painted(design: Layers, id: string): Record<string, Painted> {
  return Object.fromEntries(
    under(design, id)
      .filter(({ type }) => type === 'graphic')
      .map(({ name, props, bindings }) => [name ?? '', { fills: props?.fills, strokes: props?.strokes, bindings }]),
  )
}

const paints = (layers: Record<string, Painted>) =>
  JSON.stringify(Object.entries(layers).map(([name, { fills, strokes }]) => [name, fills, strokes]))

function firstArtwork(
  set: string,
  filter: (tags: string[], files: Record<string, { blend?: string }>) => boolean = () => true,
): string {
  const found = artworks().find((each) => each.set === set && filter(each.tags, each.files))
  if (!found) throw new Error(`no artwork in ${set}`)
  return `${found.set}/${found.name}`
}

describe('search_graphics', () => {
  it('finds icons from both sets with exact match first, supports set/limit filters, and handles no matches', async () => {
    const { graphics: icons } = (await sharedAgent.json('search_graphics', {
      query: 'shopping cart',
      kind: 'icon',
    })) as Found
    expect(icons.slice(0, 2).map(({ graphic }) => graphic)).toEqual(['tabler/shopping-cart', 'phosphor/shopping-cart'])
    expect(icons[0]?.styles).toEqual(['outline', 'filled'])
    expect(icons[1]?.styles).toEqual(['regular', 'thin', 'light', 'bold', 'fill', 'duotone'])
    const limited = (await sharedAgent.json('search_graphics', {
      query: 'arrow',
      set: 'phosphor',
      limit: 5,
    })) as Found
    expect(limited.graphics).toHaveLength(5)
    expect(limited.graphics.every(({ set }) => set === 'phosphor')).toBe(true)
    const none = await sharedAgent.call('search_graphics', { query: 'zzqqxx' })
    expect(none.isError).toBeFalsy()
    expect(textOf(none)).toContain('No icon, sticker or illustration matches')
  })

  it('finds stickers, illustrations, artwork kinds and mixed results when unfiltered', async () => {
    const stickers = (await sharedAgent.json('search_graphics', { query: 'rocket', kind: 'sticker' })) as Found
    expect(stickers.graphics[0]).toMatchObject({ kind: 'sticker', set: 'fluent-emoji', styles: ['3d', 'flat'] })
    const scenes = (await sharedAgent.json('search_graphics', { query: 'delivery', kind: 'illustration' })) as Found
    expect(scenes.graphics[0]).toMatchObject({ graphic: 'undraw/delivery', kind: 'illustration', set: 'undraw' })
    expect(new Set(scenes.graphics.map(({ set }) => set))).toEqual(
      new Set(['undraw', 'manypixels-chromablue', 'manypixels-birdview']),
    )
    for (const [query, kind] of [
      ['gift', 'object'],
      ['rocket', '3d'],
      ['burst', 'shape'],
      ['underline', 'accent'],
      ['smoke', 'effect'],
      ['waves', 'background'],
    ] as const) {
      const { graphics } = (await sharedAgent.json('search_graphics', { query, kind })) as Found
      expect(graphics.length, kind).toBeGreaterThan(0)
      expect(graphics.every((g) => g.kind === kind)).toBe(true)
    }
    const mixed = (await sharedAgent.json('search_graphics', { query: 'heart', limit: 50 })) as Found
    expect([...new Set(mixed.graphics.map(({ kind }) => kind))]).toEqual(
      expect.arrayContaining(['icon', 'sticker', 'illustration', 'object']),
    )
  })
})

describe('place_graphic (icons and stickers)', () => {
  it('places outline, plain-hex and duotone icons with box/default sizing and single-step undo', async () => {
    const { agent, sync } = await opened()
    const before = Object.keys(sync.state().nodes)
    const bound = await placeGraphic(agent, { graphic: 'tabler/shopping-cart', colour: 'brand:primary' })
    expect(bound).toMatchObject({ bound: 'brand:primary', warnings: [] })
    for (const g of under(sync.state(), bound.layer).filter(({ type }) => type === 'graphic')) {
      expect(g.bindings).toEqual({ fill: 'brand:primary' })
      expect(g.props).toMatchObject({ fills: [{ type: 'solid', color: PRIMARY }] })
    }
    expect(textOf(await agent.call('undo'))).toMatch(/^Undid /)
    expect(Object.keys(sync.state().nodes)).toEqual(before)

    const hex = await placeGraphic(agent, { graphic: 'phosphor/star', style: 'fill', colour: '#1a2b3c' })
    expect(hex).not.toHaveProperty('bound')
    expect(under(sync.state(), hex.layer).filter(({ type }) => type === 'graphic')[0]?.props).toMatchObject({
      fills: [{ type: 'solid', color: '#1A2B3CFF' }],
    })
    const duotone = await placeGraphic(agent, { graphic: 'phosphor/star', style: 'duotone', colour: 'brand:primary' })
    const duoLayers = under(sync.state(), duotone.layer).filter(({ type }) => type === 'graphic')
    expect(duoLayers).toHaveLength(2)
    expect(duoLayers.map(({ props }) => props?.opacity ?? 1).sort()).toEqual([0.2, 1])

    const inBox = await placeGraphic(agent, {
      graphic: 'phosphor/square',
      style: 'fill',
      colour: '#000000',
      box: { x: 100, y: 200, width: 300, height: 300 },
    })
    expect(inBox.box).toEqual({ x: 137.5, y: 237.5, width: 225, height: 225 })
    const middle = await placeGraphic(agent, { graphic: 'phosphor/square', style: 'fill', colour: '#000000' })
    expect(middle.box).toEqual({ x: 438.75, y: 438.75, width: 202.5, height: 202.5 })
  })

  it('places drawing stickers un-bundled and picture stickers as deduplicated brand assets', async () => {
    const { srv, agent, sync } = await opened()
    const box = { x: 100, y: 100, width: 400, height: 400 }
    for (const [graphic, style] of [
      ['fluent-emoji/rocket', 'flat'],
      ['open-peeps/peep-standing-1', undefined],
    ] as const) {
      const placed = await placeGraphic(agent, { graphic, ...(style ? { style } : {}), box })
      expect(layerOf(sync.state(), placed.layer)).toMatchObject({ type: 'group', parentId: 'sq' })
      expect(Math.min(placed.box.x, placed.box.y)).toBeGreaterThanOrEqual(99.5)
      expect(Math.max(placed.box.x + placed.box.width, placed.box.y + placed.box.height)).toBeLessThanOrEqual(500.5)
    }
    expect(srv.api.bundled.asked).toEqual([])

    const first = await placeGraphic(agent, {
      graphic: 'fluent-emoji/rocket',
      box: { x: 100, y: 200, width: 300, height: 150 },
    })
    const again = await placeGraphic(agent, { graphic: 'fluent-emoji/rocket' })
    expect(first.asset).toEqual(again.asset)
    expect(srv.api.bundled.asked[0]?.sha256).toBe(stickerPicture('fluent-emoji', 'rocket', '3d')?.sha256)
    expect(srv.api.bundled.added).toHaveLength(1)
    expect(first.box).toEqual({ x: 175, y: 200, width: 150, height: 150 })
    expect(again.box).toEqual({ x: 324, y: 324, width: 432, height: 432 })
  })

  it('warns on unused colour/accent and refuses invalid args, unstored stickers, and view-only access', async () => {
    const { srv, agent, sync } = await opened()
    expect(
      noteOf(await agent.call('place_graphic', { frame: 'sq', graphic: 'open-doodles/coffee', colour: '#000000' })),
    ).toContain('keeps the colours')
    expect(
      noteOf(await agent.call('place_graphic', { frame: 'sq', graphic: 'open-doodles/coffee', accent: '#000000' })),
    ).toContain('accent given was left unused')

    const before = sync.state().nodes
    for (const [args, says] of [
      [{ frame: 'sq', graphic: 'tabler/no-such', colour: '#000000' }, 'search_graphics'],
      [{ frame: 'sq', graphic: 'tabler/star', style: 'bold', colour: '#000000' }, 'outline, filled'],
      [{ frame: 'sq', graphic: 'tabler/star', colour: 'brand:accent' }, 'brand:primary'],
      [{ frame: 'sq', graphic: 'tabler/star', colour: 'red' }, '`colour`'],
      [{ frame: 'sq', graphic: 'tabler/star' }, 'give colour'],
      [{ frame: 'nowhere', graphic: 'tabler/star', colour: '#000000' }, 'read_design'],
    ] as const)
      expect(textOf(await agent.call('place_graphic', { ...args }))).toContain(says)

    srv.api.bundled.stored = false
    const unstored = await agent.call('place_graphic', { frame: 'sq', graphic: 'fluent-emoji/rocket', style: '3d' })
    expect(unstored.isError).toBe(true)
    expect(textOf(unstored)).toContain('place its flat style instead')
    expect(sync.state().nodes).toEqual(before)

    const viewOnly = await srv.connect(srv.api.addAccess({ writes: false }).token())
    await viewOnly.call('open_design', LAUNCH)
    const icon = await viewOnly.call('place_graphic', { frame: 'sq', graphic: 'tabler/star', colour: '#000000' })
    expect(icon.isError).toBe(true)
    expect(textOf(icon)).toBe(`${VIEW_ONLY.charAt(0).toUpperCase()}${VIEW_ONLY.slice(1)}.`)
    const askedBefore = srv.api.bundled.asked.length
    expect((await viewOnly.call('place_graphic', { frame: 'sq', graphic: 'fluent-emoji/rocket' })).isError).toBe(true)
    expect(srv.api.bundled.asked).toHaveLength(askedBefore)
  })
})

describe('place_graphic (illustrations and artwork)', () => {
  it('places illustrations at 80% frame with hex and brand accent swaps, and refuses unstored scenes', async () => {
    const { srv, agent, sync } = await opened()
    const own = await placeGraphic(agent, { graphic: 'undraw/delivery' })
    expect(srv.api.bundled.asked[0]).toMatchObject({
      brandId: 'brand-summer',
      sha256: illustrationOf('undraw', 'delivery')?.sha256,
      tags: ['illustration', 'undraw'],
    })
    expect([own.box.x, own.box.width]).toEqual([108, expect.closeTo(864, 2)])
    expect(painted(sync.state(), own.layer).Parcel).toMatchObject({ fills: [{ type: 'solid', color: '#6C63FFFF' }] })

    const hex = await placeGraphic(agent, { graphic: 'undraw/delivery', accent: '#E4572E' })
    expect(hex).toMatchObject({ accent: '#E4572EFF', box: own.box })
    expect(paints(painted(sync.state(), hex.layer)).replaceAll('#E4572E', '#6C63FF')).toBe(
      paints(painted(sync.state(), own.layer)),
    )

    const bound = await placeGraphic(agent, { graphic: 'undraw/delivery', accent: 'brand:primary' })
    expect(bound.bound).toBe('brand:primary')
    const boundPainted = painted(sync.state(), bound.layer)
    expect(boundPainted.Parcel).toMatchObject({ fills: [{ color: PRIMARY }], bindings: { fill: 'brand:primary' } })
    expect(boundPainted.Body).toMatchObject({ strokes: [{ paint: { color: PRIMARY } }] })

    srv.api.bundled.stored = false
    const before = sync.state().nodes
    const missing = await agent.call('place_graphic', { frame: 'sq', graphic: 'undraw/delivery' })
    expect(missing.isError).toBe(true)
    expect(textOf(missing)).toBe(
      'The illustration “undraw/delivery” isn’t in Dazbee’s storage yet, so nothing was placed.',
    )
    expect(sync.state().nodes).toEqual(before)
  })

  it('places vector objects, recolours, 3D PNGs, screen/normal effects, backgrounds, and refuses unstored artwork', async () => {
    const { srv, agent, sync } = await opened()
    const obj = firstArtwork('streamline-plump')
    const own = await placeGraphic(agent, { graphic: obj })
    expect([own.box.x, own.box.width]).toEqual([expect.closeTo(324, 1), expect.closeTo(432, 1)])
    expect(painted(sync.state(), own.layer).Body).toMatchObject({ fills: [{ color: '#2859C5FF' }] })

    const twoBlue = await placeGraphic(agent, { graphic: obj, colour: '#E4572E' })
    expect(painted(sync.state(), twoBlue.layer).Light).toMatchObject({ fills: [{ color: '#F3B3A0FF' }] })

    const accent = firstArtwork('dddoodle', (tags) => tags.includes('underline'))
    const coloured = await placeGraphic(agent, { graphic: accent, colour: '#1A2B3C' })
    expect(painted(sync.state(), coloured.layer).Line).toMatchObject({ strokes: [{ paint: { color: '#1A2B3CFF' } }] })

    const bound = await placeGraphic(agent, { graphic: firstArtwork('coolshapes'), colour: 'brand:primary' })
    expect(painted(sync.state(), bound.layer).Shape).toMatchObject({
      fills: [{ color: PRIMARY }],
      bindings: { fill: 'brand:primary' },
    })

    const icon3d = await placeGraphic(agent, { graphic: firstArtwork('3dicons'), style: 'clay-iso' })
    expect(sync.state().nodes[icon3d.layer]).toMatchObject({
      type: 'graphic',
      props: { fills: [{ type: 'image', assetId: icon3d.asset?.id }] },
    })

    const light = await placeGraphic(agent, {
      graphic: firstArtwork('kenney-particles', (_, files) => files.light?.blend === 'screen'),
    })
    expect(light.blend).toBe('screen')
    expect(sync.state().nodes[light.layer]).toMatchObject({ props: { blendMode: 'screen' } })
    const smoke = await placeGraphic(agent, {
      graphic: firstArtwork('kenney-smoke', (_, files) => files.smoke?.blend === undefined),
    })
    expect(smoke.blend).toBeUndefined()

    const bg = firstArtwork('pattern-monster')
    const bare = await placeGraphic(agent, { graphic: bg, colour: 'brand:primary', backdrop: 'none' })
    expect([bare.box.x, bare.box.width]).toEqual([expect.closeTo(0, 1), expect.closeTo(1080, 1)])
    const backed = await placeGraphic(agent, { graphic: bg, backdrop: '#102030' })
    expect(
      Object.values(painted(sync.state(), backed.layer)).some(({ fills }) =>
        JSON.stringify(fills).includes('#102030FF'),
      ),
    ).toBe(true)

    expect(
      noteOf(
        await agent.call('place_graphic', {
          frame: 'sq',
          graphic: firstArtwork('streamline-kameleon'),
          colour: '#000000',
        }),
      ),
    ).toContain('colour given was left unused')

    srv.api.bundled.stored = false
    const before = sync.state().nodes
    expect((await agent.call('place_graphic', { frame: 'sq', graphic: firstArtwork('coolshapes') })).isError).toBe(true)
    expect(sync.state().nodes).toEqual(before)
  })
})

describe('place_asset', () => {
  it('places raster images and the brand kit logo matching the editor, binding only the kit logo', async () => {
    const { agent, sync } = await opened()
    const t = await editorOnLaunch()
    const bottle = await placeAsset(agent, { asset: 'asset-bottle' })
    expect(bottle).toEqual({ layer: bottle.layer, box: { x: 360, y: 270, width: 360, height: 540 }, warnings: [] })
    expect(shapeOf(sync.state(), bottle.layer)).toEqual(
      shapeOf(t.core.design(), t.core.placeImage(assetOf('asset-bottle'), MIDDLE) ?? ''),
    )
    expect(layerOf(sync.state(), bottle.layer)?.bindings ?? {}).toEqual({})

    const custom = { x: 40, y: 60, width: 500, height: 300 }
    expect((await placeAsset(agent, { asset: 'asset-bottle', box: custom })).box).toEqual(custom)

    const logo = await placeAsset(agent, { asset: 'asset-mark' })
    expect(logo).toMatchObject({ bound: 'brand:logo' })
    expect(sync.state().nodes[logo.layer]).toMatchObject({
      name: 'Logo',
      role: 'logo',
      bindings: { image: 'brand:logo' },
    })
    expect(shapeOf(sync.state(), logo.layer)).toEqual(
      shapeOf(t.core.design(), t.core.placeImage(assetOf('asset-mark'), MIDDLE, { logo: { name: 'Logo' } }) ?? ''),
    )
  })

  it('places SVGs matching the editor, scales to fit a box, and strips embedded images with a note', async () => {
    const { agent, sync } = await opened()
    const t = await editorOnLaunch()
    const logo = await placeAsset(agent, { asset: 'asset-logo' })
    const readLogo = await t.core.readSvg(TEST_LOGO_SVG, 'Logo', MIDDLE)
    expect(shapeOf(sync.state(), logo.layer)).toEqual(
      shapeOf(t.core.design(), (readLogo && t.core.placeSvg(readLogo)) ?? ''),
    )

    expect(
      (await placeAsset(agent, { asset: 'asset-logo', box: { x: 100, y: 100, width: 200, height: 200 } })).box,
    ).toMatchObject({
      y: 170,
      height: 60,
    })
    const upscaled = await placeAsset(agent, { asset: 'asset-logo', box: { x: 0, y: 0, width: 800, height: 800 } })
    const [badge = ''] = childrenIn(sync.state(), upscaled.layer)
    expect(layerOf(sync.state(), badge)?.props).toMatchObject({ y: 280, width: 240, height: 240 })

    const cardResult = await agent.call('place_asset', { frame: 'sq', asset: 'asset-card' })
    expect(cardResult.isError).toBeFalsy()
    const card = JSON.parse(textOf(cardResult)) as Placed & { leftOut: string[] }
    expect(card.leftOut).toEqual(['image'])
    expect(JSON.stringify(shapeOf(sync.state(), card.layer))).not.toContain('"image"')
    expect(noteOf(cardResult)).toContain('pictures')
    const readCard = await t.core.readSvg(TEST_CARD_SVG, 'Card', MIDDLE)
    expect(shapeOf(sync.state(), card.layer)).toEqual(
      shapeOf(t.core.design(), (readCard && t.core.placeSvg(readCard)) ?? ''),
    )
  })

  it('undoes placements in one step, reports outsideFrame warnings, and enforces validation and view-only access', async () => {
    const { srv, agent, sync } = await opened()
    for (const asset of ['asset-bottle', 'asset-mark', 'asset-logo']) {
      const before = Object.keys(sync.state().nodes)
      await placeAsset(agent, { asset })
      expect(textOf(await agent.call('undo'))).toMatch(/^Undid /)
      expect(Object.keys(sync.state().nodes)).toEqual(before)
    }
    const outside = await placeAsset(agent, {
      asset: 'asset-bottle',
      box: { x: 2000, y: 2000, width: 100, height: 100 },
    })
    expect(outside.warnings).toEqual([expect.objectContaining({ layerId: outside.layer, kind: 'outsideFrame' })])

    const before = sync.state().nodes
    expect(textOf(await agent.call('place_asset', { frame: 'sq', asset: 'asset-none' }))).toContain('list_assets')
    expect(textOf(await agent.call('place_asset', { frame: 'nowhere', asset: 'asset-bottle' }))).toContain(
      'read_design',
    )
    expect(
      textOf(
        await agent.call('place_asset', {
          frame: 'sq',
          asset: 'asset-bottle',
          box: { x: 0, y: 0, width: 0, height: 100 },
        }),
      ),
    ).toContain('`box.width`')
    expect(sync.state().nodes).toEqual(before)

    const viewOnly = await srv.connect(srv.api.addAccess({ writes: false }).token())
    await viewOnly.call('open_design', LAUNCH)
    const refused = await viewOnly.call('place_asset', { frame: 'sq', asset: 'asset-bottle' })
    expect(refused.isError).toBe(true)
    expect(textOf(refused)).toBe(`${VIEW_ONLY.charAt(0).toUpperCase()}${VIEW_ONLY.slice(1)}.`)
  })
})
