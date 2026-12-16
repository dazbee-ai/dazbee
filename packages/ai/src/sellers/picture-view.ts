// A text call's picture as its view asks: a picture wider or taller than the view's side is sent as a JPEG copy
// shrunk to fit a square of that side, on white, at quality 85, as the brand kit lab read them
// (`docs/spike/brand-kit-lab/ai.py`); a smaller one, or one whose header we can't read, is sent as it is. The copy
// is drawn with our CanvasKit build on its CPU surface, from the stored bytes.
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type PictureView, readImageHeader } from '@dazbee/schema'

/** The JPEG quality a shrunk copy is encoded at. */
const QUALITY = 85

/** The size of `size`'s ratio that fits a square of `side`; `size` itself when it already fits. */
export function fittedSize(size: { width: number; height: number }, side: number): { width: number; height: number } {
  const scale = side / Math.max(size.width, size.height)
  if (scale >= 1) return size
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }
}

/** `picture` as a text call with `view` sends it. */
export async function viewedPicture(picture: Uint8Array, view: PictureView): Promise<Uint8Array> {
  const header = readImageHeader(picture)
  if (!header) return picture
  const size = fittedSize(header, view.side)
  if (size.width === header.width && size.height === header.height) return picture
  const ck = await loadCanvasKit()
  const decoded = ck.MakeImageFromEncoded(picture)
  if (!decoded) return picture
  // Mipmaps, so a picture drawn at a fraction of its size is averaged, not sampled.
  const image = decoded.makeCopyWithDefaultMipmaps()
  const surface = ck.MakeSurface(size.width, size.height)
  try {
    if (!surface) throw new Error(`no surface of ${size.width} × ${size.height}`)
    const canvas = surface.getCanvas()
    canvas.clear(ck.WHITE)
    canvas.drawImageRectOptions(
      image,
      ck.XYWHRect(0, 0, image.width(), image.height()),
      ck.XYWHRect(0, 0, size.width, size.height),
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
    )
    const snapshot = surface.makeImageSnapshot()
    const jpeg = snapshot.encodeToBytes(ck.ImageFormat.JPEG, QUALITY)
    snapshot.delete()
    if (!jpeg) throw new Error('the picture could not be encoded')
    return jpeg
  } finally {
    surface?.dispose()
    image.delete()
    decoded.delete()
  }
}
