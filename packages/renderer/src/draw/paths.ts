// Layers' outlines as CanvasKit paths: rects, boxes with their corners, shapes and booleans.
import type { CanvasKit, Path } from '@dazbee/canvaskit'
import type { Flips } from '@dazbee/doc'
import { pathScale, type Rect } from '@dazbee/schema'

import { lru } from '../lru.ts'
import type { SceneLayer } from '../scene.ts'
import { cornerAt, drawnAtCorner, drawnRadii, shapePoints } from './corners.ts'
import { flippedPath } from './flip.ts'

type GraphicLayer = Extract<SceneLayer, { type: 'graphic' }>
type BooleanLayer = Extract<SceneLayer, { type: 'boolean' }>

/** A clip wider than any frame, so clipping to it changes nothing. */
export const EVERYWHERE = Float32Array.of(-1e6, -1e6, 1e6, 1e6)

const SVG_PATH_LIMIT = 512
const svgPathCaches = new WeakMap<CanvasKit, ReturnType<typeof lru<string, Path>>>()

export const rectPath = (ck: CanvasKit, box: Rect) =>
  new ck.PathBuilder().addRect(ck.XYWHRect(box.x, box.y, box.width, box.height)).detachAndDelete()

/** Marks a dynamically created Skia path as volatile when the CanvasKit build exposes it. */
export function markVolatile(path: Path): void {
  const maybe = path as unknown as { setIsVolatile?: (v: boolean) => void }
  maybe.setIsVolatile?.(true)
}

/**
 * A box layer's outline, its fills and its clip: its rect with its corners, mirrored as it is flipped.
 * Each corner's own radius is scaled down with the others where two would overlap, as CSS does, and
 * built from arcs rather than as an RRect: Skia's SVG writer clips to an RRect as a <rect> with the
 * first corner's radius.
 */
export function boxPath(
  ck: CanvasKit,
  props: Rect & Flips & { cornerRadius: number | readonly [number, number, number, number] },
): Path {
  return flippedPath(ck, unflippedBoxPath(ck, props), props)
}

/** A layer's outline: its shape in its box, mirrored as the layer is flipped. */
export function shapePath(ck: CanvasKit, layer: GraphicLayer): Path {
  return flippedPath(ck, unflippedShapePath(ck, layer), layer.props)
}

/**
 * A boolean's outline: its shapes' outlines, each turned as it is drawn, combined in order. Lines
 * enclose nothing, so they add nothing.
 */
export function booleanPath(ck: CanvasKit, layer: BooleanLayer): Path {
  const op = {
    union: ck.PathOp.Union,
    subtract: ck.PathOp.Difference,
    intersect: ck.PathOp.Intersect,
    exclude: ck.PathOp.XOR,
  }[layer.props.op]
  let result: Path | null = null
  for (const child of layer.children) {
    if (child.type === 'graphic' && child.props.shape.kind === 'line') continue
    if (child.type !== 'graphic' && child.type !== 'boolean') continue
    const own = child.type === 'graphic' ? shapePath(ck, child) : booleanPath(ck, child)
    const { x, y, width, height, rotation } = child.props
    const builder = new ck.PathBuilder(own)
    own.delete()
    const outline = builder
      .transform(ck.Matrix.rotated((rotation * Math.PI) / 180, x + width / 2, y + height / 2))
      .detachAndDelete()
    if (!result) {
      result = outline
      continue
    }
    // Path.makeCombined is typed but not bound in this build; the factory is.
    const combined: Path | null = ck.Path.MakeFromOp(result, outline, op)
    outline.delete()
    if (combined) {
      result.delete()
      result = combined
    }
  }
  return result ?? new ck.PathBuilder().detachAndDelete()
}

/** The outline a background blur fills: a shape's own path, otherwise the layer's box. */
export function outlineOf(ck: CanvasKit, layer: SceneLayer): Path {
  if (layer.type === 'graphic') return shapePath(ck, layer)
  if (layer.type === 'boolean') return booleanPath(ck, layer)
  if (layer.type === 'box') return boxPath(ck, layer.props)
  return rectPath(ck, layer.props)
}

/** A box layer's rect with its corners, as boxPath describes it, before its flip. */
function unflippedBoxPath(
  ck: CanvasKit,
  props: Rect & { cornerRadius: number | readonly [number, number, number, number] },
): Path {
  const { x, y, width, height, cornerRadius: corners } = props
  if (typeof corners === 'number') return evenRectPath(ck, props, corners)
  const [tl, tr, br, bl] = drawnRadii(width, height, corners)
  const quarter = Math.SQRT1_2
  const builder = new ck.PathBuilder()
    .moveTo(x + tl, y)
    .lineTo(x + width - tr, y)
    .conicTo(x + width, y, x + width, y + tr, quarter)
    .lineTo(x + width, y + height - br)
    .conicTo(x + width, y + height, x + width - br, y + height, quarter)
    .lineTo(x + bl, y + height)
    .conicTo(x, y + height, x, y + height - bl, quarter)
    .lineTo(x, y + tl)
    .conicTo(x, y, x + tl, y, quarter)
  builder.close()
  return builder.detachAndDelete()
}

/** A shape in its layer's box, before its flip. */
function unflippedShapePath(ck: CanvasKit, layer: GraphicLayer): Path {
  const { x, y, width, height, shape } = layer.props
  switch (shape.kind) {
    case 'rect': {
      if (shape.corners) {
        const [a, b, c, d] = drawnRadii(width, height, shape.corners)
        return new ck.PathBuilder()
          .addRRect(Float32Array.of(x, y, x + width, y + height, a, a, b, b, c, c, d, d))
          .detachAndDelete()
      }
      return evenRectPath(ck, { x, y, width, height }, shape.cornerRadius)
    }
    case 'ellipse':
      return new ck.PathBuilder().addOval(ck.XYWHRect(x, y, width, height)).detachAndDelete()
    case 'polygon':
    case 'star':
      return roundedPolygon(ck, shapePoints(layer.props, shape), shape.cornerRadius)
    case 'line':
      return new ck.PathBuilder()
        .moveTo(x, y + height / 2)
        .lineTo(x + width, y + height / 2)
        .detachAndDelete()
    case 'path': {
      // Path data is placed at x and y, scaled from the box it was drawn in to this one.
      const parsed = cachedSvgPath(ck, shape.d, layer.id)
      const builder = new ck.PathBuilder(parsed)
      const { sx, sy } = pathScale(shape, width, height)
      return builder
        .transform(ck.Matrix.multiply(ck.Matrix.translated(x, y), ck.Matrix.scaled(sx, sy)))
        .setFillType(shape.fillRule === 'evenodd' ? ck.FillType.EvenOdd : ck.FillType.Winding)
        .detachAndDelete()
    }
  }
}

/** A box with one radius on every corner, no more than half its shorter side. */
function evenRectPath(ck: CanvasKit, { x, y, width, height }: Rect, radius: number): Path {
  const [r] = drawnRadii(width, height, radius)
  return new ck.PathBuilder().addRRect(ck.RRectXY(ck.XYWHRect(x, y, width, height), r, r)).detachAndDelete()
}

/**
 * A closed outline through `points` with each corner rounded by `radius`, as far as the corner
 * allows: an arc never runs past half of either edge it meets.
 */
function roundedPolygon(ck: CanvasKit, points: [number, number][], radius: number): Path {
  const builder = new ck.PathBuilder()
  const at = (i: number) => points[(i + points.length) % points.length] as [number, number]
  if (radius <= 0) return builder.addPolygon(points.flat(), true).detachAndDelete()
  const [lx, ly] = at(-1)
  const [fx, fy] = at(0)
  builder.moveTo((lx + fx) / 2, (ly + fy) / 2)
  for (let i = 0; i < points.length; i++) {
    const [px, py] = at(i - 1)
    const [vx, vy] = at(i)
    const [nx, ny] = at(i + 1)
    const r = drawnAtCorner(radius, cornerAt([px, py], [vx, vy], [nx, ny]).limit)
    builder.arcToTangent(vx, vy, (vx + nx) / 2, (vy + ny) / 2, r)
  }
  builder.close()
  return builder.detachAndDelete()
}

/** Raw SVG path parsed once per CanvasKit instance (LRU-bounded), cloned before transforming. */
function cachedSvgPath(ck: CanvasKit, d: string, layerId: string): Path {
  let cache = svgPathCaches.get(ck)
  if (!cache) {
    cache = lru<string, Path>(SVG_PATH_LIMIT, (path) => path.delete())
    svgPathCaches.set(ck, cache)
  }
  return cache.get(d, () => {
    const parsed = ck.Path.MakeFromSVGString(d)
    if (!parsed) throw new Error(`layer "${layerId}" has path data CanvasKit can't read`)
    return parsed
  })
}
