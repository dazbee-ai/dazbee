// Screen-print palette and decorative motif stamps shared by StudioArt and project covers.
import type { ReactNode } from 'react'

const paper = '#fffef7'
const ink = '#121115'
const peach = '#ffbc78'
const lilac = '#b596ff'
const mint = '#61ecab'
const coral = '#ff673d'
const blue = '#3355ff'

export const studioInk = { paper, ink, peach, lilac, mint, coral, blue } as const

export const motifStamps = {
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
} satisfies Record<string, ReactNode>
