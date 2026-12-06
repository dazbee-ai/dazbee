// Swapping solid colours across frames and layers: what the Brand panel's Use, Fix both and Swap a colour run as one
// undo step. Each swap matches solid colours by their RGB (#RRGGBB) while keeping existing alpha, updates fills,
// strokes, text colours, text runs and 3D extrusion colours, skips style-locked layers, and binds changed fills and
// text colours when a brand kit token is given.
import { z } from 'zod'

import { canBind, FrameId, frameIdOf, type Layer, type Paint, type Stroke, VariableRef } from '@dazbee/schema'

import { frameProblem } from './checks.ts'
import { defineCommand } from './define.ts'

interface SwapTarget {
  rgb: string
  bind: VariableRef | undefined
}

const HexRgb = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, 'a colour is #RRGGBB or #RRGGBBAA')

/**
 * Replaces one or more solid colours across the given frames (or every frame in the design) in one undo step,
 * keeping existing alpha on each paint, leaving style-locked layers untouched, and binding changed primary fills and
 * text colours to the given brand kit variable when one is supplied. Returns how many frames and layers changed.
 */
export const designSwapColours = defineCommand({
  name: 'design.swapColours',
  description:
    'Replaces one or more solid colours in fills, strokes, text colours, text runs and 3D sides across the given frames (or every frame in the design) as one undo step, preserving alpha and skipping style-locked layers. Refuses a missing frame.',
  step: 'swapColour',
  setsBindings: true,
  input: z.strictObject({
    swaps: z
      .array(
        z.strictObject({
          from: HexRgb.describe('The solid colour to replace, matched by its RGB (#RRGGBB).'),
          to: HexRgb.describe('The replacement colour (#RRGGBB or #RRGGBBAA); existing alpha is kept.'),
          bind: VariableRef.optional().describe('A brand kit colour to bind changed fills and text colours to.'),
        }),
      )
      .min(1)
      .describe('The colour replacements to apply together in one undo step.'),
    frameIds: FrameId.array()
      .min(1)
      .optional()
      .describe('The frames to change; every frame of the design when left out.'),
  }),
  check: ({ design }, { frameIds }) => {
    if (!frameIds) return undefined
    for (const frameId of frameIds) {
      const problem = frameProblem(design, frameId)
      if (problem) return problem
    }
    return undefined
  },
  apply: ({ w, design }, { swaps, frameIds }) => {
    const allowed = frameIds ? new Set(frameIds) : null
    const map = new Map<string, SwapTarget>()
    for (const swap of swaps) {
      map.set(rgbOf(swap.from), { rgb: rgbOf(swap.to), bind: swap.bind })
    }
    let changed = 0

    for (const [frameId, frame] of Object.entries(design.frames)) {
      if (allowed && !allowed.has(frameId)) continue
      const next = replacePaints(frame.fills, map)
      if (next) {
        w.set('frame', frameId, 'fills', next.paints)
        changed++
      }
    }

    for (const [id, node] of Object.entries(design.nodes)) {
      if (node.lock?.style) continue
      const inFrame = frameIdOf(design, id)
      if (allowed && (!inFrame || !allowed.has(inFrame))) continue
      if (applyToLayer(w, id, node, map)) changed++
    }

    return changed
  },
})

function rgbOf(hex: string): string {
  return hex.slice(0, 7).toUpperCase()
}

function swapHex(color: string, map: ReadonlyMap<string, SwapTarget>): { color: string; bind?: VariableRef } | null {
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color)) return null
  const target = map.get(rgbOf(color))
  if (!target) return null
  const alpha = color.length === 9 ? color.slice(7).toUpperCase() : 'FF'
  const next = `${target.rgb}${alpha}`
  if (next === color.toUpperCase() && !target.bind) return null
  return { color: next, ...(target.bind ? { bind: target.bind } : {}) }
}

function replacePaints(
  paints: readonly Paint[] | undefined,
  map: ReadonlyMap<string, SwapTarget>,
): { paints: Paint[]; firstBind?: VariableRef; firstChanged: boolean } | null {
  if (!paints || paints.length === 0) return null
  let hit = false
  let firstChanged = false
  let firstBind: VariableRef | undefined
  const out = paints.map((paint, index) => {
    if (paint.type !== 'solid') return paint
    const swapped = swapHex(paint.color, map)
    if (!swapped) return paint
    hit = true
    if (index === 0) {
      firstChanged = true
      firstBind = swapped.bind
    }
    return { ...paint, color: swapped.color }
  })
  return hit ? { paints: out, firstChanged, ...(firstBind ? { firstBind } : {}) } : null
}

function replaceStrokes(strokes: readonly Stroke[] | undefined, map: ReadonlyMap<string, SwapTarget>): Stroke[] | null {
  if (!strokes || strokes.length === 0) return null
  let hit = false
  const out = strokes.map((stroke) => {
    if (stroke.paint.type !== 'solid') return stroke
    const swapped = swapHex(stroke.paint.color, map)
    if (!swapped) return stroke
    hit = true
    return { ...stroke, paint: { ...stroke.paint, color: swapped.color } }
  })
  return hit ? out : null
}

function applyToLayer(
  w: Parameters<typeof designSwapColours.apply>[0]['w'],
  id: string,
  node: Layer,
  map: ReadonlyMap<string, SwapTarget>,
): boolean {
  let hit = false
  const props = node.props as {
    fills?: readonly Paint[]
    strokes?: readonly Stroke[]
    style?: { color?: string } & Record<string, unknown>
    runs?: readonly ({ style?: { color?: string } & Record<string, unknown> } & Record<string, unknown>)[]
    extrusion?: { color?: string } & Record<string, unknown>
  }

  const nextFills = replacePaints(props.fills, map)
  if (nextFills) {
    w.setProp(id, 'fills', nextFills.paints)
    if (nextFills.firstChanged) {
      if (nextFills.firstBind && canBind(node.type, 'fill')) w.setBinding(id, 'fill', nextFills.firstBind)
      else if (w.binding(id, 'fill') !== undefined) w.unsetBinding(id, 'fill')
    }
    hit = true
  }

  const nextStrokes = replaceStrokes(props.strokes, map)
  if (nextStrokes) {
    w.setProp(id, 'strokes', nextStrokes)
    hit = true
  }

  if (props.style?.color) {
    const swapped = swapHex(props.style.color, map)
    if (swapped) {
      w.setProp(id, 'style', { ...props.style, color: swapped.color })
      if (swapped.bind && canBind(node.type, 'textColor')) w.setBinding(id, 'textColor', swapped.bind)
      else if (w.binding(id, 'textColor') !== undefined) w.unsetBinding(id, 'textColor')
      hit = true
    }
  }

  if (props.runs && props.runs.length > 0) {
    let runHit = false
    const nextRuns = props.runs.map((run) => {
      if (!run.style?.color) return run
      const swapped = swapHex(run.style.color, map)
      if (!swapped) return run
      runHit = true
      return { ...run, style: { ...run.style, color: swapped.color } }
    })
    if (runHit) {
      w.setProp(id, 'runs', nextRuns)
      hit = true
    }
  }

  if (props.extrusion?.color) {
    const swapped = swapHex(props.extrusion.color, map)
    if (swapped) {
      w.setProp(id, 'extrusion', { ...props.extrusion, color: swapped.color })
      hit = true
    }
  }

  return hit
}
