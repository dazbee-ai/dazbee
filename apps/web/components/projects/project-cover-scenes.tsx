// Shared backdrop primitives and extended scene compositions for ProjectCover (160 × 96 artboard).
import type { ReactNode } from 'react'

import { stamps, studioInk } from '@/components/ui/studio-art.tsx'

import { projectIllustrations } from './project-illustrations.tsx'
import type { ProjectMotif } from './project-motifs.ts'

const { paper, peach, mint, coral, lilac } = studioInk
export const coverLine = 'var(--accent-text)'

const subjects = { ...stamps, ...projectIllustrations }

export function drawSubject(kind: ProjectMotif, x: number, y: number, scale = 1, turn = 0) {
  return <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${scale}) translate(-40 -40)`}>{subjects[kind]}</g>
}

export function cloud(x: number, y: number, s = 1) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 0Q-5-9 5-9C5-23 25-21 25-10Q40-13 36 0Z"
      fill={paper}
      strokeWidth="1.3"
    />
  )
}

export function sun(x: number, y: number, r = 16) {
  return <circle cx={x} cy={y} r={r} fill={peach} />
}

export function trail(d: string) {
  return <path d={d} stroke={coverLine} strokeDasharray="3 4" strokeLinecap="round" />
}

export function shade(x: number, y: number, rx: number) {
  return <ellipse cx={x} cy={y} rx={rx} ry="5" fill={coverLine} opacity=".18" stroke="none" />
}

export function hills(y: number, colour: string = mint) {
  return (
    <g transform={`translate(0 ${y})`}>
      <path d="M-8 8Q38 -32 105 4T170 0V70H-8Z" fill={colour} opacity=".32" stroke="none" />
      <path d="M-8 26Q100 -12 170 5V70H-8Z" fill={colour} strokeWidth="1.2" />
    </g>
  )
}

export function water(y: number) {
  return (
    <g transform={`translate(0 ${y})`}>
      <path d="M-8 2Q12 -3 32 1T74 0T115 1T169 0V70H-8Z" fill={mint} />
      <path
        d="M10 11H32M23 18H42M85 22H124M121 11H149M58 9H75"
        stroke={paper}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </g>
  )
}

export function speed(x: number, y: number) {
  return (
    <path
      transform={`translate(${x} ${y})`}
      d="M-33 -9H-3M-45 0H-14M-24 9H0"
      stroke={coverLine}
      strokeLinecap="round"
      strokeWidth="2"
    />
  )
}

export function note(x: number, y: number, s = 1) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 0v-17l10-3v5l-7 2V0C3 6 -8 7 -8 2Q-8 -3 0 0Z"
      fill={lilac}
    />
  )
}

export function steam(x: number, y: number) {
  return (
    <path
      transform={`translate(${x} ${y})`}
      d="M0 0c-10-10 10-12 0-22M9 0c-8-8 8-11 2-16"
      stroke={coverLine}
      strokeLinecap="round"
    />
  )
}

export function heart(x: number, y: number, s = 1) {
  return (
    <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 1C-10 -10 -18 2 0 13C18 2 10 -10 0 1Z" fill={coral} />
  )
}

export function floor(y: number) {
  return <path d={`M-8 ${y}H168V100H-8Z`} fill={coverLine} opacity=".13" stroke="none" />
}

export const extraCovers = {
  rocket: (
    <>
      {trail('M-5 85Q34 93 77 57')}
      {drawSubject('rocket', 92, 43, 1.16, 12)}
      {cloud(4, 86, 1.34)}
      {sun(134, 67, 10)}
    </>
  ),
  lighthouse: (
    <>
      {water(67)}
      {drawSubject('lighthouse', 104, 40, 1.13)}
      {drawSubject('sail', 31, 52, 0.57)}
    </>
  ),
  van: (
    <>
      {hills(47)}
      {sun(121, 26)}
      {floor(77)}
      {drawSubject('van', 79, 47, 1.15, 5)}
      <path d="M-5 80H166" stroke={coverLine} />
    </>
  ),
  tent: (
    <>
      {hills(63)}
      {drawSubject('tent', 59, 45, 1.13, -2)}
      {drawSubject('mushroom', 123, 66, 0.52)}
    </>
  ),
  suitcase: (
    <>
      {shade(88, 83, 48)}
      {drawSubject('suitcase', 86, 42, 1.13, 14)}
      {drawSubject('airplane', 31, 32, 0.58)}
    </>
  ),
  scooter: (
    <>
      {speed(48, 50)}
      {drawSubject('scooter', 93, 43, 1.16)}
      <path d="M32 81H147" stroke={coverLine} />
    </>
  ),
  train: (
    <>
      {hills(58, lilac)}
      {drawSubject('train', 65, 45, 1.28)}
      {cloud(105, 34, 0.88)}
    </>
  ),
  parasol: (
    <>
      {sun(32, 32, 19)}
      {water(48)}
      <path d="M-8 90Q45 61 169 62V100H-8Z" fill={peach} />
      {drawSubject('parasol', 105, 47, 1.18)}
    </>
  ),
  airplane: (
    <>
      {cloud(6, 35)}
      {cloud(107, 87, 1.55)}
      {trail('M-5 89L74 50')}
      {drawSubject('airplane', 85, 43, 1.17, -5)}
    </>
  ),
  ferris: (
    <>
      {cloud(107, 27, 0.83)}
      {drawSubject('ferris', 58, 44, 1.15)}
      {hills(76, lilac)}
    </>
  ),
  cactus: (
    <>
      {sun(44, 37, 22)}
      {floor(75)}
      {drawSubject('cactus', 93, 47, 1.09)}
      {drawSubject('cactus', 48, 61, 0.57)}
    </>
  ),
  rainbow: <>{drawSubject('rainbow', 79, 38, 1.66)}</>,
  tulips: (
    <>
      {drawSubject('tulips', 77, 54, 1.37)}
      <path d="M47 72H110L105 99H55Z" fill={lilac} />
    </>
  ),
  sun: (
    <>
      {drawSubject('sun', 56, 44, 1.12)}
      {cloud(83, 79, 1.65)}
    </>
  ),
  acorn: (
    <>
      {drawSubject('acorn', 99, 42, 1.05)}
      {drawSubject('acorn', 52, 59, 0.69, -40)}
    </>
  ),
  storm: (
    <>
      {drawSubject('storm', 92, 42, 1.15)}
      {cloud(17, 57, 1.04)}
      <path d="M35 67l-8 13m18-13-8 13m18-13-8 13" stroke={coverLine} strokeWidth="2" />
    </>
  ),
  bonsai: (
    <>
      {shade(77, 78, 54)}
      {drawSubject('bonsai', 76, 45, 1.15, 5)}
    </>
  ),
  shell: (
    <>
      <path d="M-5 73Q46 47 84 72T165 56V100H-5Z" fill={peach} />
      {drawSubject('shell', 65, 42, 1.15, -25)}
      <circle cx="116" cy="68" r="8" fill={paper} />
      <circle cx="131" cy="69" r="4" fill={paper} />
    </>
  ),
  volcano: (
    <>
      {hills(53, lilac)}
      {drawSubject('volcano', 90, 47, 1.13)}
    </>
  ),
  pear: <>{drawSubject('pear', 77, 49, 1.17, 8)}</>,
  skate: (
    <>
      {speed(56, 43)}
      {drawSubject('skate', 93, 45, 1.21, -6)}
    </>
  ),
  kite: (
    <>
      {cloud(2, 60, 0.85)}
      {cloud(99, 89, 1.06)}
      {drawSubject('kite', 72, 46, 1.12, -23)}
    </>
  ),
  guitar: (
    <>
      {note(41, 36, 0.78)}
      {note(108, 72, 1.15)}
      {drawSubject('guitar', 77, 44, 1.31, 16)}
    </>
  ),
  headphones: (
    <>
      {Array.from({ length: 18 }, (_, i) => (
        <path
          key={i}
          transform={`translate(${i * 9 + 3} 49) scale(1 ${1 + Math.cos(i * 2) * 0.7})`}
          d="M0 -11V11"
          opacity=".45"
          strokeWidth="3"
          strokeLinecap="round"
          stroke={coverLine}
        />
      ))}
      {drawSubject('headphones', 80, 46, 1.19)}
    </>
  ),
  yoyo: (
    <>
      {trail('M25 19C-5 75 88 97 124 50Q152 14 116 7')}
      {drawSubject('yoyo', 80, 43, 1.18, 28)}
    </>
  ),
  books: (
    <>
      {floor(77)}
      {drawSubject('books', 66, 49, 1.08, -6)}
      {drawSubject('moka', 124, 55, 0.75, -7)}
      {steam(122, 31)}
    </>
  ),
  gamepad: (
    <>
      {drawSubject('gamepad', 80, 54, 1.34)}
      {heart(62, 10, 0.67)}
      {heart(79, 10, 0.67)}
      {heart(96, 10, 0.67)}
    </>
  ),
  lantern: (
    <>
      <path d="M-3 4Q85 35 166 1" stroke={coverLine} />
      <circle cx="84" cy="56" r="46" fill={peach} stroke="none" opacity=".24" />
      <circle cx="84" cy="56" r="36" fill={peach} stroke="none" opacity=".32" />
      {drawSubject('lantern', 84, 55, 1, -4)}
    </>
  ),
  dice: (
    <>
      {shade(80, 79, 61)}
      {drawSubject('dice', 53, 43, 1.04, -5)}
      {drawSubject('dice', 108, 51, 0.96, 23)}
    </>
  ),
  trophy: (
    <>
      <path d="M20 21l11 5m-19 15h14m105 2h14m-17-16 12-8" stroke={coverLine} strokeWidth="3" />
      {drawSubject('trophy', 79, 43, 1.14)}
      <path d="M23 100V85H57V78H104V85H137V100" fill={lilac} />
    </>
  ),
} satisfies Partial<Record<ProjectMotif, ReactNode>>
