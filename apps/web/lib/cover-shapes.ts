import { projectIllustrations } from './project-illustrations.ts'
import { palette } from './studio-stamps.ts'

export type Motif = keyof typeof projectIllustrations
export type CoverPath = {
  d: string
  fill?: string | undefined
  stroke?: string
  strokeWidth?: number | undefined
  transform?: string
}

const { red } = palette
export const backgrounds = {
  paper: '#fff9e9',
  sky: '#cdeaff',
  mint: '#ccefdc',
  pink: '#ffd4d9',
  cream: '#ffedbc',
  lilac: '#e4daff',
  peach: '#ffdbc1',
  lake: '#75cddd',
}
const { paper, lake } = backgrounds

export const path = (d: string, fill?: string, strokeWidth?: number): CoverPath => ({ d, fill, strokeWidth })
export const paint = (d: string, fill: string): CoverPath => ({ d, fill, stroke: 'none' })
export const oval = (x: number, y: number, rx: number, ry: number, fill: string) =>
  paint(`M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`, fill)
export const disc = (x: number, y: number, r: number, fill: string) => oval(x, y, r, r, fill)
export const star = (x: number, y: number, s = 1, fill = paper): CoverPath => ({
  d: 'M0 -9Q1 -1 8 0Q1 1 0 9Q-1 1 -8 0Q-1 -1 0 -9Z',
  transform: `translate(${x} ${y}) scale(${s})`,
  fill,
})
export const cloud = (x: number, y: number, s = 1): CoverPath => ({
  d: 'M0 0Q-4 -10 7 -9C8 -24 27 -22 28 -10Q42 -12 40 0Z',
  transform: `translate(${x} ${y}) scale(${s})`,
  fill: paper,
  strokeWidth: 1.35,
})
export const heart = (x: number, y: number, s = 1): CoverPath => ({
  d: 'M0 1C-10 -11 -18 2 0 13C18 2 10 -11 0 1Z',
  fill: red,
  transform: `translate(${x} ${y}) scale(${s})`,
})
export const sea = (y: number, fill = lake): CoverPath[] => [
  path(`M-4 ${y}q16 -4 34 0t34 0t34 0t34 0t34 0v64H-4Z`, fill),
  {
    d: 'M8 11h19m8 8h14m23 -10h20m22 7h27m-8 -8h18M58 25h23',
    stroke: paper,
    strokeWidth: 2.2,
    transform: `translate(0 ${y})`,
  },
]

// Position the centre of a 100 × 64 drawing, keeping the pen weight legible at smaller scales.
export function draw(key: Motif, x: number, y: number, scale = 1, turn = 0, tint?: string): CoverPath[] {
  const { spot, contour, color } = projectIllustrations[key]
  const transform = `translate(${x} ${y}) rotate(${turn}) scale(${scale}) translate(-50 -32)`
  return [
    { ...paint(spot, tint ?? color), transform },
    { d: contour, transform, strokeWidth: scale < 0.8 ? 2.25 : 1.65 },
  ]
}

export function scene(background: string, ...layers: (CoverPath | CoverPath[])[]) {
  return [paint('M0 0H160V96H0Z', background), ...layers.flat()]
}
