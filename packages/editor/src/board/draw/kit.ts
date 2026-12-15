// What every part of the board painter draws with: the canvas, its paints, the theme's colours and the text cache.
import type { Canvas, CanvasKit, Color, Paint } from '@dazbee/canvaskit'
import type { BoardColour, Rect } from '@dazbee/schema'

import type { Camera, Viewport } from '../../canvas/camera.ts'
import type { BoardMotionFrame } from '../board-motion.ts'
import type { BoardText } from '../board-text.ts'

/** The theme's colours the Board is drawn in, read from its tokens. */
export interface BoardColours {
  accent: Color
  accentText: Color
  onAccent: Color
  line: Color
  surface: Color
  card: Color
  bg: Color
  text: Color
  muted: Color
  connector: Color
  /** The Board's six colours, which sticky notes are drawn in and sections faintly. */
  board: Record<BoardColour, Color>
}

export interface DrawKit {
  ck: CanvasKit
  c: Canvas
  /** A fill and a stroke paint, anti-aliased, whose colour and width each drawing sets. */
  fill: Paint
  stroke: Paint
  colours: BoardColours
  text: BoardText
  camera: Camera
  viewport: Viewport
  /** The visible world rect for the current camera and viewport. */
  view: Rect
  dark: boolean
  /** Per-frame motion choreography readout (Spec B, #493); omitted in static renders. */
  motion?: BoardMotionFrame | undefined
}

/** A world rect on screen. */
export function screenRect(camera: Camera, rect: Rect): Rect {
  return {
    x: rect.x * camera.zoom + camera.x,
    y: rect.y * camera.zoom + camera.y,
    width: rect.width * camera.zoom,
    height: rect.height * camera.zoom,
  }
}

/** Fills a rounded rect in a colour, at an alpha. */
export function fillRound(kit: DrawKit, rect: Rect, radius: number, colour: Color, alpha = 1) {
  const { ck, c, fill } = kit
  fill.setColor(colour)
  fill.setAlphaf((colour[3] ?? 1) * alpha)
  c.drawRRect(ck.RRectXY(ck.XYWHRect(rect.x, rect.y, rect.width, rect.height), radius, radius), fill)
  fill.setAlphaf(1)
}

/** Strokes a rounded rect in a colour, `width` wide, at an optional alpha. */
export function strokeRound(kit: DrawKit, rect: Rect, radius: number, colour: Color, width: number, alpha = 1) {
  const { ck, c, stroke } = kit
  stroke.setColor(colour)
  stroke.setAlphaf((colour[3] ?? 1) * alpha)
  stroke.setStrokeWidth(width)
  c.drawRRect(ck.RRectXY(ck.XYWHRect(rect.x, rect.y, rect.width, rect.height), radius, radius), stroke)
  stroke.setAlphaf(1)
}
