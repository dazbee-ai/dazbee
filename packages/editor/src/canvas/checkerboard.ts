// Zoom-invariant transparency checkerboard backing for stage frames, drawn in stage CSS pixels via SkSL.
import type { Canvas, CanvasKit, Color, Shader } from '@dazbee/canvaskit'

/** Size of one checkerboard square, in logical CSS pixels. */
export const CHECKER_CELL = 8

/** Screen-space checkerboard: `cell`-pixel squares alternating premultiplied `colourA` and `colourB`. */
const CHECKER_SKSL = `
uniform float cell;
uniform float4 colourA;
uniform float4 colourB;
half4 main(float2 p) {
  float2 q = floor(p / cell);
  float odd = mod(q.x + q.y, 2.0);
  return half4(mix(colourA, colourB, odd));
}`

export interface CheckerPainter {
  /** Draws the checkerboard over a `width × height` stage-pixel rect anchored at `(x, y)`. */
  draw(c: Canvas, x: number, y: number, width: number, height: number, colourA: Color, colourB: Color): void
  delete(): void
}

/**
 * Reusable GPU checkerboard painter cached across frames and rebuilt only when theme colours change.
 * Falls back to a solid `colourA` fill when CanvasKit lacks `RuntimeEffect` (e.g. unit-test stubs).
 */
export function checkerPainter(ck: CanvasKit): CheckerPainter {
  const effect = ck.RuntimeEffect?.Make(CHECKER_SKSL) ?? null
  const paint = new ck.Paint()
  let shader: Shader | null = null
  let lastA: Color | null = null
  let lastB: Color | null = null

  function prepare(colourA: Color, colourB: Color) {
    if (!effect) {
      paint.setColor(colourA)
      return
    }
    if (shader && sameColour(colourA, lastA) && sameColour(colourB, lastB)) return
    shader?.delete()
    const aA = colourA[3] ?? 1
    const aB = colourB[3] ?? 1
    shader = effect.makeShader([
      CHECKER_CELL,
      (colourA[0] ?? 0) * aA,
      (colourA[1] ?? 0) * aA,
      (colourA[2] ?? 0) * aA,
      aA,
      (colourB[0] ?? 0) * aB,
      (colourB[1] ?? 0) * aB,
      (colourB[2] ?? 0) * aB,
      aB,
    ])
    lastA = colourA
    lastB = colourB
    paint.setShader(shader)
    if (!shader) paint.setColor(colourA)
  }

  return {
    draw(c, x, y, width, height, colourA, colourB) {
      prepare(colourA, colourB)
      c.save()
      c.translate(x, y)
      c.drawRect(ck.XYWHRect(0, 0, width, height), paint)
      c.restore()
    },
    delete() {
      paint.setShader?.(null)
      shader?.delete()
      shader = null
      paint.delete()
      effect?.delete()
    },
  }
}

function sameColour(a: Color, b: Color | null): boolean {
  if (a === b) return true
  if (!b) return false
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]
}
