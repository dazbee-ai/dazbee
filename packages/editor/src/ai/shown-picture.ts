// What an AI frame's picture layer holds: the picture it shows, and whether that is a picture made for it, the plain
// fill it waits in, or anything else a person put there.
import type { Layer, Paint } from '@dazbee/schema'
import { WAITING_FILL } from '@dazbee/schema'

/**
 * What a frame's picture layer holds against picture `assetId`: the picture (`shows`), the plain fill it waits in
 * (`waits`), or anything else a person put there (`other`).
 */
export function pictureState(layer: Pick<Layer, 'props'>, assetId: string): 'shows' | 'waits' | 'other' {
  const fills = fillsOf(layer)
  if (fills.some((fill) => fill.type === 'image' && fill.assetId === assetId)) return 'shows'
  const [only] = fills
  return fills.length === 1 && only?.type === 'solid' && only.color === WAITING_FILL.color ? 'waits' : 'other'
}

/** The picture a picture layer shows: its image fill's asset; null for none. */
export function shownPicture(layer: Pick<Layer, 'props'>): string | null {
  const image = fillsOf(layer).find((fill) => fill.type === 'image')
  return image?.type === 'image' ? image.assetId : null
}

/** A layer's fills; none for a layer that has no fills. */
function fillsOf(layer: Pick<Layer, 'props'>): Paint[] {
  return ('fills' in layer.props ? layer.props.fills : []) as Paint[]
}
