// What a drop or a paste puts on the Board without the Add picture panel: its picture files.
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

/** The picture types the Board takes. */
const PICTURE_TYPES = new Set(IMAGE_ACCEPT.split(','))

/** The picture files a drop or paste brings, in order; none when it brings no picture we take. */
export function pictureFiles(data: Pick<DataTransfer, 'files'> | null): File[] {
  return [...(data?.files ?? [])].filter((file) => PICTURE_TYPES.has(file.type))
}
