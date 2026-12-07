// What a drop or a paste puts on the Board without the Add picture panel: its picture files, or a link.
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

/** The picture types the Board takes. */
const PICTURE_TYPES = new Set(IMAGE_ACCEPT.split(','))

/** The picture files a drop or paste brings, in order; none when it brings no picture we take. */
export function pictureFiles(data: Pick<DataTransfer, 'files'> | null): File[] {
  return [...(data?.files ?? [])].filter((file) => PICTURE_TYPES.has(file.type))
}

/** The web link a paste brings as its whole text, an https or http one; null for anything else. */
export function pastedLink(text: string): string | null {
  const trimmed = text.trim()
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null
  try {
    return new URL(trimmed).href
  } catch {
    return null
  }
}
