// Travel, nature, and play illustrations exclusive to the Projects route.
import type { ReactNode } from 'react'

import { studioInk } from '@/components/ui/studio-art.tsx'

import type { ProjectMotif } from './project-motifs.ts'

const { paper, ink, peach, lilac, mint, coral } = studioInk

export const extraProjectIllustrations = {
  rocket: (
    <g transform="rotate(29 40 40)">
      <path d="M29 39Q14 44 16 64L32 55H48L64 64Q66 44 51 39Z" fill={coral} />
      <path d="M28 56Q18 24 40 4Q62 24 52 56Z" fill={paper} />
      <path d="M29 20Q32 12 40 4Q48 12 51 20Z" fill={lilac} />
      <circle cx="40" cy="34" r="8" fill={mint} />
      <path d="M32 58H48L45 69 40 76 35 69Z" fill={peach} />
      <rect x="27" y="53" width="26" height="5" rx="2" fill={ink} />
    </g>
  ),
  lighthouse: (
    <g transform="rotate(-5 40 40)">
      <path d="M3 70Q12 57 27 58H49Q71 57 76 70Z" fill={mint} />
      <path d="M31 27H49L56 65H24Z" fill={paper} />
      <path d="M29 38L50 31 52 42 27 50Z" fill={coral} />
      <path d="M35 65V54H44V65Z" fill={ink} />
      <rect x="30" y="14" width="20" height="13" rx="1" fill={peach} />
      <path d="M25 14L40 4 55 14Z" fill={coral} />
      <rect x="24" y="25" width="32" height="4" rx="1" fill={ink} />
      <path d="M24 17L8 12M24 20L6 23M56 17L72 12M56 20L74 23" stroke="var(--text)" />
    </g>
  ),
  van: (
    <g transform="rotate(-5 40 40)">
      <path d="M6 59V25Q6 17 16 17H52Q60 17 65 31L73 42V59Z" fill={mint} />
      <rect x="11" y="23" width="17" height="16" rx="2" fill={paper} />
      <rect x="32" y="23" width="15" height="16" rx="2" fill={paper} />
      <path d="M51 23H60L69 39H51Z" fill={paper} />
      <path d="M6 45H73V52H6Z" fill={peach} />
      <circle cx="21" cy="60" r="9" fill={ink} />
      <circle cx="21" cy="60" r="4" fill={paper} />
      <circle cx="58" cy="60" r="9" fill={ink} />
      <circle cx="58" cy="60" r="4" fill={paper} />
      <rect x="14" y="9" width="35" height="8" rx="4" fill={coral} />
    </g>
  ),
  tent: (
    <g transform="rotate(2 40 40)">
      <path d="M6 64L32 19H48L75 64Z" fill={lilac} />
      <path d="M5 64L32 19 59 64Z" fill={peach} />
      <path d="M18 64L32 32 46 64Z" fill={ink} />
      <path d="M32 32L38 64H46Z" fill={mint} />
      <path d="M26 9L33 20 39 9M6 64H75" stroke="var(--text)" />
      <path d="M61 9Q56 21 70 24Q57 32 52 21Q48 13 61 9Z" fill={paper} />
    </g>
  ),
  suitcase: (
    <g transform="rotate(-10 40 40)">
      <rect x="27" y="9" width="26" height="17" rx="4" fill={ink} />
      <rect x="32" y="13" width="16" height="10" rx="2" fill={paper} />
      <rect x="7" y="21" width="66" height="44" rx="7" fill={peach} />
      <rect x="17" y="21" width="6" height="44" rx="1" fill={coral} />
      <rect x="57" y="21" width="6" height="44" rx="1" fill={coral} />
      <path d="M29 36L47 29 51 41 33 48Z" fill={mint} />
      <circle cx="44" cy="51" r="7" fill={lilac} />
      <path d="M14 65H23V69H14ZM57 65H66V69H57Z" fill={ink} />
    </g>
  ),
  scooter: (
    <g transform="rotate(-5 40 40)">
      <circle cx="17" cy="58" r="11" fill={ink} />
      <circle cx="17" cy="58" r="5" fill={paper} />
      <circle cx="63" cy="58" r="11" fill={ink} />
      <circle cx="63" cy="58" r="5" fill={paper} />
      <path d="M4 51Q10 38 23 37H32L36 52H47L52 26H58L66 48Q52 48 51 59H31Q27 48 4 51Z" fill={mint} />
      <rect x="9" y="31" width="25" height="7" rx="3" fill={peach} />
      <path d="M48 15H61V27H48Z" fill={coral} />
      <ellipse cx="61" cy="21" rx="4" ry="6" fill={paper} />
      <path d="M48 21H40M51 14L45 7" strokeWidth="2.4" />
    </g>
  ),
  train: (
    <g transform="rotate(0 40 40)">
      <path d="M28 55L15 74M52 55L65 74M22 65H58M18 70H62" stroke="var(--text)" />
      <rect x="16" y="10" width="48" height="50" rx="9" fill={lilac} />
      <rect x="30" y="5" width="20" height="9" rx="2" fill={peach} />
      <rect x="21" y="19" width="38" height="21" rx="3" fill={paper} />
      <path d="M40 19V40" />
      <path d="M16 41H64V47H16Z" fill={coral} />
      <circle cx="26" cy="52" r="4" fill={paper} />
      <circle cx="54" cy="52" r="4" fill={paper} />
    </g>
  ),
  parasol: (
    <g transform="rotate(9 40 40)">
      <path d="M40 12V72M31 72H49" stroke="var(--text)" />
      <path d="M5 40Q9 11 40 11T75 40Q66 49 58 40Q40 49 22 40Q14 49 5 40Z" fill={peach} />
      <path d="M22 40Q23 15 40 11Q57 15 58 40Q40 49 22 40Z" fill={paper} />
      <circle cx="40" cy="10" r="4" fill={coral} />
      <path d="M5 65Q11 58 17 65T29 65V72H5Z" fill={mint} />
      <path d="M51 65Q57 58 63 65T75 65V72H51Z" fill={mint} />
    </g>
  ),
  airplane: (
    <g transform="rotate(-23 40 40)">
      <path d="M28 35L17 9H29L53 34 49 46 27 71H16L28 45Z" fill={lilac} />
      <path d="M7 20H15L27 33H60Q76 33 76 41Q72 47 58 47H10Z" fill={paper} />
      <path d="M8 34L7 20H15L27 33Z" fill={coral} />
      <circle cx="37" cy="40" r="2" fill={ink} />
      <circle cx="46" cy="40" r="2" fill={ink} />
      <circle cx="55" cy="40" r="2" fill={ink} />
      <path d="M61 34H68L73 39H63Z" fill={mint} />
    </g>
  ),
  ferris: (
    <g transform="rotate(0 40 40)">
      <path d="M40 36L20 72H60ZM13 36H67M40 9V63M20 16L60 56M20 56L60 16" stroke="var(--text)" />
      <circle cx="40" cy="36" r="27" />
      <circle cx="40" cy="36" r="7" fill={peach} />
      <rect x="32" y="5" width="16" height="12" rx="4" fill={coral} />
      <rect x="6" y="24" width="15" height="12" rx="4" fill={mint} />
      <rect x="59" y="24" width="15" height="12" rx="4" fill={lilac} />
      <rect x="12" y="49" width="15" height="12" rx="4" fill={peach} />
      <rect x="53" y="49" width="15" height="12" rx="4" fill={coral} />
    </g>
  ),
  cactus: (
    <g transform="rotate(-6 40 40)">
      <path
        d="M32 54V42Q10 42 10 26V21Q15 12 21 21V28Q21 33 32 32V15Q40 4 48 15V36Q60 38 60 29V24Q65 16 70 24V32Q70 47 48 47V54Z"
        fill={mint}
      />
      <path d="M22 54H58L54 72H26Z" fill={peach} />
      <rect x="19" y="50" width="42" height="8" rx="2" fill={lilac} />
      <path d="M39 20V26M42 34V41M16 23V27" />
      <path d="M36 13L30 7 38 8 41 2 44 9 51 7 45 15Z" fill={coral} />
    </g>
  ),
  rainbow: (
    <g transform="rotate(0 40 40)">
      <path d="M6 54A34 34 0 0 1 74 54H65A25 25 0 0 0 15 54Z" fill={coral} />
      <path d="M15 54A25 25 0 0 1 65 54H56A16 16 0 0 0 24 54Z" fill={peach} />
      <path d="M24 54A16 16 0 0 1 56 54H47A7 7 0 0 0 33 54Z" fill={mint} />
      <path d="M10 65Q-2 59 8 52Q13 41 22 51Q32 48 32 60Q32 65 25 65Z" fill={paper} />
      <path d="M55 65Q42 60 53 52Q60 39 68 52Q80 52 74 65Z" fill={paper} />
    </g>
  ),
  tulips: (
    <g transform="rotate(4 40 40)">
      <path d="M40 68V22M40 69L15 32M40 69L65 32" stroke="var(--text)" />
      <path d="M27 9L35 16 40 6 45 16 53 9Q53 32 40 32T27 9Z" fill={coral} />
      <path d="M5 21L14 25 17 17 21 25 27 21Q26 39 16 39T5 21Z" fill={lilac} />
      <path d="M53 21L60 25 65 17 69 25 75 21Q74 39 64 39T53 21Z" fill={peach} />
      <path d="M40 69Q13 70 10 48Q33 48 40 69Q42 48 70 48Q63 71 40 69Z" fill={mint} />
    </g>
  ),
  sun: (
    <g transform="rotate(-7 40 40)">
      <path
        d="M40 3L48 17 62 10 62 26 76 29 66 41 76 53 61 56 61 71 47 65 40 77 32 64 18 70 18 55 4 52 14 40 4 28 18 25 18 10 33 17Z"
        fill={peach}
      />
      <circle cx="40" cy="40" r="25" fill={peach} />
      <path d="M18 32H38V39Q28 52 18 39ZM42 32H62V39Q52 52 42 39Z" fill={ink} />
      <path d="M38 34H42M34 51Q40 56 46 51" />
      <path d="M22 35H27L23 39Z" fill={paper} />
    </g>
  ),
  acorn: (
    <g transform="rotate(18 40 40)">
      <path d="M17 28H63Q65 57 40 71Q16 57 17 28Z" fill={peach} />
      <rect x="12" y="19" width="56" height="19" rx="9" fill={coral} />
      <path d="M23 24L32 33M36 24L45 33M50 24L59 33M40 19V7" />
      <path d="M40 16Q47 0 66 8Q57 22 40 16Z" fill={mint} />
      <circle cx="30" cy="47" r="2" fill={ink} />
      <circle cx="50" cy="47" r="2" fill={ink} />
      <path d="M36 52q4 4 8 0" />
    </g>
  ),
  storm: (
    <g transform="rotate(-4 40 40)">
      <path d="M15 50Q1 46 7 33Q9 26 19 26Q23 7 41 9Q57 10 60 24Q76 23 75 40Q73 50 63 50Z" fill={lilac} />
      <path d="M36 35H53L43 50H55L30 75 36 57H23Z" fill={peach} />
      <path d="M15 54Q4 68 15 68T15 54Z" fill={mint} />
      <path d="M66 54Q55 68 66 68T66 54Z" fill={mint} />
    </g>
  ),
  bonsai: (
    <g transform="rotate(-5 40 40)">
      <path d="M23 59Q49 44 28 30L36 26 46 35 59 20 62 25Q45 44 42 59Z" fill={peach} />
      <ellipse cx="30" cy="22" rx="22" ry="14" fill={mint} />
      <ellipse cx="57" cy="26" rx="17" ry="11" fill={mint} />
      <ellipse cx="20" cy="40" rx="16" ry="9" fill={mint} />
      <path d="M13 57H67L60 70H20Z" fill={lilac} />
      <path d="M17 63H63M18 20Q29 13 38 19M52 26L59 23" />
    </g>
  ),
  shell: (
    <g transform="rotate(10 40 40)">
      <path d="M30 68Q-6 41 11 30Q9 16 23 17Q29 4 40 13Q52 4 58 18Q72 15 70 31Q85 43 50 68Z" fill={lilac} />
      <path d="M11 30L33 62M23 17L36 62M40 13V61M58 18L44 62M70 31L47 62" />
      <rect x="27" y="61" width="26" height="9" rx="4" fill={peach} />
      <circle cx="40" cy="51" r="9" fill={paper} />
    </g>
  ),
  volcano: (
    <g transform="rotate(0 40 40)">
      <path d="M4 68L27 30H53L76 68Z" fill={lilac} />
      <path d="M20 42L27 30H53L62 46Q58 51 52 44L47 39V54Q43 62 39 54L36 41 30 47Q23 52 20 42Z" fill={coral} />
      <path d="M31 24L16 15 22 10 33 18 34 4H44L45 18 58 9 63 17 48 25Z" fill={peach} />
      <path d="M15 63L24 55M61 61L57 56" />
      <circle cx="68" cy="26" r="3" fill={coral} />
      <circle cx="12" cy="30" r="4" fill={peach} />
    </g>
  ),
  pear: (
    <g transform="rotate(-8 40 40)">
      <path d="M26 24Q29 13 40 13Q51 13 54 27Q56 35 64 42Q77 73 40 70Q2 73 16 42Q25 33 26 24Z" fill={mint} />
      <path d="M40 16L34 3" />
      <path d="M40 14Q51 0 67 8Q56 21 40 14Z" fill={peach} />
      <circle cx="30" cy="47" r="2" fill={ink} />
      <circle cx="50" cy="47" r="2" fill={ink} />
      <path d="M35 51q5 7 10 0" strokeWidth="2.4" />
      <ellipse cx="23" cy="52" rx="4" ry="2" fill={peach} />
      <ellipse cx="57" cy="52" rx="4" ry="2" fill={peach} />
    </g>
  ),
  skate: (
    <g transform="rotate(-14 40 40)">
      <circle cx="23" cy="63" r="7" fill={ink} />
      <circle cx="40" cy="63" r="7" fill={ink} />
      <circle cx="58" cy="63" r="7" fill={ink} />
      <path d="M10 13H39L42 33 64 40Q74 42 71 54H12Z" fill={lilac} />
      <path d="M10 13H39V21H10ZM12 51H71V58H12Z" fill={paper} />
      <path d="M24 27L27 33 34 34 29 39 30 46 24 42 18 46 19 39 14 34 21 33Z" fill={peach} />
      <path d="M35 27H42M37 33H45M39 39H48" strokeWidth="2.4" />
    </g>
  ),
  kite: (
    <g transform="rotate(9 40 40)">
      <path d="M42 54Q27 76 55 68Q72 61 72 75" stroke="var(--text)" />
      <path d="M15 26L40 5 65 26 40 58Z" fill={mint} />
      <path d="M40 5L65 26H40ZM15 26H40V58Z" fill={peach} />
      <path d="M40 5V58M15 26H65" />
      <path d="M32 54L49 63V53L32 63Z" fill={coral} />
      <path d="M49 64L62 73V62L49 74Z" fill={lilac} />
    </g>
  ),
  guitar: (
    <g transform="rotate(32 40 40)">
      <path d="M31 35Q15 32 22 47Q9 54 18 66Q24 75 40 74Q66 74 66 59Q66 49 54 47Q64 31 47 35Z" fill={peach} />
      <circle cx="39" cy="49" r="10" fill={coral} />
      <circle cx="39" cy="49" r="6" fill={ink} />
      <rect x="34" y="12" width="10" height="30" rx="1" fill={lilac} />
      <rect x="31" y="3" width="16" height="15" rx="3" fill={mint} />
      <path d="M37 18V62M41 18V62M28 62H51M27 8H51M27 13H51" />
    </g>
  ),
  headphones: (
    <g transform="rotate(7 40 40)">
      <path d="M9 45V35Q10 7 40 7Q70 7 71 35V45H63V35Q62 15 40 15Q18 15 17 35V45Z" fill={lilac} />
      <rect x="6" y="35" width="19" height="29" rx="8" fill={mint} />
      <rect x="55" y="35" width="19" height="29" rx="8" fill={mint} />
      <rect x="20" y="32" width="9" height="35" rx="4" fill={ink} />
      <rect x="51" y="32" width="9" height="35" rx="4" fill={ink} />
      <path d="M38 49V30L46 27" stroke="var(--text)" />
      <ellipse cx="34" cy="50" rx="6" ry="4" fill={coral} />
    </g>
  ),
  yoyo: (
    <g transform="rotate(-7 40 40)">
      <path d="M55 33Q82 2 57 7Q45 10 66 20L35 49" stroke="var(--text)" />
      <circle cx="43" cy="44" r="27" fill={coral} />
      <circle cx="35" cy="45" r="26" fill={lilac} />
      <circle cx="35" cy="45" r="18" fill={peach} />
      <path d="M35 30L39 40 50 41 42 48 44 59 35 53 26 59 28 48 20 41 31 40Z" fill={paper} />
    </g>
  ),
  books: (
    <g transform="rotate(6 40 40)">
      <rect x="8" y="49" width="63" height="19" rx="4" fill={mint} />
      <path d="M68 53H18Q12 58 18 64H68Z" fill={paper} />
      <rect x="14" y="30" width="60" height="19" rx="4" fill={lilac} />
      <path d="M17 34H63Q68 39 63 45H17Z" fill={paper} />
      <rect x="6" y="11" width="59" height="19" rx="4" fill={peach} />
      <path d="M62 15H16Q10 20 16 26H62Z" fill={paper} />
      <path d="M41 19H52V39L46 34 41 39Z" fill={coral} />
    </g>
  ),
  gamepad: (
    <g transform="rotate(-7 40 40)">
      <path d="M16 19Q23 12 32 21H48Q59 12 65 21Q74 32 75 53Q74 72 61 62L49 50H31L18 63Q0 72 6 43Z" fill={lilac} />
      <path d="M15 30H21V24H29V30H35V38H29V44H21V38H15Z" fill={paper} />
      <circle cx="57" cy="29" r="5" fill={coral} />
      <circle cx="64" cy="39" r="5" fill={mint} />
      <circle cx="41" cy="43" r="2" fill={ink} />
    </g>
  ),
  lantern: (
    <g transform="rotate(4 40 40)">
      <path d="M23 22Q23 2 40 2T57 22" />
      <rect x="19" y="19" width="42" height="10" rx="4" fill={coral} />
      <rect x="21" y="28" width="38" height="33" rx="8" fill={peach} />
      <path d="M40 33Q35 44 31 47Q26 57 40 58Q56 57 49 45L44 49Z" fill={paper} />
      <rect x="15" y="60" width="50" height="11" rx="3" fill={mint} />
      <path d="M25 28V60M55 28V60" />
      <circle cx="40" cy="65" r="2" fill={ink} />
    </g>
  ),
  dice: (
    <g transform="rotate(-11 40 40)">
      <path d="M10 20L42 8 70 22 68 60 37 73 10 59Z" fill={lilac} />
      <path d="M10 20L42 8 70 22 38 34Z" fill={paper} />
      <path d="M10 20L38 34 37 73 10 59Z" fill={mint} />
      <ellipse cx="40" cy="20" rx="5" ry="3" fill={ink} />
      <circle cx="18" cy="35" r="3" fill={ink} />
      <circle cx="30" cy="59" r="3" fill={ink} />
      <circle cx="47" cy="40" r="3" fill={ink} />
      <circle cx="60" cy="34" r="3" fill={ink} />
      <circle cx="53" cy="49" r="3" fill={ink} />
      <circle cx="46" cy="61" r="3" fill={ink} />
      <circle cx="60" cy="56" r="3" fill={ink} />
    </g>
  ),
  trophy: (
    <g transform="rotate(-7 40 40)">
      <path d="M23 18H6Q7 43 31 43H49Q73 42 74 18H57L54 24H67Q66 35 54 36H26Q14 34 13 24H25Z" fill={peach} />
      <path d="M18 10H62Q62 45 45 49V59H35V49Q18 45 18 10Z" fill={peach} />
      <path d="M40 17L44 25 53 26 46 33 48 41 40 36 32 41 34 32 27 26 36 25Z" fill={paper} />
      <rect x="21" y="58" width="38" height="13" rx="3" fill={lilac} />
      <rect x="29" y="61" width="22" height="7" rx="1" fill={paper} />
    </g>
  ),
} satisfies Partial<Record<ProjectMotif, ReactNode>>
