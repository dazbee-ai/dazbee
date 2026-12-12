// Screen-print palette shared by format stamps and full-size illustrations.
// Each drawing uses an 80-unit square and stays legible down to 40px.
import type { ReactNode } from 'react'

import type { StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'

import type { SMALL_ARTS } from './empty-art.tsx'

const paper = '#fffef7'
const ink = '#121115'
const peach = '#ffbc78'
const lilac = '#b596ff'
const mint = '#61ecab'
const coral = '#ff673d'
const blue = '#3355ff'

export const studioInk = { paper, ink, peach, lilac, mint, coral, blue } as const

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
  sail: (
    <g transform="rotate(-6 40 40)">
      <path d="M41 9V58M40 10L56 15 41 20" stroke="var(--text)" fill={coral} strokeWidth="2" />
      <path d="M37 14Q14 30 13 50H37Z" fill={paper} />
      <path d="M17 37L37 29V38L14 46Z" fill={lilac} />
      <path d="M46 24L68 50H46Z" fill={peach} />
      <path d="M7 55H74L60 68H21Z" fill={coral} />
      <path d="M5 66q7 6 14 0t14 0 14 0 14 0 14 0v6H5Z" fill={mint} />
    </g>
  ),
  cat: (
    <g>
      <path d="M21 62Q3 44 24 30C42 17 70 22 70 49Q70 65 50 65Z" fill={peach} />
      <path d="M44 24l4 11 4-11m4 2 1 10 5-7" fill={coral} />
      <path d="M10 48L9 26 21 33Q28 30 34 32L44 23 46 48Q46 62 28 62T10 48Z" fill={paper} />
      <path d="M16 44q4 5 8 0m8 0q4 5 8 0M26 49h4l-2 2Z" fill="none" />
      <path d="M15 50 5 48m11 5-9 2m32-5 11-3m-11 6 11 1" />
      <path d="M62 45Q65 57 43 57H29Q21 57 22 63Q23 68 34 68H53Q75 68 70 43" fill={peach} />
      <path d="M52 56l3 12M60 52l6 12" />
      <path d="M17 19h8l-8 8h8M31 8h10l-10 10h10" stroke="var(--accent-text)" strokeWidth="2.4" fill="none" />
    </g>
  ),
  moka: (
    <g transform="rotate(7 40 40)">
      <path d="M46 21H61Q75 21 66 44L60 42Q66 28 59 28H49Z" fill={peach} />
      <path d="M8 21H56L50 46H23Z" fill={mint} />
      <path d="M14 21L37 10 56 21Z" fill={paper} />
      <path d="M34 12 32 6H42L40 12Z" fill={ink} />
      <path d="M23 21 30 46H42L45 21Z" fill={paper} />
      <path d="M22 44H51V50H22Z" fill={ink} />
      <path d="M23 50H50L58 70H14Z" fill={lilac} />
      <path d="M30 50L27 70H47L42 50Z" fill={paper} />
      <circle cx="23" cy="59" r="2" fill={peach} />
    </g>
  ),
  cherries: (
    <g transform="rotate(-9 40 40)">
      <path d="M20 46Q41 38 45 12Q60 25 56 49" stroke="var(--text)" fill="none" strokeWidth="3" />
      <path d="M45 14Q40 0 11 14Q27 31 45 14Z" fill={mint} />
      <path d="M23 14H45" />
      <circle cx="23" cy="52" r="17" fill={coral} />
      <circle cx="55" cy="55" r="16" fill={coral} />
      <path d="M13 51q1-6 7-7m25 11q1-6 7-7" stroke={paper} strokeWidth="4" fill="none" />
    </g>
  ),
  cabin: (
    <g transform="rotate(-5 40 40)">
      <circle cx="58" cy="21" r="12" fill={peach} />
      <path d="M10 64L31 21H48L72 64Z" fill={lilac} />
      <path d="M7 65L31 21 57 65Z" fill={paper} />
      <path d="M21 65V48H36V65" fill={coral} />
      <circle cx="30" cy="38" r="3.5" fill={blue} />
      <path d="M4 65H75M55 65V51M68 65V55" strokeWidth="2" />
      <path d="M46 54L55 29 64 54ZM60 58L68 39 76 58Z" fill={mint} />
    </g>
  ),
  music: (
    <g transform="rotate(-9 40 40)">
      <rect x="9" y="16" width="64" height="53" rx="4" fill={lilac} />
      <rect x="5" y="11" width="64" height="53" rx="4" fill={mint} />
      <circle cx="31" cy="37" r="21" fill={ink} />
      <circle cx="31" cy="37" r="16" fill="none" stroke={paper} strokeWidth=".7" />
      <circle cx="31" cy="37" r="8" fill={coral} />
      <circle cx="31" cy="37" r="2" fill={paper} />
      <path d="M59 24V43L48 51" stroke={ink} strokeWidth="5" fill="none" />
      <path d="M59 24V43L48 51" stroke={paper} strokeWidth="2" fill="none" />
      <circle cx="59" cy="22" r="5" fill={peach} />
      <path d="M55 57H64" strokeWidth="3" />
    </g>
  ),
  peak: (
    <g>
      <circle cx="48" cy="28" r="17" fill={peach} />
      <path d="M5 63L27 17 57 63Z" fill={lilac} />
      <path d="M17 38L27 17 42 40 32 36 28 41 23 35Z" fill={paper} />
      <path d="M33 63L57 33 75 63Z" fill={mint} />
      <path d="M11 68H64M41 73H55" stroke="var(--text)" />
      <path d="M6 20q4 0 6 4q1-5 6-6M14 11q4 0 6 4q1-5 6-6" stroke="var(--text)" fill="none" />
    </g>
  ),
  mushroom: (
    <g transform="rotate(7 40 40)">
      <path d="M28 36Q26 53 21 60Q20 72 40 72T58 60Q50 48 51 36Z" fill={paper} />
      <path d="M7 38Q11 7 40 7T73 38Q72 45 40 45T7 38Z" fill={coral} />
      <ellipse cx="25" cy="24" rx="7" ry="6" fill={paper} />
      <circle cx="53" cy="21" r="6" fill={peach} />
      <circle cx="40" cy="35" r="4" fill={paper} />
      <path d="M34 52V58M45 52V58" strokeWidth="3" />
      <path d="M37 60q3 4 6 0" fill="none" />
      <path d="M23 68Q9 69 7 56Q18 56 23 68Q13 50 22 46Q30 54 23 68Z" fill={mint} />
    </g>
  ),
  air: (
    <g transform="rotate(9 40 40)">
      <path d="M29 47L34 64H46L51 47" stroke="var(--text)" fill="none" />
      <path d="M33 53C1 30 18 5 40 5S79 30 47 53Z" fill={lilac} />
      <path d="M35 53C18 25 29 5 40 5S62 25 45 53Z" fill={paper} />
      <path d="M39 53Q31 28 40 5Q49 28 41 53Z" fill={coral} />
      <path d="M30 62H50L47 73H33Z" fill={peach} />
      <path d="M31 66H49" />
      <path d="M4 47H21M58 54H74M9 52H17" stroke="var(--text)" />
    </g>
  ),
  fish: (
    <g transform="rotate(-12 40 40)">
      <path d="M58 40 73 25V57Z" fill={peach} />
      <path d="M24 29Q31 9 49 19L45 29M28 55Q43 71 52 53Z" fill={coral} />
      <path d="M6 41Q26 8 63 40Q30 75 6 41Z" fill={mint} />
      <path d="M26 26Q35 41 26 56M39 26Q51 41 39 56M50 31Q59 41 51 50" fill="none" strokeWidth="2" />
      <circle cx="17" cy="39" r="3" fill={ink} />
      <circle cx="12" cy="24" r="4" fill={paper} />
      <circle cx="21" cy="14" r="3" fill={lilac} />
    </g>
  ),
  nib: (
    <g transform="rotate(12 40 40)">
      <path d="M5 30Q35 -1 74 30" fill="none" />
      <path d="M9 15H70" stroke={blue} />
      <circle cx="9" cy="15" r="3" fill={mint} />
      <circle cx="70" cy="15" r="3" fill={mint} />
      <path d="M40 15 62 43 51 62H29L18 43Z" fill={lilac} />
      <path d="M40 15 51 43 45 62H29L18 43Z" fill={paper} />
      <path d="M40 16V40" />
      <circle cx="40" cy="42" r="5" fill={peach} />
      <path d="M25 57H54L58 61V72H29L25 68Z" fill={coral} />
      <path d="M25 57H54V68H25Z" fill={mint} />
      <path d="M36 11H44V19H36Z" fill={blue} />
    </g>
  ),
  type: (
    <g transform="rotate(-8 40 40)">
      <path d="M8 13H61L67 19V69H14L8 63Z" fill={coral} />
      <path d="M8 13H61V63H8Z" fill={lilac} />
      <path d="M15 54 28 22H39L52 54H42L40 48H27L25 54ZM30 41H37L33 30Z" fillRule="evenodd" fill={paper} />
      <circle cx="61" cy="52" r="13" fill={mint} />
      <path d="M55 54Q55 49 63 50Q62 45 56 48M64 46V58M64 51Q52 51 57 57Q60 59 64 55" fill="none" strokeWidth="2" />
    </g>
  ),
  bloom: (
    <g transform="rotate(10 40 40)">
      {[mint, lilac, peach, paper, mint, lilac, peach, paper].map((color, i) => (
        <path key={i} d="M40 41C5 3 57 -6 40 41Z" transform={`rotate(${i * 45} 40 40)`} fill={color} />
      ))}
      <circle cx="40" cy="40" r="12" fill={coral} />
      <path d="M35 41q5 8 10 0" fill="none" />
      <path d="M37 35V39M43 35V39" strokeWidth="2.5" />
    </g>
  ),
  orbit: (
    <g transform="rotate(-25 40 40)">
      <circle cx="40" cy="40" r="26" fill={lilac} />
      <path d="M18 27Q39 38 63 28M14 38Q40 51 66 38M17 52Q40 61 63 52" fill="none" stroke={paper} strokeWidth="3" />
      <path d="M16 31C-31 50 112 51 64 31L62 27C134 56 -48 56 18 27Z" fill={peach} />
      <circle cx="59" cy="47" r="6" fill={mint} />
    </g>
  ),
  pencil: (
    <g transform="rotate(33 40 40)">
      <path d="M39 73Q69 62 60 46T73 18" fill="none" stroke={blue} strokeWidth="3" />
      <path d="M27 14H51V54L39 73 27 54Z" fill={paper} />
      <path d="M27 16H51V54H27Z" fill={peach} />
      <path d="M41 17H51V54H41Z" fill={coral} />
      <path d="M33 24V49M35 66H43L39 73Z" fill={ink} />
      <rect x="27" y="6" width="24" height="13" rx="4" fill={lilac} />
      <path d="M26 14H52V21H26Z" fill={mint} />
    </g>
  ),
  window: (
    <g transform="rotate(-8 40 40)">
      <path d="M7 12H67L73 18V65H13L7 59Z" fill={blue} />
      <path d="M7 12H67V59H7Z" fill={paper} />
      <path d="M7 12H67V24H7Z" fill={mint} />
      <path d="M12 18H16M20 18H24M28 18H32" strokeWidth="3" />
      <path d="M14 30H35V52H14Z" fill={peach} />
      <path d="M41 32H60M41 39H57M41 46H50" strokeWidth="3" />
      <path d="M44 44 72 54 61 57 66 69 59 72 54 60 47 67Z" fill={lilac} />
    </g>
  ),
  logo: (
    <g transform="rotate(-10 40 40)">
      <path d="M12 12H68V68H12Z" strokeDasharray="3 2" fill={paper} />
      <circle cx="33" cy="35" r="18" fill={mint} />
      <path d="M47 19 65 56H26Z" fill={lilac} />
      <path d="M41 32 49 41 40 50 31 41Z" fill={peach} />
      {[8, 64].map((x) => [8, 64].map((y) => <rect key={x + '-' + y} x={x} y={y} width="8" height="8" fill={blue} />))}
    </g>
  ),
  parcel: (
    <g transform="rotate(-7 40 40)">
      <path d="M9 23 41 9 71 22V56L40 72 9 56Z" fill={peach} />
      <path d="M40 37 71 22V56L40 72Z" fill={coral} />
      <path d="M9 23 41 9 71 22 40 37Z" fill={paper} />
      <path d="M22 17 53 31V45L63 40V26L32 13Z" fill={lilac} />
      <path d="M15 37 32 45V57L15 49Z" fill={mint} />
      <path d="M19 43 27 47" strokeWidth="2" />
    </g>
  ),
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
