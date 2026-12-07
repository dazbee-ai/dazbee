// The file name a picture downloads under.

/** File endings for the picture types the brand library keeps. */
const ENDINGS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
}

/** A downloaded picture's file name: its name on the board, ending as its type does. */
export function downloadName(name: string, type: string): string {
  const ending = ENDINGS[type.split(';')[0]?.trim() ?? ''] ?? 'png'
  return `${name || 'picture'}.${ending}`
}
