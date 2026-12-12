// Screen-print palette shared by format stamps and full-size illustrations.
// Each drawing uses an 80-unit square and stays legible down to 40px.
import type { ReactNode } from 'react'

import type { StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'

import type { SMALL_ARTS } from './empty-art.tsx'
import { motifStamps, studioInk } from './studio-stamps.tsx'

export { studioInk }

const { paper, ink, peach, lilac, mint, coral, blue } = studioInk

function Print({ x = 0, y = 0, turn = 0 }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn} 40 40)`}>
      <path d="M16 12h46l5 5v53H21l-5-5Z" fill={lilac} />
      <path d="M16 12h46v53H16Z" fill={paper} />
      <path d="M22 18h34v32H22Z" fill={mint} />
      <circle cx="43" cy="29" r="7" fill={peach} />
      <path d="M22 42l10-12 10 13 7-7 7 8v6H22Z" fill={blue} />
      <path d="M22 57h17" strokeWidth="3" />
    </g>
  )
}

function Video() {
  return (
    <g transform="rotate(-9 40 40)">
      <path d="M13 29h54l4 4v36H17l-4-4Z" fill={coral} />
      <path d="M13 29h54v36H13Z" fill={lilac} />
      <path d="M33 39v18l16-9Z" fill={paper} />
      <path d="M13 29h54v7H13zM12 28 8 18 61 5l3 10Z" fill={ink} />
      <path d="m19 16-4 10m19-14-4 10m19-14-4 10M21 29l5 7m10-7 5 7m10-7 5 7" stroke={paper} strokeWidth="6" />
      <circle cx="14" cy="29" r="5" fill={peach} />
    </g>
  )
}

function Folder() {
  return (
    <g transform="rotate(-8 40 40)">
      <path d="M8 62V18h21l6 7h33v40H13Z" fill={coral} />
      <path d="M13 60 8 24l43-10 8 42Z" fill={paper} />
      <g transform="translate(24 7) scale(.66)">
        <Print turn={18} />
      </g>
      <path d="M8 62V33h29l6-5h31l-6 37H13Z" fill={peach} />
      <path d="m8 62 58 0 8-34-6 37H13Z" fill={ink} />
      <path d="M16 41h17m-17 5h10" strokeWidth="2.5" />
      <path d="M45 60 64 30h6L51 60Zm-7 0 19-30h3L41 60Z" fill={paper} stroke="none" />
    </g>
  )
}

function Lens() {
  return (
    <g transform="rotate(-8 40 40)">
      <path d="m40 46 9-9 23 24-10 9Z" fill={lilac} />
      <circle cx="32" cy="34" r="23" fill={coral} />
      <circle cx="29" cy="30" r="23" fill={peach} />
      <circle cx="29" cy="30" r="16" fill={mint} />
      <path d="M18 32 31 17m-9 23 15-18" stroke={paper} strokeWidth="4" />
      <path d="m51 57 10-10" />
    </g>
  )
}

export const stamps = {
  ...motifStamps,
  social: (
    <g transform="rotate(-8 40 40)">
      <Print />
      <path d="M42 7h31v23H62l-8 7v-7H42Z" fill={coral} />
      <path d="M57 25q-13-9-7-13 4-2 7 2 4-4 7-2 6 4-7 13" fill={paper} />
    </g>
  ),
  ad: (
    <g transform="rotate(-14 40 40)">
      <path d="M18 41h14l5 26H24Z" fill={mint} />
      <path d="M10 30h21l26-13v41L31 47H10Z" fill={peach} />
      <path d="M10 30h18v17H10Z" fill={paper} />
      <ellipse cx="56" cy="37" rx="9" ry="22" fill={coral} />
      <ellipse cx="57" cy="37" rx="5" ry="14" fill={ink} />
      <path d="M69 37h9m-10-8 7-5m-7 21 7 5" stroke={peach} strokeWidth="3" />
    </g>
  ),
  video: <Video />,
  story: (
    <g transform="rotate(11 40 40)">
      <rect x="24" y="10" width="36" height="61" rx="5" fill={blue} />
      <rect x="20" y="7" width="36" height="61" rx="5" fill={paper} />
      <path d="M24 13h28v46H24Z" fill={lilac} />
      <path d="m45 17-17 22h9l-5 16 17-24H39Z" fill={peach} />
      <path d="M34 63h8" strokeWidth="2.5" />
      <path d="M61 8q0 13 11 13-11 0-11 13 0-13-11-13 11 0 11-13" fill={paper} />
    </g>
  ),
  email: (
    <g transform="rotate(-9 40 40)">
      <path d="M9 32 39 9l30 23v34H9Z" fill={lilac} />
      <path d="M18 13h41v43H18Z" fill={paper} />
      <path d="M25 22h16m-16 7h26m-26 7h26" strokeWidth="3" />
      <path d="m9 32 30 19 30-19v34H9Z" fill={mint} />
      <path d="m9 66 30-23 30 23Z" fill={peach} />
    </g>
  ),
  banner: (
    <g transform="rotate(-11 40 40)">
      <path d="M10 24h60l5 5v31H15l-5-5Z" fill={blue} />
      <path d="M10 24h60v31H10Z" fill={coral} />
      <path d="M17 33h23m-23 6h14m-14 6h14" stroke={paper} strokeWidth="3" />
      <path d="m46 38 22 11-10 2 5 11-6 3-6-11-6 6Z" fill={paper} />
      <path d="M6 16v48M73 16v8" stroke={peach} strokeWidth="3" />
    </g>
  ),
  thumbnail: (
    <g transform="rotate(7 40 40)">
      <path d="M9 17h59l5 5v42H14l-5-5Z" fill={peach} />
      <path d="M9 17h59v42H9Z" fill={paper} />
      <path d="M14 22h49v32H14Z" fill={blue} />
      <circle cx="39" cy="38" r="14" fill={coral} />
      <path d="M35 30v16l12-8Z" fill={paper} />
    </g>
  ),
  print: (
    <g transform="rotate(-8 40 40)">
      <path d="M21 9h40v30H21Z" fill={paper} />
      <path d="M10 25h58l5 6v27H15l-5-6Z" fill={lilac} />
      <path d="M10 25h58v27H10Z" fill={mint} />
      <path d="M16 44h45" strokeWidth="5" />
      <path d="M21 44h35l-4 26H17Z" fill={paper} />
      <path d="M27 52h22m-23 6h14" strokeWidth="3" />
      <circle cx="59" cy="33" r="3" fill={peach} />
    </g>
  ),
  layers: (
    <g transform="rotate(-7 40 40)">
      {[coral, lilac, mint].map((c, i) => (
        <path key={c} transform={'translate(0 ' + i * -13 + ')'} d="M7 54 40 37l33 17-33 17Z" fill={c} />
      ))}
      <path d="m30 27 10 6 12-7" strokeWidth="3" />
    </g>
  ),
  upload: (
    <g transform="rotate(-7 40 40)">
      <path d="M9 43h61l5 6v20H14l-5-6Z" fill={lilac} />
      <path d="M9 43h61v20H9Z" fill={mint} />
      <path d="M17 49h45" strokeWidth="4" />
      <path d="M30 49V30H16L39 6l24 24H49v19Z" fill={peach} />
      <circle cx="60" cy="56" r="2" fill={coral} />
    </g>
  ),
  swatches: (
    <g transform="rotate(-12 40 40)">
      {[lilac, coral, mint, peach].map((c, i) => (
        <g key={c} transform={'translate(' + (8 + i * 15) + ' ' + (11 + i * 3) + ')'}>
          <rect width="21" height="49" fill={c} />
          <path d="M0 33h21v16H0Z" fill={paper} />
          <circle cx="10" cy="41" r="2" fill={ink} />
        </g>
      ))}
    </g>
  ),
  clock: (
    <g transform="rotate(-10 40 40)">
      <circle cx="43" cy="43" r="30" fill={coral} />
      <circle cx="38" cy="38" r="30" fill={peach} />
      <circle cx="38" cy="38" r="24" fill={paper} />
      <path d="M38 19v19l14 8" strokeWidth="4" />
      <circle cx="38" cy="38" r="4" fill={lilac} />
    </g>
  ),
  comment: (
    <g transform="rotate(-8 40 40)">
      <path d="M22 24h50v35H60v12L46 59H22Z" fill={lilac} />
      <path d="M8 11h51v35H34L20 58V46H8Z" fill={mint} />
      <path d="M17 23h33m-33 9h22" strokeWidth="3" />
    </g>
  ),
  find: <Lens />,
  pictures: <Print turn={-8} />,
  archive: (
    <g transform="rotate(-8 40 40)">
      <path d="M13 25h54v40H13Z" fill={coral} />
      <path d="M8 13h64v17H8Z" fill={peach} />
      <path d="M25 37h30v13H25Z" fill={paper} />
      <path d="M31 43h18" strokeWidth="2.5" />
    </g>
  ),
  designs: (
    <>
      <Print x={-7} turn={-9} />
      <path d="M44 33 73 51l-13 2 8 15-8 4-8-15-9 10Z" fill={peach} />
    </>
  ),
  folder: <Folder />,
  search: <Lens />,
  media: (
    <>
      <Print x={-8} turn={-13} />
      <Print x={8} turn={10} />
    </>
  ),
  template: (
    <g transform="rotate(-9 40 40)">
      <path d="M14 9h49l5 5v59H19l-5-5Z" fill={mint} />
      <path d="M14 9h49v59H14Z" fill={paper} />
      <path d="M20 16h37v21H20Z" fill={lilac} />
      <path d="M22 33 33 20l12 14" fill={peach} />
      <path d="M20 45h25m-25 7h18" strokeWidth="3" />
      <path d="M48 43h21v29L59 64 48 72Z" fill={coral} />
    </g>
  ),
  kit: (
    <g transform="rotate(-10 40 40)">
      <path d="M8 18h45v45H8Z" fill={lilac} />
      <path d="m14 51 11-25h7l10 25h-7l-2-5H23l-2 5Zm11-11h6l-3-9Z" fillRule="evenodd" fill={ink} stroke="none" />
      {[mint, coral, peach].map((color, i) => (
        <g key={color} transform={`rotate(${55 - i * 33} 44 58)`}>
          <path d="M35 9h18v57H35Z" fill={color} />
          <path d="M35 26h18m-18 16h18" />
          <circle cx="44" cy="58" r="3" fill={paper} />
        </g>
      ))}
    </g>
  ),
  people: (
    <g>
      <circle cx="27" cy="23" r="13" fill={peach} />
      <path d="M6 62q0-44 42-18v18Z" fill={mint} />
      <circle cx="52" cy="30" r="13" fill={paper} />
      <path d="M30 68q2-42 44-13v13Z" fill={lilac} />
    </g>
  ),
  missing: (
    <g transform="rotate(-8 40 40)">
      <path d="M38 7 75 68H5Z" fill={peach} />
      <path d="M39 28v20m0 5v6" strokeWidth="6" />
    </g>
  ),
  board: (
    <g>
      <path d="M7 14h65v50H7Z" fill={paper} />
      <path d="M13 19h23v22H13Z" fill={peach} />
      <path d="M24 40v10h20" fill="none" />
      <g transform="translate(31 17) scale(.7)">
        <Print turn={8} />
      </g>
    </g>
  ),
} satisfies Record<
  | 'sail'
  | 'cat'
  | 'moka'
  | 'cherries'
  | 'cabin'
  | 'music'
  | 'peak'
  | 'mushroom'
  | 'air'
  | 'fish'
  | 'nib'
  | 'type'
  | 'bloom'
  | 'orbit'
  | 'pencil'
  | 'window'
  | 'logo'
  | 'parcel'
  | StudioFormatId
  | (typeof SMALL_ARTS)[number]
  | 'folder'
  | 'search'
  | 'media'
  | 'template'
  | 'kit'
  | 'people'
  | 'missing'
  | 'board',
  ReactNode
>

export function StudioArt({
  kind,
  className,
  scene = false,
  children,
}: {
  kind: keyof typeof stamps | 'cards'
  className?: string | undefined
  children?: ReactNode
  scene?: boolean | 'plain'
}) {
  return (
    <svg
      aria-hidden
      data-art={kind}
      className={cn('block shrink-0 overflow-visible', className)}
      viewBox={scene ? '-34 -7 148 94' : '0 0 80 80'}
      fill="none"
      stroke={ink}
      strokeWidth={1.6}
      strokeLinejoin="round"
    >
      {scene === true && (
        <>
          <ellipse
            cx="40"
            cy="41"
            rx="66"
            ry="22"
            transform="rotate(-17 40 41)"
            stroke="var(--line-strong)"
            strokeWidth=".55"
          />
          <ellipse
            cx="40"
            cy="42"
            rx="56"
            ry="28"
            transform="rotate(22 40 42)"
            stroke="var(--line-strong)"
            strokeDasharray="2 2"
            strokeWidth=".5"
          />
          <path d="M-9 7q0 13 12 13-12 0-12 13 0-13-12-13 12 0 12-13" fill={peach} strokeWidth=".7" />
          <path d="M89 50q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9" fill="var(--text)" stroke="none" />
          <circle cx="92" cy="16" r="4" fill={mint} strokeWidth=".8" />
        </>
      )}
      {children ?? stamps[kind === 'cards' ? 'media' : kind]}
    </svg>
  )
}
