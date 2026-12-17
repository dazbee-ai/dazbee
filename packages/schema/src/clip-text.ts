// Text cut to a length, as stored fields hold it.

/** `text` trimmed and cut to at most `max` characters, at a whole code point. */
export function clipText(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return Array.from(trimmed.slice(0, max))
    .join('')
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
}
