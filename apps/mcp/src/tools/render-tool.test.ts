import { Worker } from 'node:worker_threads'

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { testDesign } from '@dazbee/doc/test-design'
import { openAgentTab } from '@dazbee/editor/agent-tab'
import { agentRender } from '@dazbee/export'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { brandVariables, type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import { BIG_RENDER_FONT_BYTES, MAX_RENDER_PIXELS } from '../limits.ts'
import { type FrameRender, renderQueue, type RenderThread } from '../render-queue.ts'
import type { RenderAnswer, RenderJob } from '../render-worker.ts'
import { TEST_BOTTLE_PNG, TEST_BRAND_KIT } from '../test-api.ts'
import { type TestClient, type TestServer, testServer, textOf } from '../test-client.ts'
import { ToolRefusal } from './define-tool.ts'

const LAUNCH = { brand: 'brand-summer', design: 'design-launch' }
const BIG = { brand: 'brand-winter', design: 'design-snow' }

function withBottleAndBold(): DesignInput {
  const design = testDesign()
  const box = design.nodes.box as { props: Record<string, unknown> }
  box.props = { ...box.props, fills: [{ type: 'image', assetId: 'asset-bottle', fit: 'fill', opacity: 1 }] }
  const headline = design.nodes.headline as { props: { style: Record<string, unknown> } }
  headline.props.style = { ...headline.props.style, fontFamily: 'Brand Serif', fontWeight: 700 }
  return design
}

function bigDesign(): DesignInput {
  const design = testDesign()
  return {
    ...design,
    frames: {
      ...design.frames,
      sq: { pageId: 'p1', name: 'Square', x: 0, y: 0, order: 'a0', width: 6000, height: 6000 },
    },
  }
}

function pictureOf(result: CallToolResult) {
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
  const [image, text] = result.content
  if (image?.type !== 'image' || text?.type !== 'text') throw new Error('not an image block and a text block')
  expect(image.mimeType).toBe('image/png')
  const png = Uint8Array.from(Buffer.from(image.data, 'base64'))
  return { png, details: JSON.parse(text.text) as { frame: string; width: number; height: number; scale: number } }
}

function pngSize(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

describe('render_frame', () => {
  let server: TestServer
  let agent: TestClient
  const postedJobs: RenderJob[] = []
  let onNextPost: (() => void) | undefined

  beforeAll(async () => {
    server = testServer({
      callTimeoutMs: 120_000,
      renderTimeoutMs: 120_000,
      limits: { rendersBurst: 100 },
      designs: { 'design-launch': withBottleAndBold(), 'design-snow': bigDesign() },
      startRenderWorker: () => {
        const worker = new Worker(new URL('../render-worker.ts', import.meta.url)) as RenderThread
        const post = worker.postMessage.bind(worker)
        worker.postMessage = (job: RenderJob) => {
          postedJobs.push(job)
          post(job)
          const notify = onNextPost
          onNextPost = undefined
          notify?.()
        }
        return worker
      },
    })
    agent = await server.connect(server.api.addAccess().token())
    expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
  }, 60_000)

  afterAll(async () => {
    await server.endpoint.close()
  })

  async function expectedRender(frameId: string, maxSize: number) {
    const parsed = parseDesign(server.sync('design-launch').state())
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const bold = loadFontFiles().find((font) => font.file === 'NotoSans-Bold.ttf')
    const bytes = {
      fonts: bold ? [{ family: 'Brand Serif', bytes: bold.bytes }] : [],
      fallbackFamilies: [...FALLBACK_FAMILIES],
      images: { 'asset-bottle': TEST_BOTTLE_PNG },
      variables: brandVariables(TEST_BRAND_KIT),
    }
    return agentRender(await loadCanvasKit(), parsed.design, frameId, bytes, { maxSize }).png
  }

  it('renders a PNG matching agentRender, enforces default 1600px / 2x cap, and sends only used font faces', async () => {
    postedJobs.length = 0
    const { png, details } = pictureOf(await agent.call('render_frame', { frame: 'sq', maxSize: 300 }))
    expect(details).toEqual({ frame: 'sq', width: 300, height: 300, scale: expect.closeTo(300 / 1080, 6) })
    expect(pngSize(png)).toEqual({ width: 300, height: 300 })
    expect(png).toEqual(await expectedRender('sq', 300))

    const bold = loadFontFiles().find((font) => font.file === 'NotoSans-Bold.ttf')?.bytes
    expect(postedJobs[0]?.fonts.map((font) => [font.family, font.bytes.length])).toEqual([
      ['Brand Serif', bold?.length],
    ])

    const square = pictureOf(await agent.call('render_frame', { frame: 'sq' }))
    expect(pngSize(square.png)).toEqual({ width: 1600, height: 1600 })
    const banner = pictureOf(await agent.call('render_frame', { frame: 'banner' }))
    expect(banner.details).toEqual({ frame: 'banner', width: 640, height: 100, scale: 2 })
    expect(pngSize(banner.png)).toEqual({ width: 640, height: 100 })
  })

  it('shows another tab’s live edit and refuses out-of-range maxSize or unknown frames', async () => {
    const before = pictureOf(await agent.call('render_frame', { frame: 'sq', maxSize: 200 })).png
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
      other.session.run('frame.update', { frameId: 'sq', fills: [{ type: 'solid', color: '#0057B8FF' }] })
      await sync.settle()
      const after = pictureOf(await agent.call('render_frame', { frame: 'sq', maxSize: 200 })).png
      expect(after).not.toEqual(before)
      expect(after).toEqual(await expectedRender('sq', 200))
    } finally {
      await other.close()
    }

    for (const maxSize of [15, 8193]) {
      const bad = await agent.call('render_frame', { frame: 'sq', maxSize })
      expect(bad.isError).toBe(true)
      expect(textOf(bad)).toMatch(/^`maxSize`: /)
    }
    const nope = await agent.call('render_frame', { frame: 'nope' })
    expect(nope.isError).toBe(true)
    expect(textOf(nope)).toBe('The open design has no frame “nope”; read_design lists its frames.')
  })

  it(
    'draws on the worker thread without blocking another session, capping pixels to MAX_RENDER_PIXELS',
    { timeout: 60_000 },
    async () => {
      const bigAgent = await server.connect(server.api.addAccess().token())
      expect((await bigAgent.call('open_design', BIG)).isError).toBeFalsy()
      const onWorker = new Promise<void>((resolve) => {
        onNextPost = resolve
      })
      let drawn = false
      const rendering = bigAgent.call('render_frame', { frame: 'sq', maxSize: 8192 }).then((result) => {
        drawn = true
        return result
      })
      await onWorker
      expect((await agent.call('read_design')).isError).toBeFalsy()
      expect(drawn).toBe(false)
      const { width, height } = pngSize(pictureOf(await rendering).png)
      expect(width).toBe(height)
      expect(width * height).toBeLessThanOrEqual(MAX_RENDER_PIXELS)
      expect(width).toBeGreaterThan(4000)
    },
  )
})

describe('renderQueue', () => {
  interface FakeWorker {
    thread: RenderThread
    posted: RenderJob[]
    ended: boolean
    answer(answer: RenderAnswer): void
    fail(error: Error): void
  }

  function parsedDesign(): Design {
    const parsed = parseDesign(testDesign())
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    return parsed.design
  }

  const squareAt =
    (maxSize: number): (() => Promise<FrameRender>) =>
    async () => ({
      design: parsedDesign(),
      frameId: 'sq',
      maxSize,
      fonts: [],
      images: {},
    })

  const made = () => new Promise((resolve) => setImmediate(resolve))

  function fakeQueue(timeoutMs = 60_000) {
    const workers: FakeWorker[] = []
    const queue = renderQueue({
      waiting: 8,
      timeoutMs,
      start: () => {
        const listeners = new Map<string, ((value: never) => void)[]>()
        const tell = (event: string, value: unknown) => {
          for (const listener of listeners.get(event) ?? []) (listener as (value: unknown) => void)(value)
        }
        const worker: FakeWorker = {
          posted: [],
          ended: false,
          answer: (answer) => tell('message', answer),
          fail: (error) => tell('error', error),
          thread: {
            postMessage: (job) => void worker.posted.push(job),
            on(event: string, listener: (value: never) => void) {
              listeners.set(event, [...(listeners.get(event) ?? []), listener])
              return worker.thread
            },
            ref() {},
            unref() {},
            terminate: async () => {
              worker.ended = true
              tell('exit', 1)
              return 1
            },
          },
        }
        workers.push(worker)
        return worker.thread
      },
    })
    return { queue, workers }
  }

  const drawn = (job: RenderJob | undefined, drawMs = 5): RenderAnswer => ({
    id: job?.id ?? -1,
    png: new Uint8Array([1]),
    width: 4,
    height: 4,
    scale: 1,
    drawMs,
  })

  it('serializes jobs across accesses, reports worker drawMs, and rejects concurrent renders from one access', async () => {
    const { queue, workers } = fakeQueue()
    let makes = 0
    const counted = (maxSize: number) => () => {
      makes++
      return squareAt(maxSize)()
    }
    const first = queue.draw('ann', counted(100))
    expect(queue.busy('ann')).toBeGreaterThan(0)
    expect(queue.busy('bob')).toBe(0)
    await expect(queue.draw('ann', squareAt(100))).rejects.toThrow(
      /^Dazbee is drawing other renders; try again in \d+ seconds$/,
    )
    const second = queue.draw('bob', counted(200))
    await made()
    expect(makes).toBe(1)
    expect(workers[0]?.posted.map((job) => job.maxSize)).toEqual([100])
    workers[0]?.answer(drawn(workers[0].posted[0], 2))
    expect(await first).toMatchObject({ width: 4, ms: 2 })
    expect(queue.busy('ann')).toBe(0)
    await made()
    expect(workers[0]?.posted.map((job) => job.maxSize)).toEqual([100, 200])
    workers[0]?.answer(drawn(workers[0].posted[1], 7))
    expect(await second).toMatchObject({ ms: 7 })
    expect(workers).toHaveLength(1)
  })

  it('clamps maxSize to MAX_RENDER_PIXELS and recycles the worker after heavy image pixels or font bytes', async () => {
    const { queue, workers } = fakeQueue()
    const big = queue.draw('ann', squareAt(8192))
    await made()
    const asked = workers[0]?.posted[0]?.maxSize ?? 0
    expect(asked * asked).toBeLessThanOrEqual(MAX_RENDER_PIXELS)
    expect(asked).toBeGreaterThan(4000)
    workers[0]?.answer(drawn(workers[0].posted[0]))
    await big
    expect(workers[0]?.ended).toBe(false)

    // 6,000 × 6,000 PNG header (36M decoded pixels) triggers worker recycling.
    const header = Uint8Array.from(
      Buffer.from('89504e470d0a1a0a0000000d49484452000017700000177008060000001f15c489', 'hex'),
    )
    const heavyImg = queue.draw('ann', async () => ({ ...(await squareAt(100)()), images: { photo: header } }))
    await made()
    workers[0]?.answer(drawn(workers[0].posted[1]))
    await heavyImg
    expect(workers[0]?.ended).toBe(true)

    // Large font file also recycles worker.
    const font = { family: 'Huge Serif', bytes: new Uint8Array(BIG_RENDER_FONT_BYTES + 1) }
    const heavyFont = queue.draw('ann', async () => ({ ...(await squareAt(100)()), fonts: [font] }))
    await made()
    expect(workers).toHaveLength(2)
    workers[1]?.answer(drawn(workers[1].posted[0]))
    await heavyFont
    expect(workers[1]?.ended).toBe(true)
  })

  it('times out slow renders and slow job preparation, recovering cleanly for the next job', async () => {
    const { queue, workers } = fakeQueue(20)
    const slow = queue.draw('ann', squareAt(100))
    const next = queue.draw('bob', squareAt(100))
    await expect(slow).rejects.toThrow(ToolRefusal)
    await expect(slow).rejects.toThrow('The frame took more than 0.02 seconds to draw; ask for a smaller maxSize')
    expect(workers[0]?.ended).toBe(true)
    await made()
    workers[1]?.answer(drawn(workers[1].posted[0]))
    expect(await next).toMatchObject({ width: 4 })

    const never = queue.draw('ann', () => new Promise<FrameRender>(() => {}))
    const afterNever = queue.draw('bob', squareAt(100))
    await expect(never).rejects.toThrow('The frame took more than 0.02 seconds to draw')
    await made()
    workers[1]?.answer(drawn(workers[1].posted[1]))
    expect(await afterNever).toMatchObject({ width: 4 })
  })

  it('recovers from preparation failures, worker crashes, tooBig PNGs, and worker error answers', async () => {
    const { queue, workers } = fakeQueue()
    const badMake = queue.draw('ann', () => Promise.reject(new ToolRefusal('too many images')))
    const afterBadMake = queue.draw('bob', squareAt(100))
    await expect(badMake).rejects.toThrow('too many images')
    await made()
    workers[0]?.answer(drawn(workers[0].posted[0]))
    expect(await afterBadMake).toMatchObject({ width: 4 })

    const tooBig = queue.draw('ann', squareAt(100))
    await made()
    workers[0]?.answer({ id: workers[0].posted[1]?.id ?? -1, tooBig: true })
    await expect(tooBig).rejects.toThrow('No picture of the frame “sq” is small enough to send')
    expect(workers[0]?.ended).toBe(false)

    const workerErr = queue.draw('ann', squareAt(100))
    await made()
    workers[0]?.answer({ id: workers[0].posted[2]?.id ?? -1, error: 'RuntimeError: Aborted()' })
    await expect(workerErr).rejects.toThrow('RuntimeError: Aborted()')
    expect(workers[0]?.ended).toBe(true)

    const crashed = queue.draw('ann', squareAt(100))
    const recovered = queue.draw('bob', squareAt(100))
    await made()
    workers[1]?.fail(new Error('out of memory'))
    await expect(crashed).rejects.toThrow('out of memory')
    await made()
    workers[2]?.answer(drawn(workers[2].posted[0]))
    expect(await recovered).toMatchObject({ width: 4 })
  })

  it('refuses in-flight, waiting, and subsequent jobs once closed', async () => {
    const { queue, workers } = fakeQueue()
    const drawing = queue.draw('ann', squareAt(100))
    const waiting = queue.draw('bob', squareAt(100))
    await made()
    queue.close()
    await expect(drawing).rejects.toThrow('This server is stopping')
    await expect(waiting).rejects.toThrow('This server is stopping')
    await expect(queue.draw('cat', squareAt(100))).rejects.toThrow('This server is stopping')
    expect(workers[0]?.ended).toBe(true)
  })
})
