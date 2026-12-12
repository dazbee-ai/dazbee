import type { ReactNode } from 'react'

import { studioInk } from '@/components/ui/studio-art.tsx'

import {
  cloud,
  coverLine as line,
  drawSubject as draw,
  extraCovers,
  floor,
  heart,
  hills,
  note,
  shade,
  steam,
  sun,
  trail,
  water,
} from './project-cover-scenes.tsx'
import type { ProjectMotif } from './project-motifs.ts'

const { paper, ink, peach, mint, coral, lilac } = studioInk

// Each subject has its own framing. Coordinates are on a 160 x 96 artboard.
const covers = {
  cat: (
    <>
      {floor(72)}
      <ellipse cx="75" cy="74" rx="62" ry="12" fill={lilac} />
      {draw('cat', 72, 42, 1.12)}
      <circle cx="127" cy="72" r="10" fill={coral} />
      <path d="M121 65q10 3 11 15m-13-10 9 11m6-13q-3 11 14 11" strokeWidth="1" />
    </>
  ),
  sail: (
    <>
      {sun(118, 36, 20)}
      {cloud(22, 31, 0.7)}
      {water(63)}
      {draw('sail', 64, 43, 1.03)}
    </>
  ),
  cherries: <>{draw('cherries', 83, 48, 1.2, 14)}</>,
  peak: (
    <>
      {cloud(107, 31)}
      {draw('peak', 118, 56, 0.94)}
      {draw('peak', 51, 45, 1.23)}
      <path d="M-5 82Q42 68 88 79T165 69V105H-5Z" fill={paper} />
    </>
  ),
  moka: (
    <>
      {shade(76, 80, 58)}
      {draw('moka', 64, 47, 1.03, -7)}
      <path d="M100 60h26q16 0 9 11h-11q-10 18-22 1Z" fill={paper} />
      <ellipse cx="113" cy="60" rx="13" ry="3" fill={ink} />
      {steam(110, 52)}
    </>
  ),
  bloom: (
    <>
      {draw('bloom', 21, 71, 0.7)}
      {draw('bloom', 133, 25, 0.68)}
      {draw('bloom', 80, 46, 1.18)}
    </>
  ),
  orbit: (
    <>
      <circle cx="29" cy="28" r="12" fill={peach} />
      <path d="M-5 74L158 6M8 90L166 23" stroke={line} opacity=".35" />
      {draw('orbit', 95, 50, 1.34)}
    </>
  ),
  music: (
    <>
      {draw('music', 64, 48, 1.2)}
      {note(120, 36)}
      {note(137, 56, 0.64)}
    </>
  ),
  cabin: (
    <>
      {hills(51)}
      {draw('cabin', 90, 45, 1.13)}
      <path d="M77 71Q63 81 39 99H77L88 71" fill={paper} />
      {cloud(15, 28, 0.85)}
    </>
  ),
  fish: (
    <>
      {draw('fish', 117, 22, 0.46)}
      {draw('fish', 132, 64, 0.52)}
      {draw('fish', 54, 52, 1.13)}
      <path d="M-5 96Q12 68 18 96Q30 79 39 98" fill={mint} />
    </>
  ),
  air: (
    <>
      {cloud(15, 39, 0.9)}
      {cloud(112, 68, 1.45)}
      {draw('air', 84, 45, 1.09)}
      {cloud(29, 85, 1.22)}
    </>
  ),
  mushroom: (
    <>
      {hills(66)}
      {draw('mushroom', 106, 57, 0.71, 13)}
      {draw('mushroom', 56, 43, 1.22, -12)}
    </>
  ),
  bee: (
    <>
      {trail('M175 36Q101 0 112 51C120 85 156 51 105 51L70 60')}
      {draw('bee', 50, 42, 1.13)}
    </>
  ),
  frog: (
    <>
      {draw('frog', 80, 61, 1.68)}
      {water(74)}
    </>
  ),
  whale: (
    <>
      {sun(134, 21, 10)}
      {draw('whale', 72, 36, 1.26)}
      {water(73)}
    </>
  ),
  snail: (
    <>
      {floor(72)}
      <path d="M78 73Q132 85 165 71" stroke={line} strokeWidth="3" />
      {draw('snail', 53, 45, 1.06)}
    </>
  ),
  rabbit: (
    <>
      {draw('rabbit', 87, 56, 1.45)}
      {heart(31, 38)}
      {heart(45, 18, 0.65)}
    </>
  ),
  owl: (
    <>
      <path d="M-10 85Q87 80 170 53L168 64Q80 91 -10 94Z" fill={peach} />
      <path d="M115 68Q115 44 144 41Q144 62 115 68Z" fill={mint} />
      {draw('owl', 63, 44, 1.06, -6)}
    </>
  ),
  penguin: (
    <>
      {floor(72)}
      {draw('penguin', 109, 57, 0.79, 16)}
      {draw('penguin', 55, 43, 1.17, -6)}
    </>
  ),
  butterfly: (
    <>
      {trail('M-8 82Q56 95 58 61C61 20 17 40 46 56Q71 71 105 41')}
      {draw('butterfly', 104, 39, 1.09, 12)}
    </>
  ),
  fox: (
    <>
      {draw('fox', 78, 48, 1.32)}
      <path d="M113 93Q112 62 160 56Q165 93 113 93Z" fill={coral} />
      <path d="M142 60L134 69 146 69 139 81 155 76 160 56Z" fill={paper} />
    </>
  ),
  turtle: (
    <>
      {sun(127, 26, 12)}
      {hills(63, peach)}
      {draw('turtle', 73, 46, 1.25)}
    </>
  ),
  gelato: (
    <>
      {draw('gelato', 65, 48, 1.17, -23)}
      {draw('gelato', 102, 50, 1.12, 8)}
    </>
  ),
  toast: (
    <>
      {shade(80, 80, 54)}
      {draw('toast', 86, 43, 1.07, 18)}
      {draw('toast', 65, 45, 1.1)}
    </>
  ),
  ramen: (
    <>
      {steam(71, 30)}
      {shade(79, 83, 44)}
      {draw('ramen', 80, 50, 1.16)}
    </>
  ),
  strawberry: (
    <>
      {draw('strawberry', 91, 45, 1.09, 38)}
      {draw('strawberry', 51, 62, 0.76, -12)}
    </>
  ),
  pretzel: <>{draw('pretzel', 78, 45, 1.36, -17)}</>,
  watermelon: (
    <>
      {draw('watermelon', 47, 33, 1.09, -12)}
      {draw('watermelon', 111, 46, 1.11, 35)}
    </>
  ),
  soda: (
    <>
      {shade(73, 81, 51)}
      {draw('soda', 63, 43, 1.14)}
      {draw('cherries', 111, 67, 0.55, 19)}
    </>
  ),
  cake: (
    <>
      {floor(72)}
      {draw('cake', 84, 43, 1.2)}
      {heart(33, 26, 0.72)}
    </>
  ),
  avocado: (
    <>
      {draw('avocado', 58, 47, 1.14, -27)}
      {heart(79, 13, 0.7)}
      {draw('avocado', 106, 55, 1, 5)}
    </>
  ),
  sushi: (
    <>
      <ellipse cx="80" cy="67" rx="72" ry="16" fill={lilac} />
      {draw('sushi', 49, 48, 0.93, 6)}
      {draw('sushi', 106, 53, 0.9, 12)}
      <path d="M86 22L150 7M85 24L151 16" stroke={line} strokeWidth="3" />
    </>
  ),
  ...extraCovers,
} satisfies Record<ProjectMotif, ReactNode>

export function ProjectCover({ motif }: { motif: ProjectMotif }) {
  return (
    <svg
      aria-hidden="true"
      data-art={motif}
      viewBox="0 0 160 96"
      preserveAspectRatio="xMidYMid slice"
      className="size-full bg-accent-soft/50"
      stroke={ink}
      strokeWidth="1.6"
      strokeLinejoin="round"
      fill="none"
    >
      {covers[motif]}
    </svg>
  )
}
