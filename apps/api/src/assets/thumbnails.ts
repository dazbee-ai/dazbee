// The small copy of an image the asset library shows (#52). ADR-0010: resized copies are images we
// make and store as their own objects, never resized on the fly. CanvasKit decodes the original, as
// it does for every render.
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type AssetType, isMediaAsset, isVectorAsset, isVideoType } from '@dazbee/schema'

import { svgThumbnail } from './svg-assets.ts'

export interface Thumbnail {
  bytes: Uint8Array
  contentType: 'image/png' | 'image/jpeg'
}

/** The longest side of a thumbnail, in pixels: two library columns on a 2× screen. */
export const THUMBNAIL_SIZE = 320

/**
 * The image scaled down to fit THUMBNAIL_SIZE (never up). A JPEG stays a JPEG; PNG and WebP, which
 * can be see-through, become PNG; an SVG file is its layers drawn to fit, as a PNG; video and audio
 * assets receive a clean placeholder tile when no custom poster image was provided.
 */
export async function makeThumbnail(bytes: Uint8Array, contentType: AssetType): Promise<Thumbnail> {
  if (isVectorAsset({ contentType }))
    return { bytes: await svgThumbnail(bytes, THUMBNAIL_SIZE), contentType: 'image/png' }
  const ck = await loadCanvasKit()
  if (isMediaAsset({ contentType })) {
    const width = THUMBNAIL_SIZE
    const height = isVideoType(contentType) ? Math.round((THUMBNAIL_SIZE * 9) / 16) : THUMBNAIL_SIZE
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('could not make a surface for the media thumbnail')
    try {
      const canvas = surface.getCanvas()
      canvas.clear(ck.Color4f(0.11, 0.125, 0.145, 1))
      const snapshot = surface.makeImageSnapshot()
      const encoded = snapshot.encodeToBytes()
      snapshot.delete()
      if (!encoded) throw new Error('could not encode the media thumbnail')
      return { bytes: encoded, contentType: 'image/png' }
    } finally {
      surface.dispose()
    }
  }
  const image = ck.MakeImageFromEncoded(bytes)
  if (!image) throw new Error("CanvasKit can't decode this image")
  try {
    const scale = Math.min(1, THUMBNAIL_SIZE / Math.max(image.width(), image.height()))
    const width = Math.max(1, Math.round(image.width() * scale))
    const height = Math.max(1, Math.round(image.height() * scale))
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('could not make a surface for the thumbnail')
    try {
      // Mipmapped, so a photo several times the size shrinks without shimmering edges.
      surface
        .getCanvas()
        .drawImageRectOptions(
          image,
          ck.XYWHRect(0, 0, image.width(), image.height()),
          ck.XYWHRect(0, 0, width, height),
          ck.FilterMode.Linear,
          ck.MipmapMode.Linear,
          null,
        )
      const snapshot = surface.makeImageSnapshot()
      const jpeg = contentType === 'image/jpeg'
      const encoded = jpeg ? snapshot.encodeToBytes(ck.ImageFormat.JPEG, 82) : snapshot.encodeToBytes()
      snapshot.delete()
      if (!encoded) throw new Error('could not encode the thumbnail')
      return { bytes: encoded, contentType: jpeg ? 'image/jpeg' : 'image/png' }
    } finally {
      surface.dispose()
    }
  } finally {
    image.delete()
  }
}
