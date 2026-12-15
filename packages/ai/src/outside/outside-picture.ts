// The checks a picture from outside passes, from a link, a website or an agent's upload link: a PNG, JPEG or WebP
// by its header and at most `MAX_OUTSIDE_PIXELS`, or an SVG file by its markup.
import { type ImageType, MAX_SVG_BYTES, readImageHeader } from '@dazbee/schema'
import { SVG_TYPE, svgMarkup } from '@dazbee/svg'

import type { FetchedFile } from './safe-fetch.ts'

/**
 * The most pixels a picture from outside has, from a link or an agent's upload link: a 6,000 × 4,000 photo and a
 * little more. Its decode (4 bytes a pixel, and a third more for the thumbnail's mipmaps) then fits beside everything
 * else in the API's 512 MB.
 */
export const MAX_OUTSIDE_PIXELS = 25_000_000

/**
 * The type of picture the bytes are, by their header for a PNG, JPEG or WebP, or by the markup of their first
 * `MAX_SVG_BYTES` for an SVG file; null for anything else.
 */
export function pictureTypeOf(bytes: Uint8Array): ImageType | null {
  const header = readImageHeader(bytes)
  if (header) return header.contentType
  return svgMarkup(Buffer.from(bytes.subarray(0, MAX_SVG_BYTES + 1)).toString('utf8')) ? SVG_TYPE : null
}

/**
 * The type of picture the file is, read from its bytes: a PNG, JPEG or WebP by its header, at most
 * `MAX_OUTSIDE_PIXELS`, or an SVG file by its markup, at most `MAX_SVG_BYTES`. It throws what `refused` makes of a
 * sentence for anything else, saying what the site sent when that is a media type.
 */
export function outsidePictureType(
  { bytes, contentType }: Pick<FetchedFile, 'bytes' | 'contentType'>,
  refused: (message: string) => Error,
): ImageType {
  const header = readImageHeader(bytes)
  if (header) {
    if (header.width * header.height > MAX_OUTSIDE_PIXELS)
      throw refused(
        `A picture from a link is at most ${MAX_OUTSIDE_PIXELS / 1_000_000} megapixels; ask for a smaller one`,
      )
    return header.contentType
  }
  if (pictureTypeOf(bytes) === SVG_TYPE) {
    if (bytes.length > MAX_SVG_BYTES)
      throw refused(`An SVG file is at most ${MAX_SVG_BYTES / 1_000_000} MB; ask for a smaller one`)
    return SVG_TYPE
  }
  const said = contentType?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (said === 'text/html' || said === 'application/xhtml+xml')
    throw refused(
      'The link opens a web page, not a picture: give the link of the picture itself (open the picture on its own and copy its address)',
    )
  const named = /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/.test(said) ? ` (it is ${said})` : ''
  throw refused(`The file at that link is not a PNG, JPEG, WebP or SVG picture${named}`)
}
