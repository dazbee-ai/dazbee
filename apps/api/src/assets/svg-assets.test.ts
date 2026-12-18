// SVG asset reading, hostile SVG complexity/memory/timeout/concurrency limits, embedded image safety,
// and SVG worker thread startup/timeout recovery.
import { BroadcastChannel } from 'node:worker_threads'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'
import { readImageHeader } from '@dazbee/schema'
import { svgToLayers } from '@dazbee/svg'
import { hugePath, NESTED_BLURS } from '@dazbee/svg/test-hostile-files'

import { inDrawingTurn } from '../drawing/drawing-turn.ts'
import { bigPictureSvg, png, slowPathsSvg } from '../test-files.ts'
import {
  readSvgAsset,
  startSvgThread,
  SVG_START_LIMIT_MS,
  SvgBusy,
  type SvgReader,
  svgReader,
  type SvgReaderSettings,
  SvgRefused,
  svgThumbnail,
} from './svg-assets.ts'
import { HELD_SVG_THREAD } from './test-held-svg-thread.ts'

const ck = await loadCanvasKit()

function solid(side: number, colour: [number, number, number]): Uint8Array {
  const surface = ck.MakeSurface(side, side)
  if (!surface) throw new Error('no surface')
  surface.getCanvas().clear(ck.Color(...colour, 1))
  const snapshot = surface.makeImageSnapshot()
  const bytes = snapshot.encodeToBytes()
  snapshot.delete()
  surface.delete()
  if (!bytes) throw new Error('could not encode')
  return bytes
}

function garbled(): Uint8Array {
  const bytes = png(8, 8, 'garbled')
  bytes.fill(0x55, 33)
  return bytes
}

const encoded = (text: string) => new TextEncoder().encode(text)
const SQUARE = encoded(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="9" height="9"/></svg>',
)
const dataUrl = (bytes: Uint8Array) => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`

async function pixelAt(svg: string, x: number, y: number) {
  const image = ck.MakeImageFromEncoded(await svgThumbnail(new TextEncoder().encode(svg), 100))
  if (!image) throw new Error('the thumbnail does not decode')
  const pixels = image.readPixels(x, y, {
    width: 1,
    height: 1,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  })
  image.delete()
  return [...(pixels ?? [])]
}

const rss = () => process.memoryUsage().rss / 2 ** 20

async function timed(run: () => Promise<unknown>) {
  let refused: unknown
  let last = performance.now()
  let longestGap = 0
  const ticks = setInterval(() => {
    const now = performance.now()
    longestGap = Math.max(longestGap, now - last)
    last = now
  }, 5)
  const started = performance.now()
  try {
    await run()
  } catch (error) {
    refused = error
  } finally {
    clearInterval(ticks)
  }
  return { ms: performance.now() - started, longestGap: Math.max(longestGap, performance.now() - last), refused }
}

let made: SvgReader | undefined
let channel: BroadcastChannel | undefined

function heldReader(settings: Partial<SvgReaderSettings> = {}) {
  made = svgReader({
    threadFile: new URL('./test-held-svg-thread.ts', import.meta.url),
    waitLimitMs: SVG_START_LIMIT_MS,
    ...settings,
  })
  return made
}

function heldThreads() {
  const said = { starting: 0, ready: 0 }
  const waits: (() => void)[] = []
  channel = new BroadcastChannel(HELD_SVG_THREAD)
  const go = () => channel?.postMessage('go')
  channel.onmessage = (event) => {
    const word = (event as MessageEvent).data as keyof typeof said
    said[word]++
    for (const wake of waits.splice(0)) wake()
  }
  const until = async (word: keyof typeof said, count: number) => {
    while (said[word] < count) await new Promise<void>((wake) => waits.push(wake))
  }
  return { said, until, go }
}

afterEach(async () => {
  vi.restoreAllMocks()
  await made?.end()
  made = undefined
  channel?.close()
  channel = undefined
})

describe('readSvgAsset and hostile SVG limits', () => {
  it('reads a valid SVG with thumbnail and returns null for non-SVG or malformed XML', async () => {
    expect(await startSvgThread()).toBe(true)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120.5" height="80"><rect width="9" height="9"/></svg>'
    const read = await readSvgAsset(encoded(svg), 320)
    expect(read?.header).toEqual({ contentType: 'image/svg+xml', width: 121, height: 80 })
    expect(readImageHeader(read?.png ?? new Uint8Array())).toMatchObject({ width: 320, height: 212 })
    expect(await readSvgAsset(encoded('<html><body/></html>'), 320)).toBeNull()
    expect(await readSvgAsset(encoded('<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>'), 320)).toBeNull()
  })

  it('refuses hostile complexity (nested blurs, huge path), OOM (recovering thread), and slow drawing without blocking the API', async () => {
    await readSvgAsset(SQUARE, 320)

    // Complexity limits caught before drawing, without growing main-thread RSS.
    const files = [
      [encoded(NESTED_BLURS), 'its blurs and shadows nest more than 4 deep'],
      [encoded(hugePath()), 'one of its paths has more than 250,000 points'],
    ] as const
    const beforeComplexity = rss()
    for (const [bytes, limit] of files) {
      const { refused } = await timed(() => readSvgAsset(bytes, 320))
      expect(refused).toBeInstanceOf(SvgRefused)
      expect((refused as Error).message).toBe(`This SVG file is too complex to draw: ${limit}`)
    }
    expect(rss() - beforeComplexity).toBeLessThan(100)

    // Memory ceiling terminates worker, reclaims RSS, and recovers a new thread for the next SVG.
    const beforeOom = rss()
    const oom = await timed(() => readSvgAsset(encoded(bigPictureSvg()), 320))
    expect(oom.refused).toBeInstanceOf(SvgRefused)
    expect((oom.refused as Error).message).toBe('This SVG file needs too much memory to draw')
    expect(rss() - beforeOom).toBeLessThan(100)
    expect((await readSvgAsset(SQUARE, 320))?.header.width).toBe(10)

    // Time limit cuts off slow drawing while keeping main-thread event loop responsive.
    const slowText = slowPathsSvg()
    const slow = await timed(() => readSvgAsset(encoded(slowText), 320, 400))
    expect(slow.refused).toBeInstanceOf(SvgRefused)
    expect((slow.refused as Error).message).toBe('This SVG file took more than 0.4 seconds to draw')
    const started = performance.now()
    svgToLayers(ck, slowText, { fit: 320 })
    const reading = performance.now() - started
    expect(slow.ms - 400).toBeLessThan(reading)
    expect(slow.longestGap).toBeLessThan(reading / 2)
  })

  it('refuses a 5th SVG with SvgBusy while 4 wait behind the drawing turn, then succeeds after release', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    void inDrawingTurn(() => held)
    const waiting = Array.from({ length: 4 }, (_, i) =>
      readSvgAsset(encoded(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/><!-- ${i} -->`), 32).catch(
        () => null,
      ),
    )
    await expect(readSvgAsset(SQUARE, 320)).rejects.toThrow(
      new SvgBusy('Dazbee is reading other SVG files; add this one again in a minute'),
    )
    release()
    await Promise.all(waiting)
    expect((await readSvgAsset(SQUARE, 320))?.header.width).toBe(10)
  })
})

describe('svgThumbnail embedded image safety', () => {
  it('draws valid embedded images, renders transparent for garbled-only images, and skips bad siblings without failing', async () => {
    const valid = `<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><image href="${dataUrl(solid(10, [32, 160, 96]))}" width="50" height="50"/></svg>`
    expect(await pixelAt(valid, 50, 50)).toEqual([32, 160, 96, 255])

    const onlyBad = `<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><image href="${dataUrl(garbled())}" width="50" height="50"/></svg>`
    const image = ck.MakeImageFromEncoded(await svgThumbnail(new TextEncoder().encode(onlyBad), 100))
    expect([image?.width(), image?.height()]).toEqual([100, 100])
    image?.delete()
    expect(await pixelAt(onlyBad, 50, 50)).toEqual([0, 0, 0, 0])

    const mixed = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><image href="${dataUrl(garbled())}" width="50" height="50"/><image href="${dataUrl(solid(10, [200, 40, 40]))}" x="50" width="50" height="50"/></svg>`
    expect(await pixelAt(mixed, 25, 25)).toEqual([0, 0, 0, 0])
    expect(await pixelAt(mixed, 75, 25)).toEqual([200, 40, 40, 255])
  })
})

describe('svgReader thread startup & wait limits', () => {
  it('answers SvgBusy past waitLimitMs while continuing startup, and terminates/logs threads exceeding startLimitMs', async () => {
    const threads = heldThreads()
    const waitingReader = heldReader({ waitLimitMs: 80 })
    await expect(waitingReader.read(SQUARE, 320)).rejects.toThrow(
      new SvgBusy('Dazbee is getting ready to read SVG files; add this one again in a minute'),
    )
    await threads.until('starting', 1)
    threads.go()
    await threads.until('ready', 1)
    expect((await waitingReader.read(SQUARE, 320))?.header.width).toBe(10)
    expect(threads.said.starting).toBe(1)
    await waitingReader.end()
    made = undefined
    channel?.close()
    channel = undefined

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const timedOutReader = heldReader({ startLimitMs: 80 })
    await expect(timedOutReader.read(SQUARE, 320)).rejects.toThrow(
      new SvgBusy('Dazbee is getting ready to read SVG files; add this one again in a minute'),
    )
    expect(log).toHaveBeenCalledWith(expect.stringContaining('the SVG thread was not ready in 0.08 seconds'))
    expect(await timedOutReader.start()).toBe(false)
  })
})
