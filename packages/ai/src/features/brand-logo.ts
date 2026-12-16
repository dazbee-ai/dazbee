// The brand's logo as the brand core call is shown it, drawn as the brand kit lab drew it
// (`docs/spike/brand-kit-lab/logo.py`): an SVG file, read as layers by our SVG reader and drawn by our renderer, or a
// picture CanvasKit decodes, scaled so its longer side is `LOGO_SIDE`; trimmed to its inked pixels and laid on white
// with a margin, or on near-black when the logo itself is light. Text in an SVG is drawn with no font, so a logo whose
// words aren't outlined draws nothing, and is left out as the lab left it out.
import { renderDesign } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { MAX_SVG_BYTES } from '@dazbee/schema'
import { SvgError, svgMarkup, svgToLayers } from '@dazbee/svg'

import type { CanvasKit } from './look-grids.ts'
import type { FeatureRun } from './types.ts'

/** The logo's longer side, in pixels, before its margin. */
export const LOGO_SIDE = 1024

/** The margin round the logo, as a share of its longer side. */
const MARGIN = 0.08

/** A logo whose inked pixels are brighter than this on average, from 0 to 255, goes on the dark backdrop. */
const LIGHT = 200

/** How much of its box a light logo must ink to go on the dark backdrop, so a thin light outline stays on white. */
const INKED_SHARE = 0.02

/** The alpha above which a pixel is part of the logo's box, and above which it counts as inked, from 0 to 255. */
const IN_BOX = 8
const INKED = 128

/** The dark backdrop, RGB. */
const DARK_BACKDROP = [17, 17, 17] as const

/** Pixels drawn: RGBA, 8 bits a channel, not premultiplied, row by row. */
interface Drawn {
  width: number
  height: number
  pixels: Uint8Array
}

/**
 * The logo whose file is `bytes` as a PNG, trimmed and on its backdrop; null for bytes that are neither an SVG file our
 * reader reads nor a picture CanvasKit decodes, and for a logo that draws nothing.
 */
export async function logoPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  const ck = await loadCanvasKit()
  const drawn = isSvg(bytes) ? drawSvg(ck, bytes) : drawPicture(ck, bytes)
  return drawn ? onBackdrop(ck, drawn) : null
}

/**
 * The logo whose file is `bytes` drawn as `logoPng` draws it and stored as the job's temporary file: its key, or null
 * when it draws nothing or can't be drawn.
 */
export async function temporaryLogo(on: FeatureRun, bytes: Uint8Array): Promise<string | null> {
  try {
    const png = await logoPng(bytes)
    return png ? await on.files.saveTemporary(on.job, png, 'image/png') : null
  } catch (error) {
    console.error(JSON.stringify({ msg: 'brand scan logo not drawn', error: String(error) }))
    return null
  }
}

/** Whether the bytes are an SVG file of at most `MAX_SVG_BYTES`. */
function isSvg(bytes: Uint8Array): boolean {
  if (bytes.byteLength > MAX_SVG_BYTES) return false
  return svgMarkup(new TextDecoder().decode(bytes)) !== null
}

/** The SVG file drawn at `LOGO_SIDE` on its longer side, see-through where it draws nothing; null when unreadable. */
function drawSvg(ck: CanvasKit, bytes: Uint8Array): Drawn | null {
  const text = new TextDecoder().decode(bytes)
  let read: ReturnType<typeof svgToLayers>
  try {
    read = svgToLayers(ck, text, { fit: LOGO_SIDE })
    // Only the pictures CanvasKit decodes are drawn: the file is read again without the rest.
    const decoded = read.images.filter((image) => decodes(ck, image.bytes))
    if (decoded.length < read.images.length)
      read = svgToLayers(ck, text, { fit: LOGO_SIDE, assetIds: Object.fromEntries(decoded.map((i) => [i.key, i.key])) })
  } catch (error) {
    if (error instanceof SvgError) return null
    throw error
  }
  const width = Math.max(1, Math.round(read.width))
  const height = Math.max(1, Math.round(read.height))
  const nodes = Object.fromEntries(
    Object.entries(read.tree.nodes).map(([id, node]) => [
      id,
      id === read.root ? { ...node, parentId: 'f', index: 'a0' } : node,
    ]),
  )
  const design = {
    meta: { designId: 'logo', name: 'Logo' },
    pages: { page: { name: 'Page', order: 'a0' } },
    frames: { f: { pageId: 'page', name: 'Logo', width, height, x: 0, y: 0, order: 'a0' } },
    nodes,
  }
  const images = Object.fromEntries(read.images.map((image) => [image.key, image.bytes]))
  const { pixels } = renderDesign(ck, design, 'f', { fonts: [], fallbackFamilies: [], images })
  return { width, height, pixels }
}

/** The picture scaled so its longer side is `LOGO_SIDE`, its transparency kept; null when CanvasKit can't decode it. */
function drawPicture(ck: CanvasKit, bytes: Uint8Array): Drawn | null {
  const decoded = ck.MakeImageFromEncoded(bytes)
  if (!decoded) return null
  const image = decoded.makeCopyWithDefaultMipmaps()
  const scale = LOGO_SIDE / Math.max(image.width(), image.height())
  const width = Math.max(1, Math.round(image.width() * scale))
  const height = Math.max(1, Math.round(image.height() * scale))
  const surface = ck.MakeSurface(width, height)
  try {
    if (!surface) throw new Error('no surface for a logo')
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    canvas.drawImageRectOptions(
      image,
      ck.XYWHRect(0, 0, image.width(), image.height()),
      ck.XYWHRect(0, 0, width, height),
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
    )
    const snapshot = surface.makeImageSnapshot()
    const pixels = snapshot.readPixels(0, 0, {
      width,
      height,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    snapshot.delete()
    if (!(pixels instanceof Uint8Array)) throw new Error('CanvasKit could not read back the logo')
    return { width, height, pixels }
  } finally {
    surface?.dispose()
    image.delete()
    decoded.delete()
  }
}

/**
 * The drawn logo trimmed to its pixels more than barely seen, on white, or on near-black when its inked pixels are
 * light on average and ink more than `INKED_SHARE` of its box, with a margin of `MARGIN` of its longer side, as a PNG;
 * null when nothing is inked.
 */
function onBackdrop(ck: CanvasKit, { width, height, pixels }: Drawn): Uint8Array | null {
  const alpha = (x: number, y: number) => pixels[(y * width + x) * 4 + 3] ?? 0
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha(x, y) <= IN_BOX) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < 0) return null
  const [boxWidth, boxHeight] = [right - left + 1, bottom - top + 1]
  let [inked, bright] = [0, 0]
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const at = (y * width + x) * 4
      if ((pixels[at + 3] ?? 0) <= INKED) continue
      inked++
      bright += 0.299 * (pixels[at] ?? 0) + 0.587 * (pixels[at + 1] ?? 0) + 0.114 * (pixels[at + 2] ?? 0)
    }
  }
  if (inked === 0) return null
  const dark = bright / inked > LIGHT && inked > INKED_SHARE * boxWidth * boxHeight
  const pad = Math.round(MARGIN * Math.max(boxWidth, boxHeight))
  const image = ck.MakeImage(
    {
      width,
      height,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    },
    pixels,
    width * 4,
  )
  const surface = ck.MakeSurface(boxWidth + 2 * pad, boxHeight + 2 * pad)
  try {
    if (!image || !surface) throw new Error('no surface for a logo')
    const canvas = surface.getCanvas()
    canvas.clear(dark ? ck.Color(...DARK_BACKDROP, 1) : ck.WHITE)
    canvas.drawImage(image, pad - left, pad - top)
    const snapshot = surface.makeImageSnapshot()
    const png = snapshot.encodeToBytes()
    snapshot.delete()
    if (!png) throw new Error('CanvasKit could not encode the logo')
    return png
  } finally {
    surface?.dispose()
    image?.delete()
  }
}

/** Whether CanvasKit makes an image of the picture. */
function decodes(ck: CanvasKit, bytes: Uint8Array): boolean {
  const image = ck.MakeImageFromEncoded(bytes)
  image?.delete()
  return image !== null
}
