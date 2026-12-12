// The small drawings of empty states, as the mocks draw them in the theme's colours, never a mascot.
// A page's drawing sits on a soft cobalt card with a selected dot, a tilted tile, a triangle and a
// bar; on it, a picture of what will go there (picture cards, a folder, a board, a template, a kit,
// people, a magnifier, a missing frame). A panel's drawing is the picture alone, smaller. A page that
// went wrong, or a screen too small, shows an icon on a grey tile instead.
import type { ReactNode } from 'react'

import { cn } from '@/lib/cn.ts'

import { FlashIcon } from './icons.tsx'

/** The drawings a page's empty state can show. */
export const PAGE_ARTS = ['cards', 'folder', 'board', 'template', 'media', 'kit', 'people', 'search', 'missing'] as const
/** The smaller drawings of a panel's, a tab's or a search's empty state. */
export const SMALL_ARTS = [
  'layers',
  'upload',
  'swatches',
  'clock',
  'comment',
  'find',
  'pictures',
  'archive',
  'designs',
] as const
/** The icons on a grey tile: something went wrong, or a screen is too small. */
export const TILE_ARTS = ['error', 'computer'] as const

export type EmptyArtKind = (typeof PAGE_ARTS)[number] | (typeof SMALL_ARTS)[number] | (typeof TILE_ARTS)[number]

/** How each kind of drawing is drawn: on the page's backdrop, alone and smaller, or as an icon on a tile. */
export const artLayout = (kind: EmptyArtKind): 'page' | 'small' | 'tile' =>
  (PAGE_ARTS as readonly string[]).includes(kind)
    ? 'page'
    : (SMALL_ARTS as readonly string[]).includes(kind)
      ? 'small'
      : 'tile'

/** The type sample on the kit drawing's font card. */
const TYPE_SAMPLE = 'Aa'

/** A handle of a selection: a small square in the page colour, edged in cobalt. */
const handle = (x: number, y: number) => (
  <rect
    key={`${x}-${y}`}
    x={x - 3.5}
    y={y - 3.5}
    width={7}
    height={7}
    strokeWidth={1.4}
    className="fill-bg stroke-accent"
  />
)

/** A selection's outline and its four corner handles round the box `x, y, w, h`. */
const selection = (x: number, y: number, w: number, h: number) => (
  <>
    <rect x={x} y={y} width={w} height={h} fill="none" strokeWidth={1.2} className="stroke-accent" />
    {handle(x, y)}
    {handle(x + w, y)}
    {handle(x, y + h)}
    {handle(x + w, y + h)}
  </>
)

/** A four-pointed sparkle centred on `x, y`, `r` from its centre to a point, in cobalt or `fill`. */
const sparkle = (x: number, y: number, r: number, fill = 'fill-accent') => {
  const k = r * 0.28
  return (
    <path
      d={`M${x} ${y - r} L${x + k} ${y - k} L${x + r} ${y} L${x + k} ${y + k} L${x} ${y + r} L${x - k} ${y + k} L${x - r} ${y} L${x - k} ${y - k}Z`}
      className={fill}
    />
  )
}

/**
 * A picture card `w` by `h` at `x, y`, turned `turn` degrees about its centre: a frame, a sky with a
 * sun, two hills, and a caption line, as the mocks' picture cards are.
 */
function Picture({
  x,
  y,
  w: width,
  h: height,
  turn = 0,
}: {
  x: number
  y: number
  w: number
  h: number
  turn?: number
}) {
  // Lengths kept to two decimals, so the drawing's markup stays short.
  const w = (k: number) => Math.round(width * k * 100) / 100
  const h = (k: number) => Math.round(height * k * 100) / 100
  const ground = h(0.7)
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn} ${w(0.5)} ${h(0.5)})`}>
      <rect width={width} height={height} rx={w(0.08)} strokeWidth={1.2} className="fill-card stroke-line" />
      <rect x={w(0.08)} y={h(0.08)} width={w(0.84)} height={h(0.62)} rx={w(0.05)} className="fill-hero-top" />
      <circle cx={w(0.7)} cy={h(0.26)} r={Math.round(Math.min(width, height) * 8) / 100} className="fill-art-sun" />
      <path d={`M${w(0.08)} ${ground} L${w(0.34)} ${h(0.38)} L${w(0.56)} ${ground}Z`} className="fill-hlc" />
      <path
        d={`M${w(0.4)} ${ground} L${w(0.64)} ${h(0.46)} L${w(0.92)} ${ground}Z`}
        className="fill-accent opacity-55"
      />
      <rect x={w(0.08)} y={h(0.79)} width={w(0.5)} height={Math.max(3, h(0.05))} rx={2} className="fill-line-strong" />
    </g>
  )
}

/** The page drawing's backdrop: the soft card, the selected dot, the tilted tile, the triangle and the bar. */
const backdrop = (
  <>
    <rect x={20} y={22} width={299} height={185} rx={44} className="fill-hero-top" />
    <circle cx={292} cy={44} r={20} className="fill-accent" />
    {selection(273, 24, 40, 40)}
    <rect x={10} y={128} width={48} height={48} rx={11} transform="rotate(-10 34 152)" className="fill-hlc" />
    <path d="M286 198 l26 -44 l26 44Z" className="fill-line-strong opacity-70" />
    <rect x={41} y={31} width={54} height={11} rx={6} className="fill-line-strong opacity-80" />
  </>
)

/** What each page drawing shows on its backdrop, in its 340 × 220 box. */
const PAGE: Record<(typeof PAGE_ARTS)[number], ReactNode> = {
  cards: (
    <>
      <Picture x={70} y={76} w={56} h={70} />
      <Picture x={139} y={58} w={62} h={100} />
      {selection(139, 58, 62, 100)}
      <Picture x={214} y={92} w={70} h={46} />
    </>
  ),
  folder: (
    <>
      <path
        d="M100 80 h40 l10 10 h90 a8 8 0 0 1 8 8 v78 a8 8 0 0 1 -8 8 h-140 a8 8 0 0 1 -8 -8 v-88 a8 8 0 0 1 8 -8Z"
        strokeWidth={1.2}
        className="fill-surface stroke-line-strong"
      />
      <Picture x={118} y={58} w={70} h={56} turn={-8} />
      <Picture x={166} y={52} w={70} h={56} turn={7} />
      <path
        d="M92 108 h156 v58 a8 8 0 0 1 -8 8 h-140 a8 8 0 0 1 -8 -8Z"
        strokeWidth={1.2}
        className="fill-card stroke-line-strong"
      />
      <rect x={108} y={126} width={70} height={7} rx={3.5} className="fill-text" />
      <rect x={108} y={140} width={46} height={6} rx={3} className="fill-line-strong" />
    </>
  ),
  board: (
    <>
      <rect
        x={66}
        y={60}
        width={208}
        height={100}
        rx={14}
        strokeWidth={1.2}
        strokeDasharray="4 4"
        className="fill-card stroke-line-strong"
      />
      <Picture x={78} y={74} w={40} h={52} />
      <Picture x={126} y={74} w={40} h={52} />
      <rect x={174} y={74} width={40} height={52} rx={4} className="fill-surface" />
      <rect x={222} y={74} width={40} height={52} rx={4} className="fill-surface" />
      {sparkle(224, 108, 7)}
      {sparkle(200, 118, 4)}
    </>
  ),
  template: (
    <>
      <rect
        x={112}
        y={54}
        width={116}
        height={112}
        rx={12}
        strokeWidth={1.2}
        className="fill-card stroke-line-strong"
      />
      <rect x={122} y={64} width={96} height={44} rx={6} className="fill-hero-top" />
      <circle cx={196} cy={78} r={7} className="fill-art-sun" />
      <rect x={122} y={116} width={66} height={8} rx={4} className="fill-text" />
      <rect x={122} y={130} width={46} height={6} rx={3} className="fill-line-strong" />
      <rect x={122} y={144} width={40} height={13} rx={6.5} className="fill-accent" />
      <rect
        x={186}
        y={138}
        width={66}
        height={44}
        rx={10}
        strokeWidth={1.4}
        strokeDasharray="4 3"
        className="fill-card stroke-accent"
      />
      <path d="M219 152 v16 M211 160 h16" strokeWidth={2} strokeLinecap="round" className="stroke-accent" />
    </>
  ),
  media: (
    <>
      <Picture x={106} y={62} w={128} h={100} />
      <circle cx={232} cy={154} r={20} className="fill-accent" />
      <path d="M232 145 v18 M223 154 h18" strokeWidth={2.6} strokeLinecap="round" className="stroke-on-accent" />
    </>
  ),
  kit: (
    <>
      <circle cx={94} cy={88} r={17} strokeWidth={3} className="fill-text stroke-card" />
      <circle cx={124} cy={88} r={17} strokeWidth={3} className="fill-art-sun stroke-card" />
      <circle cx={154} cy={88} r={17} strokeWidth={3} className="fill-accent stroke-card" />
      <rect x={172} y={62} width={76} height={52} rx={10} strokeWidth={1.2} className="fill-card stroke-line-strong" />
      <text
        x={210}
        y={97}
        textAnchor="middle"
        fontSize={28}
        fontWeight={600}
        letterSpacing={-1}
        className="fill-text font-sans"
      >
        {TYPE_SAMPLE}
      </text>
      <rect x={94} y={122} width={68} height={40} rx={10} className="fill-text" />
      <rect x={106} y={134} width={16} height={16} rx={4} className="fill-accent" />
      <rect x={128} y={138} width={24} height={7} rx={3.5} className="fill-bg" />
      <rect x={172} y={126} width={76} height={9} rx={4.5} className="fill-line-strong" />
      <rect x={172} y={142} width={52} height={9} rx={4.5} className="fill-surface" />
    </>
  ),
  people: (
    <>
      <circle cx={110} cy={112} r={34} strokeWidth={5} className="fill-accent stroke-card" />
      <circle cx={170} cy={112} r={34} strokeWidth={5} className="fill-text stroke-card" />
      <circle cx={230} cy={112} r={34} strokeWidth={1.8} strokeDasharray="6 5" className="fill-card stroke-accent" />
      <path d="M230 100 v24 M218 112 h24" strokeWidth={2.4} strokeLinecap="round" className="stroke-accent" />
      {sparkle(258, 62, 9)}
    </>
  ),
  search: (
    <>
      <Picture x={100} y={66} w={96} h={96} turn={-4} />
      <circle cx={204} cy={110} r={34} strokeWidth={4.5} className="fill-card stroke-text" />
      <path d="M229 135 l25 25" strokeWidth={8} strokeLinecap="round" className="stroke-text" />
      <path
        d="M190 101 q14 -11 28 0"
        fill="none"
        strokeWidth={3}
        strokeLinecap="round"
        className="stroke-line-strong"
      />
    </>
  ),
  missing: (
    <>
      <rect
        x={110}
        y={60}
        width={120}
        height={100}
        rx={8}
        strokeWidth={1.5}
        strokeDasharray="6 5"
        className="fill-card stroke-accent"
      />
      <path d="M140 88 l60 44 M200 88 l-60 44" strokeWidth={2} strokeLinecap="round" className="stroke-line-strong" />
      <Picture x={204} y={116} w={48} h={40} turn={16} />
    </>
  ),
}

/** What each panel drawing shows, in its 200 × 110 box. */
const SMALL: Record<(typeof SMALL_ARTS)[number], ReactNode> = {
  layers: (
    <>
      <path d="M100 29 l44 20 -44 20 -44 -20Z" strokeWidth={1.2} className="fill-surface stroke-line-strong" />
      <path d="M100 45 l44 20 -44 20 -44 -20Z" strokeWidth={1.2} className="fill-hlc stroke-line-strong" />
      <path d="M100 61 l44 20 -44 20 -44 -20Z" strokeWidth={1.2} className="fill-card stroke-line-strong" />
    </>
  ),
  upload: (
    <>
      <Picture x={54} y={19} w={92} h={72} />
      <circle cx={144} cy={85} r={15} className="fill-accent" />
      <path d="M144 78 v14 M137 85 h14" strokeWidth={2.2} strokeLinecap="round" className="stroke-on-accent" />
    </>
  ),
  swatches: (
    <>
      <rect
        x={44}
        y={25}
        width={36}
        height={52}
        rx={9}
        strokeWidth={3}
        transform="rotate(-12 62 55)"
        className="fill-text stroke-card"
      />
      <rect
        x={72}
        y={33}
        width={36}
        height={52}
        rx={9}
        strokeWidth={3}
        transform="rotate(-4 90 55)"
        className="fill-art-sun stroke-card"
      />
      <rect
        x={100}
        y={25}
        width={36}
        height={52}
        rx={9}
        strokeWidth={3}
        transform="rotate(4 118 55)"
        className="fill-accent stroke-card"
      />
      <rect
        x={128}
        y={33}
        width={36}
        height={52}
        rx={9}
        strokeWidth={3}
        transform="rotate(12 146 55)"
        className="fill-hlc stroke-card"
      />
    </>
  ),
  clock: (
    <>
      <circle cx={100} cy={55} r={38} strokeWidth={1.4} className="fill-card stroke-line-strong" />
      <path d="M100 33 v22 l14 10" fill="none" strokeWidth={3} strokeLinecap="round" className="stroke-text" />
      <circle cx={100} cy={55} r={3} className="fill-accent" />
      {sparkle(144, 25, 6)}
    </>
  ),
  comment: (
    <>
      <Picture x={34} y={25} w={76} h={64} turn={-6} />
      <path
        d="M96 15 h64 a10 10 0 0 1 10 10 v30 a10 10 0 0 1 -10 10 h-40 l-14 12 v-12 h-10 a10 10 0 0 1 -10 -10 v-30 a10 10 0 0 1 10 -10Z"
        strokeWidth={2.4}
        strokeLinejoin="round"
        className="fill-card stroke-text"
      />
      <path d="M110 33 h40 M110 45 h26" strokeWidth={3} strokeLinecap="round" className="stroke-line-strong" />
      {sparkle(170, 9, 6)}
    </>
  ),
  find: (
    <>
      <Picture x={30} y={15} w={84} h={84} turn={-4} />
      <circle cx={122} cy={53} r={30} strokeWidth={4} className="fill-card stroke-text" />
      <path d="M144 75 l22 22" strokeWidth={7} strokeLinecap="round" className="stroke-text" />
      <path d="M110 45 q12 -10 24 0" fill="none" strokeWidth={3} strokeLinecap="round" className="stroke-line-strong" />
    </>
  ),
  pictures: (
    <>
      <Picture x={42} y={9} w={54} h={42} turn={-4} />
      <Picture x={104} y={9} w={54} h={42} turn={3} />
      <Picture x={42} y={59} w={54} h={42} turn={5} />
      <Picture x={104} y={59} w={54} h={42} turn={-3} />
    </>
  ),
  archive: (
    <>
      <rect
        x={50}
        y={21}
        width={100}
        height={20}
        rx={6}
        strokeWidth={1.2}
        className="fill-surface stroke-line-strong"
      />
      <path
        d="M56 41 v46 a6 6 0 0 0 6 6 h76 a6 6 0 0 0 6 -6 v-46Z"
        strokeWidth={1.2}
        className="fill-card stroke-line-strong"
      />
      <rect x={86} y={55} width={28} height={7} rx={3.5} className="fill-line-strong" />
    </>
  ),
  designs: (
    <>
      <Picture x={26} y={30} w={52} h={62} turn={-6} />
      <Picture x={122} y={34} w={54} h={58} turn={6} />
      <Picture x={70} y={16} w={60} h={84} />
      {selection(70, 16, 60, 84)}
      {sparkle(166, 18, 7)}
      {sparkle(36, 18, 4, 'fill-art-sun')}
    </>
  ),
}

export function EmptyArt({ kind, className }: { kind: EmptyArtKind; className?: string | undefined }) {
  const layout = artLayout(kind)
  if (layout === 'tile')
    return (
      <span
        aria-hidden
        data-art={kind}
        className={cn('grid size-14 shrink-0 place-items-center rounded-2xl bg-surface text-muted', className)}
      >
        {kind === 'error' ? <FlashIcon className="size-6" /> : <ComputerIcon />}
      </span>
    )
  const page = layout === 'page'
  return (
    <svg
      aria-hidden
      data-art={kind}
      viewBox={page ? '0 0 340 220' : '0 0 200 110'}
      className={cn('block shrink-0 overflow-visible', page ? 'h-55 w-85' : 'h-27.5 w-50', className)}
    >
      {page ? (
        <>
          {backdrop}
          {PAGE[kind as (typeof PAGE_ARTS)[number]]}
        </>
      ) : (
        SMALL[kind as (typeof SMALL_ARTS)[number]]
      )}
    </svg>
  )
}

/** A laptop's outline, as the phone's coming-soon page draws it. */
function ComputerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-7"
    >
      <path d="M4 5h16v10H4z M2 19h20" />
    </svg>
  )
}
