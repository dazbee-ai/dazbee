import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Canvas, CanvasKit, Color } from '@dazbee/canvaskit'

import { CHECKER_CELL, checkerPainter } from './checkerboard.ts'
import { editorSurface } from './surface.ts'
import { design } from './test-design.ts'
import { editorView } from './view.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

function fakeCk(withRuntimeEffect: boolean) {
  const log: string[] = []
  const uniformsLog: number[][] = []
  const ck = {
    Paint: class {
      colour: unknown = null
      shader: unknown = null
      setColor(colour: unknown) {
        this.colour = colour
        log.push('setColor')
      }
      setShader(shader: unknown) {
        this.shader = shader
        log.push(shader ? 'setShader' : 'clearShader')
      }
      delete() {
        log.push('delete paint')
      }
    },
    XYWHRect: (x: number, y: number, w: number, h: number) => [x, y, w, h],
    ...(withRuntimeEffect
      ? {
          RuntimeEffect: {
            Make: () => ({
              makeShader: (uniforms: number[]) => {
                uniformsLog.push(uniforms)
                return { delete: () => log.push('delete shader') }
              },
              delete: () => log.push('delete effect'),
            }),
          },
        }
      : {}),
  } as unknown as CanvasKit
  const canvas = {
    save: () => log.push('save'),
    translate: (x: number, y: number) => log.push(`translate ${x} ${y}`),
    drawRect: (rect: number[]) => log.push(`rect ${rect.join(' ')}`),
    restore: () => log.push('restore'),
  } as unknown as Canvas
  return { ck, canvas, log, uniformsLog }
}

const DARK_A = Float32Array.from([0.11, 0.125, 0.118, 1]) as Color
const DARK_B = Float32Array.from([0.141, 0.157, 0.149, 1]) as Color
const LIGHT_A = Float32Array.from([0.933, 0.945, 0.937, 1]) as Color
const LIGHT_B = Float32Array.from([1, 1, 1, 1]) as Color

describe('checkerPainter', () => {
  it('caches the RuntimeEffect shader across frames, rebuilds on theme change, and frees all handles on delete', () => {
    const { ck, canvas, log, uniformsLog } = fakeCk(true)
    const painter = checkerPainter(ck)
    painter.draw(canvas, 12, 24, 300, 200, DARK_A, DARK_B)
    painter.draw(canvas, 40, 50, 300, 200, DARK_A, DARK_B)
    expect(uniformsLog).toHaveLength(1)
    expect(uniformsLog[0]?.[0]).toBe(CHECKER_CELL)

    painter.draw(canvas, 12, 24, 300, 200, LIGHT_A, LIGHT_B)
    expect(uniformsLog).toHaveLength(2)
    expect(log).toContain('delete shader')

    log.length = 0
    painter.delete()
    expect(log).toEqual(['clearShader', 'delete shader', 'delete paint', 'delete effect'])
  })

  it('falls back cleanly to a solid fill when RuntimeEffect is unavailable', () => {
    const { ck, canvas, log } = fakeCk(false)
    const painter = checkerPainter(ck)
    painter.draw(canvas, 10, 20, 100, 80, LIGHT_A, LIGHT_B)
    expect(log).toEqual(['setColor', 'save', 'translate 10 20', 'rect 0 0 100 80', 'restore'])
    painter.delete()
  })

  it('triggers a surface redraw immediately when documentElement data-theme mutates and disconnects on destroy', () => {
    let onMutate: (() => void) | null = null
    let disconnected = false
    vi.stubGlobal('window', { devicePixelRatio: 1 })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal(
      'MutationObserver',
      class {
        constructor(cb: () => void) {
          onMutate = cb
        }
        observe() {}
        disconnect() {
          disconnected = true
        }
      },
    )
    const ck = {
      GetWebGLContext: () => 1,
      MakeWebGLContext: () => ({ delete() {} }),
      Paint: class {
        setColor() {}
        setStyle() {}
        setStrokeWidth() {}
        setAntiAlias() {}
        setAlphaf() {}
        delete() {}
      },
      PaintStyle: { Stroke: 'stroke' },
      parseColorString: () => DARK_A,
    } as unknown as CanvasKit
    const root = { dataset: { theme: 'dark' } }
    const canvas = {
      clientWidth: 800,
      clientHeight: 600,
      width: 800,
      height: 600,
      ownerDocument: { documentElement: root },
      getBoundingClientRect: () => ({ left: 0, top: 0, x: 0, y: 0, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement
    const view = editorView({ session: { design: () => design, changes: () => 0 }, onZoom: () => {} })
    const surface = editorSurface({ ck, canvas, view, draw: () => {} })
    expect(surface.scheduled()).toBe(false)
    root.dataset.theme = 'light'
    ;(onMutate as (() => void) | null)?.()
    expect(surface.scheduled()).toBe(true)
    surface.destroy()
    expect(disconnected).toBe(true)
  })
})
