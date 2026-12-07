// The name a new group, Mask group or box takes, in the app's words, and the name a layer shows by.
import type { Layer } from '@dazbee/schema'

import type { Messages } from '@/lib/i18n/index.ts'

/** The name the text tool gives a new text layer, which the layer keeps until it is renamed. */
const NEW_TEXT_NAME = 'Text'
/** The longest name a text layer shows by its words, "…" included. */
const WORDS_LENGTH = 40

export function layerName(t: Messages, kind: 'group' | 'maskGroup' | 'box'): string {
  return t.editor.names[kind]
}

/**
 * The name `layer` shows by in Layers and the edit panel: its own, except a text layer never renamed, which shows its
 * words' first line, cut to WORDS_LENGTH with "…", or its own name while it has no words.
 */
export function shownLayerName(layer: Pick<Layer, 'type' | 'name' | 'props'>): string {
  if (layer.type !== 'text' || (layer.name !== NEW_TEXT_NAME && layer.name.trim() !== '')) return layer.name
  const text = (layer.props as { text?: unknown }).text
  const line =
    typeof text === 'string'
      ? (text
          .split('\n')
          .find((one) => one.trim() !== '')
          ?.trim() ?? '')
      : ''
  if (line === '') return layer.name
  return line.length > WORDS_LENGTH ? `${line.slice(0, WORDS_LENGTH - 1).trimEnd()}…` : line
}
