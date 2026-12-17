// Copy as PNG of a Board picture: its bytes as a PNG, re-encoded on a CPU surface when stored in
// another format.
import { loadCanvasKit } from '../vendor.ts'

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** A picture's bytes as a PNG: themselves when they are one already, else drawn on a CPU surface and encoded; null when they are no picture. */
export async function pictureAsPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (isPng(bytes)) return bytes
  const ck = await loadCanvasKit()
  const image = ck.MakeImageFromEncoded(bytes)
  if (!image) return null
  let surface: ReturnType<typeof ck.MakeSurface> = null
  try {
    surface = ck.MakeSurface(image.width(), image.height())
    if (!surface) return null
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    canvas.drawImage(image, 0, 0)
    const snapshot = surface.makeImageSnapshot()
    try {
      return snapshot.encodeToBytes()
    } finally {
      snapshot.delete()
    }
  } finally {
    surface?.dispose()
    image.delete()
  }
}

/** Whether bytes start as a PNG file does. */
function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)
}
