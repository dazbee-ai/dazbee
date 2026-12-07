// The Board's dot grid, drawn by one shader over the viewport in screen pixels: a round dot at each
// grid point, its edge softened over a pixel, so a frame draws it in one call however many dots show.
import type { Canvas, CanvasKit, Color } from '@dazbee/canvaskit'

/** The dots' radius, in screen pixels. */
const DOT_RADIUS = 1

/** A dot of `radius` every `spacing` pixels from `origin`, in the premultiplied `colour`. */
const DOT_GRID_SKSL = `
uniform float2 origin;
uniform float spacing;
uniform float radius;
uniform float4 colour;
half4 main(float2 p) {
  float2 d = mod(p - origin + spacing * 0.5, spacing) - spacing * 0.5;
  return half4(colour * clamp(radius + 0.5 - length(d), 0.0, 1.0));
}`

/** Where the dots fall on screen: `step` pixels apart, the first at `x`, `y`. */
export interface DotGridPlace {
  step: number
  x: number
  y: number
}

/** The dot grid's shader and paint, kept for the life of the painter; null when the shader can't be made. */
export function dotGridPainter(ck: CanvasKit) {
  const effect = ck.RuntimeEffect.Make(DOT_GRID_SKSL)
  if (!effect) return null
  const paint = new ck.Paint()
  return {
    /** Draws the dots over a `width` by `height` viewport, in `colour` at `alpha`. */
    draw(c: Canvas, grid: DotGridPlace, colour: Color, alpha: number, width: number, height: number) {
      const [r = 0, g = 0, b = 0] = colour
      const shader = effect.makeShader([grid.x, grid.y, grid.step, DOT_RADIUS, r * alpha, g * alpha, b * alpha, alpha])
      if (!shader) return
      try {
        paint.setShader(shader)
        c.drawRect(ck.XYWHRect(0, 0, width, height), paint)
      } finally {
        paint.setShader(null)
        shader.delete()
      }
    },
    delete() {
      paint.delete()
      effect.delete()
    },
  }
}
