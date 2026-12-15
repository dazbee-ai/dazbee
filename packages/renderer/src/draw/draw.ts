import type { Canvas, CanvasKit, Path } from '@dazbee/canvaskit'
import type { BackgroundBlur, LayerBlur } from '@dazbee/schema'

import { type FramePose, isIdentityPose, type LayerPose, requiresContentRedraw } from '../animation/pose.ts'
import type { Resources } from '../resources.ts'
import type { Scene, SceneLayer } from '../scene.ts'
import { LUMA_TO_ALPHA } from './adjust.ts'
import { applyClipReveals, applyPoseTransform, expandedPoseBounds } from './animation-draw.ts'
import { fillPath } from './paint.ts'
import { booleanPath, boxPath, EVERYWHERE, outlineOf, rectPath, shapePath } from './paths.ts'
import { layerReach, sigma, unturnedReach } from './reach.ts'
import { blendsBehind, type Cast, drawShadowed } from './shadow-hiding.ts'
import { drawInnerShadow, withFilter } from './shadows.ts'
import { drawShape, type OutsideClipCache, strokePath, type StrokeTrim } from './strokes.ts'
import { drawText } from './text.ts'

const videoFillCache = new WeakMap<SceneLayer, boolean>()

/**
 * Draws a scene. The one drawing path for every surface: the same calls run on the CPU surface for
 * exports and on WebGL for the editor screen (ADR-0005), so only the surface differs.
 */
export function drawScene(ck: CanvasKit, canvas: Canvas, scene: Scene, resources: Resources, pose?: FramePose) {
  canvas.clear(ck.TRANSPARENT)
  drawFrameContent(ck, canvas, scene, resources, pose)
}

/**
 * Draws a scene onto part of a bigger canvas, such as one frame of the editor's infinite canvas:
 * nothing outside the frame shows and nothing else on the canvas is cleared. The caller places it.
 */
export function drawFrame(ck: CanvasKit, canvas: Canvas, scene: Scene, resources: Resources, pose?: FramePose) {
  canvas.save()
  canvas.clipRect(ck.XYWHRect(0, 0, scene.width, scene.height), ck.ClipOp.Intersect, true)
  drawFrameContent(ck, canvas, scene, resources, pose)
  canvas.restore()
}

/**
 * Draws one parent's layers in order. A mask isn't drawn (#48): the layers after it, up to the next
 * mask, are drawn together, then kept only where the mask is opaque or, for a luminance mask, bright.
 * When a mask layer has an active animation pose, its offscreen bounds expand to its posed reach.
 */
export function drawLayers(
  ck: CanvasKit,
  canvas: Canvas,
  layers: readonly SceneLayer[],
  resources: Resources,
  draw?: (layer: SceneLayer) => void,
  pose?: FramePose,
) {
  const drawOne = draw ?? ((layer: SceneLayer) => drawLayer(ck, canvas, layer, resources, pose))
  for (let i = 0; i < layers.length; i++) {
    const mask = layers[i] as SceneLayer
    if (!mask.props.mask) {
      drawOne(mask)
      continue
    }
    let end = i + 1
    while (end < layers.length && !layers[end]?.props.mask) end++
    const masked = layers.slice(i + 1, end)
    i = end - 1
    if (masked.length === 0) continue
    const maskPose = pose?.get(mask.id)
    if (maskPose && (!maskPose.visible || maskPose.opacity <= 0.001)) continue
    // Nothing shows outside what the mask draws, so the offscreen layers need be no bigger.
    const baseReach = layerReach(ck, mask, resources)
    const reach =
      maskPose && !isIdentityPose(maskPose) ? expandedPoseBounds(baseReach, mask.props, maskPose) : baseReach
    const bounds = ck.XYWHRect(reach.x - 1, reach.y - 1, reach.width + 2, reach.height + 2)
    canvas.saveLayer(undefined, bounds)
    for (const layer of masked) drawOne(layer)
    const keep = new ck.Paint()
    keep.setBlendMode(ck.BlendMode.DstIn)
    const luminance = mask.props.mask === 'luminance'
    if (luminance) {
      const filter = ck.ColorFilter.MakeMatrix(LUMA_TO_ALPHA)
      keep.setColorFilter(filter)
      filter.delete()
    }
    canvas.saveLayer(keep, bounds)
    keep.delete()
    // Over black, what the mask leaves transparent is dark, and so hides too.
    if (luminance) canvas.drawColor(ck.BLACK, ck.BlendMode.Src)
    drawOne(mask)
    canvas.restore()
    canvas.restore()
  }
}

function drawFrameContent(ck: CanvasKit, canvas: Canvas, scene: Scene, resources: Resources, pose?: FramePose) {
  const frame = { x: 0, y: 0, width: scene.width, height: scene.height }
  const framePath = rectPath(ck, frame)
  for (const fill of scene.fills) fillPath(ck, canvas, framePath, fill, frame, resources)
  framePath.delete()
  const { layers } = resources
  const hasPose = pose !== undefined && pose.size > 0
  drawLayers(
    ck,
    canvas,
    scene.layers,
    resources,
    layers
      ? (layer) => {
          if (!hasPose) {
            if (hasVideoFill(layer)) {
              drawLayer(ck, canvas, layer, resources)
            } else {
              canvas.drawPicture(layers.picture(ck, layer, resources, (into) => drawLayer(ck, into, layer, resources)))
            }
            return
          }
          const layerPose = pose.get(layer.id)
          if (layerPose && (!layerPose.visible || layerPose.opacity <= 0.001)) return
          if (!requiresContentRedraw(layerPose) && !hasDescendantPose(layer, pose) && !hasVideoFill(layer)) {
            const pic = layers.picture(ck, layer, resources, (into) => drawLayer(ck, into, layer, resources))
            if (!layerPose || isIdentityPose(layerPose)) {
              canvas.drawPicture(pic)
            } else {
              withLayerPose(ck, canvas, layer, layerPose, resources, () => canvas.drawPicture(pic))
            }
            return
          }
          drawLayer(ck, canvas, layer, resources, pose)
        }
      : (layer) => drawLayer(ck, canvas, layer, resources, pose),
    pose,
  )
}

function drawLayer(ck: CanvasKit, canvas: Canvas, layer: SceneLayer, resources: Resources, pose?: FramePose) {
  const layerPose = pose?.get(layer.id)
  if (layerPose && (!layerPose.visible || layerPose.opacity <= 0.001)) return
  if (layerPose && !isIdentityPose(layerPose)) {
    withLayerPose(ck, canvas, layer, layerPose, resources, () =>
      drawLayerBody(ck, canvas, layer, resources, pose, layerPose),
    )
    return
  }
  drawLayerBody(ck, canvas, layer, resources, pose, layerPose)
}

function withLayerPose(
  ck: CanvasKit,
  canvas: Canvas,
  layer: SceneLayer,
  layerPose: LayerPose,
  resources: Resources,
  body: () => void,
) {
  canvas.save()
  try {
    applyPoseTransform(ck, canvas, layer.props, layerPose)
    if (layerPose.clips.length > 0) applyClipReveals(ck, canvas, layer.props, layerPose.clips)
    const needsOpacity = layerPose.opacity < 1 - 1e-4
    const needsBlur = layerPose.blur > 1e-4
    if (!needsOpacity && !needsBlur) {
      body()
      return
    }
    const reach = layerReach(ck, layer, resources)
    const pad = needsBlur ? Math.ceil(sigma(layerPose.blur) * 3) + 2 : 1
    const bounds = ck.XYWHRect(reach.x - pad, reach.y - pad, reach.width + pad * 2, reach.height + pad * 2)
    const layerPaint = new ck.Paint()
    let blurFilter: ReturnType<typeof ck.ImageFilter.MakeBlur> | null = null
    try {
      layerPaint.setAlphaf(layerPose.opacity)
      if (needsBlur) {
        const s = sigma(layerPose.blur)
        blurFilter = ck.ImageFilter.MakeBlur(s, s, ck.TileMode.Decal, null)
        layerPaint.setImageFilter(blurFilter)
      }
      canvas.saveLayer(layerPaint, bounds)
    } finally {
      layerPaint.delete()
      blurFilter?.delete()
    }
    try {
      body()
    } finally {
      canvas.restore()
    }
  } finally {
    canvas.restore()
  }
}

function drawLayerBody(
  ck: CanvasKit,
  canvas: Canvas,
  layer: SceneLayer,
  resources: Resources,
  pose?: FramePose,
  layerPose?: LayerPose,
) {
  const { props } = layer
  // Frosted glass first: what is already drawn behind the layer, blurred inside its outline.
  const glass = props.effects.find((e): e is BackgroundBlur => e.type === 'backgroundBlur' && e.radius > 0)
  if (props.opacity <= 0 && !glass) return

  const rotated = props.rotation !== 0
  if (rotated) {
    canvas.save()
    canvas.rotate(props.rotation, props.x + props.width / 2, props.y + props.height / 2)
  }

  const shared: { path: Path | null } = { path: null }
  const outsideClip: OutsideClipCache = { path: null }
  const getLayerPath = (): Path | null => {
    if (shared.path) return shared.path
    if (layer.type === 'graphic') shared.path = shapePath(ck, layer)
    else if (layer.type === 'boolean') shared.path = booleanPath(ck, layer)
    else if (layer.type === 'box') shared.path = boxPath(ck, layer.props)
    return shared.path
  }

  try {
    if (glass) blurBehind(ck, canvas, layer, glass.radius, getLayerPath())
    if (props.opacity <= 0) return

    const content = () => drawContent(ck, canvas, layer, resources, pose, layerPose, getLayerPath, outsideClip)
    const own = props.effects.filter((e) => e.type !== 'backgroundBlur' && (e.type !== 'layerBlur' || e.radius > 0))
    // A group or box in normal mode isolates children only when a descendant blends with what lies behind it.
    const container = layer.type === 'group' || layer.type === 'box'
    const together =
      props.blendMode !== 'pass-through' && (props.blendMode !== 'normal' || (container && blendsBehind(layer)))
    const needsLayer = props.opacity < 1 || together || own.length > 0
    if (!needsLayer) {
      content()
    } else {
      // An offscreen layer only as big as what the layer draws, effects included; a frame-sized one
      // for every translucent layer made the 300-layer stress fixture take 15 s (#18).
      // One pixel more for anti-aliased edges.
      const reach = unturnedReach(ck, layer, resources)
      const bounds = ck.XYWHRect(reach.x - 1, reach.y - 1, reach.width + 2, reach.height + 2)
      const layerPaint = new ck.Paint()
      layerPaint.setAlphaf(props.opacity)
      layerPaint.setBlendMode(blendMode(ck, props.blendMode))
      canvas.saveLayer(layerPaint, bounds)
      layerPaint.delete()
      // Changes no pixel, but keeps a recorded picture from folding the layer's opacity into its one
      // draw (Skia's SkRecordOptimize), which rounds differently: the editor draws through pictures
      // and must match exports exactly (#36).
      canvas.clipRect(EVERYWHERE, ck.ClipOp.Intersect, false)
      // The first blur that blurs; a zero-radius one before it no longer hides it.
      const blur = props.effects.find((e): e is LayerBlur => e.type === 'layerBlur' && e.radius > 0)
      const drawn = blur
        ? () =>
            withFilter(
              ck,
              canvas,
              ck.ImageFilter.MakeBlur(sigma(blur.radius), sigma(blur.radius), ck.TileMode.Decal, null),
              bounds,
              content,
            )
        : content
      // Shadows and glows behind the content, in their order, hidden behind the layer; a drop shadow
      // only unless it shows behind it.
      const casts = own.flatMap((effect): Cast[] => {
        if (effect.type === 'dropShadow') return [{ effect, hidden: !effect.showBehind }]
        return effect.type === 'glow' ? [{ effect: { ...effect, x: 0, y: 0 }, hidden: true }] : []
      })
      drawShadowed(ck, canvas, layer, casts, bounds, content, drawn, blur !== undefined, resources)
      // Inner shadows over the content, each kept inside it.
      for (const effect of own) {
        if (effect.type === 'innerShadow') drawInnerShadow(ck, canvas, layer, effect, bounds, content, resources)
      }
      canvas.restore()
    }
  } finally {
    outsideClip.path?.delete()
    shared.path?.delete()
    if (rotated) canvas.restore()
  }
}

/**
 * Blurs what the canvas already holds under a layer's outline: a layer of nothing, whose
 * backdrop is the blurred canvas, clipped to the outline. Edges clamp, so the blur doesn't
 * fade in from outside what it reads.
 */
function blurBehind(ck: CanvasKit, canvas: Canvas, layer: SceneLayer, radius: number, shared: Path | null) {
  const outline = shared ?? outlineOf(ck, layer)
  const [left = 0, top = 0, right = 0, bottom = 0] = outline.computeTightBounds()
  canvas.save()
  canvas.clipPath(outline, ck.ClipOp.Intersect, true)
  if (!shared) outline.delete()
  const blur = ck.ImageFilter.MakeBlur(sigma(radius), sigma(radius), ck.TileMode.Clamp, null)
  canvas.saveLayer(undefined, ck.LTRBRect(left, top, right, bottom), blur, 0, ck.TileMode.Clamp)
  canvas.restore()
  canvas.restore()
  blur.delete()
}

function drawContent(
  ck: CanvasKit,
  canvas: Canvas,
  layer: SceneLayer,
  resources: Resources,
  pose?: FramePose,
  layerPose?: LayerPose,
  getLayerPath?: () => Path | null,
  outsideClip?: OutsideClipCache,
) {
  const strokeTrim: StrokeTrim | undefined =
    layerPose && (layerPose.strokeStart > 1e-4 || layerPose.strokeEnd < 1 - 1e-4)
      ? { start: layerPose.strokeStart, end: layerPose.strokeEnd }
      : undefined
  switch (layer.type) {
    case 'graphic': {
      const path = getLayerPath?.() ?? shapePath(ck, layer)
      drawShape(
        ck,
        canvas,
        path,
        layer.props,
        resources,
        layer.props.shape.kind === 'line' ? layer.props.shape : null,
        strokeTrim,
        outsideClip,
      )
      if (!getLayerPath) path.delete()
      return
    }
    case 'boolean': {
      const path = getLayerPath?.() ?? booleanPath(ck, layer)
      drawShape(ck, canvas, path, layer.props, resources, null, strokeTrim, outsideClip)
      if (!getLayerPath) path.delete()
      return
    }
    case 'text':
      return drawText(ck, canvas, layer, resources, layerPose)
    case 'box': {
      const { props } = layer
      const path = getLayerPath?.() ?? boxPath(ck, props)
      for (const fill of props.fills) fillPath(ck, canvas, path, fill, props, resources)
      if (props.clip) {
        canvas.save()
        canvas.clipPath(path, ck.ClipOp.Intersect, true)
        drawLayers(ck, canvas, layer.children, resources, undefined, pose)
        canvas.restore()
      } else {
        drawLayers(ck, canvas, layer.children, resources, undefined, pose)
      }
      // Over what is inside, and never cut by the clip, so an outside stroke shows whole.
      strokePath(ck, canvas, path, props, resources, null, strokeTrim, outsideClip)
      if (!getLayerPath) path.delete()
      return
    }
    case 'group':
      drawLayers(ck, canvas, layer.children, resources, undefined, pose)
      return
  }
}

function hasDescendantPose(layer: SceneLayer, pose: FramePose): boolean {
  for (const child of layer.children) {
    if (pose.has(child.id) || hasDescendantPose(child, pose)) return true
  }
  return false
}

function hasVideoFill(layer: SceneLayer): boolean {
  const cached = videoFillCache.get(layer)
  if (cached !== undefined) return cached
  const result =
    ('fills' in layer.props && layer.props.fills.some((f) => f.type === 'video' && f.visible !== false)) ||
    ('strokes' in layer.props &&
      layer.props.strokes.some((s) => s.paint.type === 'video' && s.paint.visible !== false)) ||
    layer.children.some(hasVideoFill)
  videoFillCache.set(layer, result)
  return result
}

function blendMode(ck: CanvasKit, mode: SceneLayer['props']['blendMode']) {
  const b = ck.BlendMode
  return {
    normal: b.SrcOver,
    multiply: b.Multiply,
    screen: b.Screen,
    overlay: b.Overlay,
    darken: b.Darken,
    lighten: b.Lighten,
    'color-dodge': b.ColorDodge,
    'color-burn': b.ColorBurn,
    'hard-light': b.HardLight,
    'soft-light': b.SoftLight,
    difference: b.Difference,
    exclusion: b.Exclusion,
    hue: b.Hue,
    saturation: b.Saturation,
    color: b.Color,
    luminosity: b.Luminosity,
    // Only reached when a pass-through group needs its own layer for opacity or effects.
    'pass-through': b.SrcOver,
  }[mode]
}
