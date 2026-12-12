import { studioInk, stamps } from '@/components/ui/studio-art.tsx'
import { projectIllustrations } from './project-illustrations.tsx'
import type { ProjectMotif } from './project-motifs.ts'
import type { ReactNode } from 'react'

const { paper, ink, peach, mint, coral, lilac } = studioInk
const line = 'var(--accent-text)'

const subjects = { ...stamps, ...projectIllustrations }

function draw(kind: ProjectMotif, x: number, y: number, scale = 1, turn = 0) {
  return <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${scale}) translate(-40 -40)`}>{subjects[kind]}</g>
}

function cloud(x: number, y: number, s = 1) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 0Q-5-9 5-9C5-23 25-21 25-10Q40-13 36 0Z"
      fill={paper}
      strokeWidth="1.3"
    />
  )
}

function sun(x: number, y: number, r = 16) {
  return <circle cx={x} cy={y} r={r} fill={peach} />
}

function trail(d: string) {
  return <path d={d} stroke={line} strokeDasharray="3 4" strokeLinecap="round" />
}

function shade(x: number, y: number, rx: number) {
  return <ellipse cx={x} cy={y} rx={rx} ry="5" fill={line} opacity=".18" stroke="none" />
}

function hills(y: number, colour: string = mint) {
  return (
    <g transform={`translate(0 ${y})`}>
      <path d="M-8 8Q38 -32 105 4T170 0V70H-8Z" fill={colour} opacity=".32" stroke="none" />
      <path d="M-8 26Q100 -12 170 5V70H-8Z" fill={colour} strokeWidth="1.2" />
    </g>
  )
}
function water(y: number) {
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

function speed(x: number, y: number) {
  return (
    <path
      transform={`translate(${x} ${y})`}
      d="M-33 -9H-3M-45 0H-14M-24 9H0"
      stroke={line}
      strokeLinecap="round"
      strokeWidth="2"
    />
  )
}

function note(x: number, y: number, s = 1) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 0v-17l10-3v5l-7 2V0C3 6 -8 7 -8 2Q-8 -3 0 0Z"
      fill={lilac}
    />
  )
}

function steam(x: number, y: number) {
  return (
    <path
      transform={`translate(${x} ${y})`}
      d="M0 0c-10-10 10-12 0-22M9 0c-8-8 8-11 2-16"
      stroke={line}
      strokeLinecap="round"
    />
  )
}
function heart(x: number, y: number, s = 1) {
  return (
    <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 1C-10 -10 -18 2 0 13C18 2 10 -10 0 1Z" fill={coral} />
  )
}

function floor(y: number) {
  return <path d={`M-8 ${y}H168V100H-8Z`} fill={line} opacity=".13" stroke="none" />
}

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
  rocket: (
    <>
      {trail('M-5 85Q34 93 77 57')}
      {draw('rocket', 92, 43, 1.16, 12)}
      {cloud(4, 86, 1.34)}
      {sun(134, 67, 10)}
    </>
  ),
  lighthouse: (
    <>
      {water(67)}
      {draw('lighthouse', 104, 40, 1.13)}
      {draw('sail', 31, 52, 0.57)}
    </>
  ),
  van: (
    <>
      {hills(47)}
      {sun(121, 26)}
      {floor(77)}
      {draw('van', 79, 47, 1.15, 5)}
      <path d="M-5 80H166" stroke={line} />
    </>
  ),
  tent: (
    <>
      {hills(63)}
      {draw('tent', 59, 45, 1.13, -2)}
      {draw('mushroom', 123, 66, 0.52)}
    </>
  ),
  suitcase: (
    <>
      {shade(88, 83, 48)}
      {draw('suitcase', 86, 42, 1.13, 14)}
      {draw('airplane', 31, 32, 0.58)}
    </>
  ),
  scooter: (
    <>
      {speed(48, 50)}
      {draw('scooter', 93, 43, 1.16)}
      <path d="M32 81H147" stroke={line} />
    </>
  ),
  train: (
    <>
      {hills(58, lilac)}
      {draw('train', 65, 45, 1.28)}
      {cloud(105, 34, 0.88)}
    </>
  ),
  parasol: (
    <>
      {sun(32, 32, 19)}
      {water(48)}
      <path d="M-8 90Q45 61 169 62V100H-8Z" fill={peach} />
      {draw('parasol', 105, 47, 1.18)}
    </>
  ),
  airplane: (
    <>
      {cloud(6, 35)}
      {cloud(107, 87, 1.55)}
      {trail('M-5 89L74 50')}
      {draw('airplane', 85, 43, 1.17, -5)}
    </>
  ),
  ferris: (
    <>
      {cloud(107, 27, 0.83)}
      {draw('ferris', 58, 44, 1.15)}
      {hills(76, lilac)}
    </>
  ),
  cactus: (
    <>
      {sun(44, 37, 22)}
      {floor(75)}
      {draw('cactus', 93, 47, 1.09)}
      {draw('cactus', 48, 61, 0.57)}
    </>
  ),
  rainbow: <>{draw('rainbow', 79, 38, 1.66)}</>,
  tulips: (
    <>
      {draw('tulips', 77, 54, 1.37)}
      <path d="M47 72H110L105 99H55Z" fill={lilac} />
    </>
  ),
  sun: (
    <>
      {draw('sun', 56, 44, 1.12)}
      {cloud(83, 79, 1.65)}
    </>
  ),
  acorn: (
    <>
      {draw('acorn', 99, 42, 1.05)}
      {draw('acorn', 52, 59, 0.69, -40)}
    </>
  ),
  storm: (
    <>
      {draw('storm', 92, 42, 1.15)}
      {cloud(17, 57, 1.04)}
      <path d="M35 67l-8 13m18-13-8 13m18-13-8 13" stroke={line} strokeWidth="2" />
    </>
  ),
  bonsai: (
    <>
      {shade(77, 78, 54)}
      {draw('bonsai', 76, 45, 1.15, 5)}
    </>
  ),
  shell: (
    <>
      <path d="M-5 73Q46 47 84 72T165 56V100H-5Z" fill={peach} />
      {draw('shell', 65, 42, 1.15, -25)}
      <circle cx="116" cy="68" r="8" fill={paper} />
      <circle cx="131" cy="69" r="4" fill={paper} />
    </>
  ),
  volcano: (
    <>
      {hills(53, lilac)}
      {draw('volcano', 90, 47, 1.13)}
    </>
  ),
  pear: <>{draw('pear', 77, 49, 1.17, 8)}</>,
  skate: (
    <>
      {speed(56, 43)}
      {draw('skate', 93, 45, 1.21, -6)}
    </>
  ),
  kite: (
    <>
      {cloud(2, 60, 0.85)}
      {cloud(99, 89, 1.06)}
      {draw('kite', 72, 46, 1.12, -23)}
    </>
  ),
  guitar: (
    <>
      {note(41, 36, 0.78)}
      {note(108, 72, 1.15)}
      {draw('guitar', 77, 44, 1.31, 16)}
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
          stroke={line}
        />
      ))}
      {draw('headphones', 80, 46, 1.19)}
    </>
  ),
  yoyo: (
    <>
      {trail('M25 19C-5 75 88 97 124 50Q152 14 116 7')}
      {draw('yoyo', 80, 43, 1.18, 28)}
    </>
  ),
  books: (
    <>
      {floor(77)}
      {draw('books', 66, 49, 1.08, -6)}
      {draw('moka', 124, 55, 0.75, -7)}
      {steam(122, 31)}
    </>
  ),
  gamepad: (
    <>
      {draw('gamepad', 80, 54, 1.34)}
      {heart(62, 10, 0.67)}
      {heart(79, 10, 0.67)}
      {heart(96, 10, 0.67)}
    </>
  ),
  lantern: (
    <>
      <path d="M-3 4Q85 35 166 1" stroke={line} />
      <circle cx="84" cy="56" r="46" fill={peach} stroke="none" opacity=".24" />
      <circle cx="84" cy="56" r="36" fill={peach} stroke="none" opacity=".32" />
      {draw('lantern', 84, 55, 1, -4)}
    </>
  ),
  dice: (
    <>
      {shade(80, 79, 61)}
      {draw('dice', 53, 43, 1.04, -5)}
      {draw('dice', 108, 51, 0.96, 23)}
    </>
  ),
  trophy: (
    <>
      <path d="M20 21l11 5m-19 15h14m105 2h14m-17-16 12-8" stroke={line} strokeWidth="3" />
      {draw('trophy', 79, 43, 1.14)}
      <path d="M23 100V85H57V78H104V85H137V100" fill={lilac} />
    </>
  ),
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
