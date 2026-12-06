// The Board's text: a note's words laid out and drawn with the renderer's text layout.
/** A note's text and inset at the size `DEFAULT_NOTE_SIZE` shows them, so its words keep their place as it grows. */
const NOTE_TEXT_AT_DEFAULT = 12.5
const NOTE_INSET_AT_DEFAULT = 12
const NOTE_DEFAULT_WIDTH = 220

/** A note's text size and inset in world units, in step with its width: a wider note has larger words, as on paper. */
export function noteInk(width: number): { fontSize: number; padding: number } {
  const scale = width / NOTE_DEFAULT_WIDTH
  return { fontSize: NOTE_TEXT_AT_DEFAULT * scale, padding: NOTE_INSET_AT_DEFAULT * scale }
}
