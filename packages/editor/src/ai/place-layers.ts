// Placing Make editable's layers in a frame: whether the frame's picture layer still shows the picture made editable
// as the split saw it, whether an earlier finish placed the job's layers in it already, whether an earlier layering
// of the frame left layers its retry swaps out, and the commands that take those out, keeping any layer the person
// added among them and any the person locked, hide the picture layer and place the layers over it, bottom first: a picture layer for a split piece or a split layer,
// and for a piece a matcher rebuilt its live layers, bound to the brand kit as the matcher bound them, a text
// fitted to its words, and several layers of one piece in a group named after the piece; and which rebuilt pieces
// stay pictures so that a frame gets no more layers than Back to picture takes.
import { CommandError, type Session } from '@dazbee/doc'
import type { FontUse } from '@dazbee/fonts'
import {
  type AiFrameView,
  BINDABLE_PROPERTIES,
  type BindableProperty,
  frameIdOf,
  type ImageCrop,
  type Layer,
  MAX_PICTURE_LAYERS,
  MAX_SPLIT_PIECES,
  pictureLayerOf,
  textFontUses,
  type UnplacedLayer,
  type VariableRef,
  type VariableValue,
} from '@dazbee/schema'

import { layeringJobOf, type PieceBox, pieceId } from './layer-pieces.ts'
import { shownPicture } from './shown-picture.ts'

/** A layer the finish places, for a split piece or a split layer: its id and name, its picture and its box in the frame. */
export interface PlacedLayer {
  id: string
  /** The link id it shares with the same piece or split layer of the job's other sizes; null for none. */
  link: string | null
  name: string
  assetId: string
  box: PieceBox
  /** The part of its picture the box shows, for a split piece; a split layer's cropped picture fills its box. */
  crop?: ImageCrop
  /** The layers a matcher rebuilt a split piece as, bottom first, each with its id, placed in the frame; left out, its picture is placed. */
  matched?: readonly { id: string; layer: UnplacedLayer }[] | undefined
  /** The id of the group its rebuilt layers are put in when they are several. */
  group?: string | undefined
}

export interface PlaceLayersDeps {
  session: Session
  /** Fits a text that grows with its words to them, in the step it is written in. */
  fitText: (id: string) => void
}

export interface PlaceLayers {
  /** Whether frame `frame`'s picture layer still shows the picture made editable as the split saw it. */
  fits(frame: AiFrameView): boolean
  /**
   * Hides the frame's picture layer and places `layers` over it, in place of the layers an earlier layering of the
   * frame placed; nothing in a frame an earlier finish placed them in.
   */
  place(frame: AiFrameView, layers: readonly PlacedLayer[]): void
  /** Whether frame `frame` holds layers an earlier layering of it placed, which placing its layers swaps out. */
  retries(frame: AiFrameView): boolean
}

export function placeLayers({ session, fitText }: PlaceLayersDeps): PlaceLayers {
  /**
   * Whether frame `frame`'s picture layer still shows the picture made editable as the split saw it: that picture,
   * filling the whole frame, at the frame's size when the job was asked for.
   */
  function fits(frame: AiFrameView): boolean {
    const own = session.design().frames[frame.frameId]
    const picture = pictureOf(frame.frameId)
    if (!own || !picture || shownPicture(picture) !== frame.assetId) return false
    const props = picture.props as {
      x?: number
      y?: number
      width?: number
      height?: number
      fills?: { fit?: string }[]
    }
    const fill = props.fills?.find((f) => 'fit' in f)
    return (
      props.x === 0 &&
      props.y === 0 &&
      props.width === own.width &&
      props.height === own.height &&
      (fill?.fit === undefined || fill.fit === 'fill')
    )
  }

  /**
   * Takes out the layers an earlier layering of the frame placed, hides its picture layer and places the layers over
   * it, bottom first, each with its link id when it has one and the frame doesn't hold it already. A frame that holds a layer of this job already gets nothing: an
   * earlier finish placed them, whether from split pieces or from split layers, whose layers share their ids.
   */
  function place(frame: AiFrameView, layers: readonly PlacedLayer[]): void {
    if (placedBefore(frame)) return
    swapOut(earlierLayers(frame))
    const pictureId = pictureLayerOf(frame.frameId)
    session.run('node.update', { ids: [pictureId], patch: { visible: false } })
    for (const layer of [...layers].reverse()) {
      const link = layer.link !== null && !holdsLink(frame.frameId, layer.link) ? { link: layer.link } : {}
      if (layer.matched) {
        placeMatched(frame.frameId, layer.name, layer.matched, link, layer.group)
        continue
      }
      session.run('node.create', {
        id: layer.id,
        parentId: frame.frameId,
        ...link,
        layer: {
          type: 'graphic',
          name: layer.name,
          props: {
            ...layer.box,
            shape: { kind: 'rect' },
            fills: [
              layer.crop
                ? { type: 'image', assetId: layer.assetId, fit: 'crop', crop: layer.crop }
                : { type: 'image', assetId: layer.assetId, fit: 'fill' },
            ],
          },
        },
      })
    }
  }

  /**
   * Places the layers `matched` a matcher rebuilt a split piece as on top of frame `frameId`, bottom first: named
   * `name`, numbered when several, the first with the piece's link id when `link` gives one, each bound to the brand
   * kit as the matcher bound it, and a text fitted to its words. Several are then put in one group named `name`,
   * where they were placed, with the id `group` when one is given.
   */
  function placeMatched(
    frameId: string,
    name: string,
    matched: NonNullable<PlacedLayer['matched']>,
    link: { link?: string },
    group: string | undefined,
  ) {
    for (const [nth, { id, layer }] of matched.entries()) {
      session.run('node.create', {
        id,
        parentId: frameId,
        ...(nth === 0 ? link : {}),
        layer: { type: layer.type, name: matched.length > 1 ? `${name} ${nth + 1}` : name, props: layer.props },
      })
      for (const [property, ref] of Object.entries(layer.bindings ?? {})) {
        const value = BINDABLE_PROPERTIES[property as BindableProperty].read(layer.props)
        if (ref && value !== undefined) bind(id, property as BindableProperty, ref, value)
      }
      if (layer.type === 'text') fitText(id)
    }
    if (matched.length < 2) return
    const ids = matched.map(({ id }) => id)
    session.run('node.group', { ids, ...(group === undefined ? {} : { id: group }), name })
  }

  /** Binds `property` of layer `id` to the brand kit's `ref`, whose value now is `value`; a binding the design refuses is left out. */
  function bind(id: string, property: BindableProperty, ref: VariableRef, value: VariableValue) {
    try {
      session.run('node.bind', { ids: [id], property, ref, value })
    } catch (e) {
      if (!(e instanceof CommandError)) throw e
    }
  }

  /** Whether the design holds a layer the finish of frame `frame`'s job placed in it. */
  function placedBefore(frame: AiFrameView): boolean {
    const { nodes } = session.design()
    for (let n = 0; n < MAX_SPLIT_PIECES; n++) if (nodes[pieceId(frame.jobId, frame.frameId, n)]) return true
    return false
  }

  /** The layers and groups an earlier layering of frame `frame` placed in it, which a retry of its layers swaps out. */
  function earlierLayers(frame: AiFrameView): string[] {
    const design = session.design()
    return Object.keys(design.nodes).filter((id) => {
      const job = layeringJobOf(id, frame.frameId)
      return job !== null && job !== frame.jobId && frameIdOf(design, id) === frame.frameId
    })
  }

  /**
   * Takes out the layers and groups `earlier`: a group first lets go of what it holds, nothing moving, so a layer the
   * person added to it or moved into it stays where the group was; then the layers the earlier layering made go. What
   * the person locked stays, as their own layers do: a group locked against deleting, or holding a mask whose style
   * is locked, with all it holds, and a layer locked against deleting or holding one that is.
   */
  function swapOut(earlier: readonly string[]) {
    if (earlier.length === 0) return
    const before = session.design()
    const kept = new Set<string>()
    const groups: string[] = []
    for (const id of earlier) {
      if (before.nodes[id]?.type !== 'group') continue
      if (lockedGroup(id)) for (const inner of [id, ...descendants(id)]) kept.add(inner)
      else groups.push(id)
    }
    if (groups.length > 0) session.run('node.ungroup', { ids: groups })
    const { nodes } = session.design()
    const left = earlier.filter(
      (id) => nodes[id] && !kept.has(id) && ![id, ...descendants(id)].some((inner) => nodes[inner]?.lock?.delete),
    )
    if (left.length > 0) session.run('node.delete', { ids: left })
  }

  /** Whether group `id` refuses to let go of what it holds: locked against deleting, or holding a mask whose style is locked. */
  function lockedGroup(id: string): boolean {
    const { nodes } = session.design()
    if (nodes[id]?.lock?.delete) return true
    return Object.values(nodes).some((node) => node.parentId === id && node.props.mask && node.lock?.style)
  }

  /** The layers under layer `id`, at any depth. */
  function descendants(id: string): string[] {
    const { nodes } = session.design()
    const under: string[] = []
    const visit = (parent: string) => {
      for (const [child, node] of Object.entries(nodes)) {
        if (node.parentId !== parent) continue
        under.push(child)
        visit(child)
      }
    }
    visit(id)
    return under
  }

  /** Whether frame `frameId` holds a layer of link id `link` already, as a pasted copy can. */
  function holdsLink(frameId: string, link: string): boolean {
    const { nodes } = session.design()
    return Object.values(nodes).some(
      (node) => node.link === link && frameIdOf(session.design(), node.parentId) === frameId,
    )
  }

  /** Frame `frameId`'s picture layer, when the design has it there. */
  function pictureOf(frameId: string): Pick<Layer, 'props'> | undefined {
    const layer = session.design().nodes[pictureLayerOf(frameId)]
    return layer?.parentId === frameId ? layer : undefined
  }

  return { fits, place, retries: (frame) => earlierLayers(frame).length > 0 }
}

/** A placed layer as its split piece's picture, whatever a matcher rebuilt it as. */
export function asPicture(layer: PlacedLayer): PlacedLayer {
  return { ...layer, matched: undefined }
}

/**
 * A frame's placed layers `layers`, front to back, making no more layers in the frame than Back to picture takes
 * (`MAX_PICTURE_LAYERS`): a picture layer makes one, a rebuilt piece its layers and the group several of them are
 * put in. Taken front to back, a rebuilt piece whose layers don't fit beside one layer for each other piece stays a
 * picture; a smaller one behind it that fits is still rebuilt.
 */
export function withinLimit(layers: readonly PlacedLayer[]): PlacedLayer[] {
  let room = MAX_PICTURE_LAYERS - layers.length
  return layers.map((layer) => {
    const more = layersMade(layer) - 1
    if (more > room) return asPicture(layer)
    room -= more
    return layer
  })
}

/** The fonts a rebuilt layer is drawn in: a text's; none for a graphic. */
export function fontUses(layer: UnplacedLayer): readonly FontUse[] {
  return layer.type === 'text' ? textFontUses(layer as Extract<Layer, { type: 'text' }>) : []
}

/** How many layers placing `layer` makes in its frame: one, or a rebuilt piece's several and their group. */
function layersMade(layer: PlacedLayer): number {
  const rebuilt = layer.matched?.length ?? 1
  return rebuilt > 1 ? rebuilt + 1 : 1
}
