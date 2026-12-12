import { studioInk } from '@/components/ui/studio-art.tsx'
import type { ProjectMotif } from './project-motifs.ts'
import type { ReactNode } from 'react'

const { paper, ink, peach, lilac, mint, coral } = studioInk

// Keep the larger set exclusive to the Projects route.
export const projectIllustrations = {
  bee: (
    <g transform="rotate(-12 40 40)">
      <ellipse cx="30" cy="24" rx="12" ry="17" fill={paper} />
      <ellipse cx="50" cy="24" rx="12" ry="16" fill={lilac} />
      <path d="M66 39L76 47 66 51Z" fill={ink} />
      <ellipse cx="39" cy="46" rx="31" ry="21" fill={peach} />
      <path d="M41 25Q31 46 41 67L48 66Q39 45 48 26Z" fill={ink} />
      <path d="M55 28Q49 45 55 64L61 60Q55 45 61 31Z" fill={ink} />
      <circle cx="17" cy="43" r="1.6" fill={ink} />
      <circle cx="30" cy="43" r="1.6" fill={ink} />
      <path d="M19 50Q24 56 28 50" strokeWidth="2.4" />
      <ellipse cx="14" cy="48" rx="3" ry="2" fill={coral} />
    </g>
  ),
  frog: (
    <g transform="rotate(5 40 40)">
      <ellipse cx="40" cy="47" rx="33" ry="23" fill={mint} />
      <circle cx="21" cy="28" r="14" fill={mint} />
      <circle cx="59" cy="28" r="14" fill={mint} />
      <circle cx="21" cy="28" r="9" fill={paper} />
      <circle cx="59" cy="28" r="9" fill={paper} />
      <circle cx="23" cy="29" r="4" fill={ink} />
      <circle cx="57" cy="29" r="4" fill={ink} />
      <ellipse cx="17" cy="46" rx="5" ry="3" fill={peach} />
      <ellipse cx="63" cy="46" rx="5" ry="3" fill={peach} />
      <path d="M27 47Q40 59 53 47" strokeWidth="2.4" />
      <circle cx="36" cy="39" r="1" fill={ink} />
      <circle cx="44" cy="39" r="1" fill={ink} />
    </g>
  ),
  whale: (
    <g transform="rotate(-8 40 40)">
      <path d="M6 48Q8 22 32 27Q50 29 57 46Q63 41 60 30L73 23Q78 39 65 50Q58 73 29 68Q8 67 6 48Z" fill={lilac} />
      <path d="M6 49Q20 67 55 57Q44 72 23 67Q6 63 6 49Z" fill={paper} />
      <circle cx="21" cy="43" r="2" fill={ink} />
      <ellipse cx="24" cy="49" rx="5" ry="2" fill={peach} />
      <path d="M34 46Q34 61 47 54Z" fill={lilac} />
      <path d="M29 24Q12 13 19 10Q25 7 29 24ZM33 24Q33 4 43 10Q48 14 33 24Z" fill={mint} />
    </g>
  ),
  snail: (
    <g transform="rotate(0 40 40)">
      <path d="M4 62Q19 51 46 51Q54 51 56 36H70Q73 62 59 67H12Z" fill={mint} />
      <path d="M57 38L51 22M67 37L72 17" stroke="var(--text)" />
      <circle cx="51" cy="22" r="5" fill={paper} />
      <circle cx="72" cy="17" r="5" fill={paper} />
      <circle cx="52" cy="22" r="1" fill={ink} />
      <circle cx="73" cy="17" r="1" fill={ink} />
      <ellipse cx="63" cy="38" rx="11" ry="9" fill={mint} />
      <path d="M61 39Q65 44 69 39" strokeWidth="2.4" />
      <circle cx="30" cy="35" r="23" fill={coral} />
      <circle cx="30" cy="35" r="19" fill={peach} />
      <path d="M44 37C45 16 13 19 19 39C22 51 39 47 37 35Q34 26 28 34" strokeWidth="2.4" />
    </g>
  ),
  rabbit: (
    <g transform="rotate(-7 40 40)">
      <ellipse cx="26" cy="26" rx="10" ry="23" fill={paper} />
      <ellipse cx="53" cy="26" rx="10" ry="23" fill={paper} />
      <ellipse cx="26" cy="25" rx="4" ry="15" fill={peach} />
      <ellipse cx="53" cy="25" rx="4" ry="15" fill={peach} />
      <ellipse cx="40" cy="51" rx="29" ry="22" fill={paper} />
      <circle cx="29" cy="48" r="2" fill={ink} />
      <circle cx="51" cy="48" r="2" fill={ink} />
      <path d="M36 53H44L40 57Z" fill={coral} />
      <path d="M32 57Q36 63 40 57Q44 63 48 57" strokeWidth="2.4" />
      <ellipse cx="21" cy="55" rx="4" ry="2" fill={lilac} />
      <ellipse cx="59" cy="55" rx="4" ry="2" fill={lilac} />
    </g>
  ),
  owl: (
    <g transform="rotate(6 40 40)">
      <path d="M14 9L29 19H51L66 9V46Q66 68 40 68T14 46Z" fill={lilac} />
      <path d="M25 65V73M53 65V73" fill={peach} />
      <circle cx="28" cy="33" r="14" fill={paper} />
      <circle cx="52" cy="33" r="14" fill={paper} />
      <circle cx="30" cy="34" r="6" fill={ink} />
      <circle cx="50" cy="34" r="6" fill={ink} />
      <circle cx="32" cy="32" r="2" fill={paper} />
      <circle cx="52" cy="32" r="2" fill={paper} />
      <path d="M34 42H46L40 50Z" fill={coral} />
      <path d="M25 51l4 4 4-4m13 0 4 4 4-4m-18 6 4 4 4-4" />
    </g>
  ),
  penguin: (
    <g transform="rotate(-8 40 40)">
      <path d="M17 37Q12 8 40 8T63 37Q80 56 67 59L60 56Q56 69 40 69T20 56L9 61Q3 53 17 37Z" fill={ink} />
      <path d="M21 33Q21 14 40 26Q59 14 59 33V50Q59 66 40 66T21 50Z" fill={paper} />
      <circle cx="30" cy="32" r="2" fill={ink} />
      <circle cx="50" cy="32" r="2" fill={ink} />
      <path d="M34 36L40 33 46 36 40 40Z" fill={peach} />
      <ellipse cx="26" cy="68" rx="10" ry="4" fill={peach} />
      <ellipse cx="54" cy="68" rx="10" ry="4" fill={peach} />
      <rect x="14" y="42" width="51" height="8" rx="3" fill={coral} />
      <path d="M48 50H57L61 63H51Z" fill={coral} />
    </g>
  ),
  butterfly: (
    <g transform="rotate(9 40 40)">
      <path d="M40 37C-2 -23 -5 51 25 43C-3 68 31 81 40 51Z" fill={mint} />
      <path d="M40 37C82 -23 85 51 55 43C83 68 49 81 40 51Z" fill={lilac} />
      <circle cx="20" cy="27" r="6" fill={peach} />
      <circle cx="60" cy="27" r="6" fill={peach} />
      <circle cx="25" cy="55" r="4" fill={paper} />
      <circle cx="55" cy="55" r="4" fill={paper} />
      <path d="M40 37Q40 17 31 13M40 37Q40 17 49 13" stroke="var(--text)" />
      <ellipse cx="40" cy="44" rx="4" ry="16" fill={ink} />
    </g>
  ),
  fox: (
    <g transform="rotate(-6 40 40)">
      <path d="M9 10L31 23H49L71 10 65 47 40 71 15 47Z" fill={coral} />
      <path d="M15 19L26 25 17 32ZM65 19L54 25 63 32Z" fill={ink} />
      <path d="M15 43Q34 43 40 58Q46 43 65 43L65 49 40 71 15 49Z" fill={paper} />
      <path d="M22 38q4-5 8 0m20 0q4-5 8 0" strokeWidth="2.4" />
      <path d="M34 58H46L40 65Z" fill={ink} />
    </g>
  ),
  turtle: (
    <g transform="rotate(4 40 40)">
      <ellipse cx="22" cy="59" rx="7" ry="11" fill={mint} />
      <ellipse cx="48" cy="59" rx="7" ry="11" fill={mint} />
      <path d="M40 54L56 33Q76 21 76 41Q75 52 60 49L53 59Z" fill={mint} />
      <circle cx="68" cy="37" r="2" fill={ink} />
      <path d="M68 44Q71 46 75 43" />
      <path d="M6 51Q8 16 31 16Q56 16 59 51Z" fill={lilac} />
      <path d="M18 30L31 22 44 30 40 44H23Z" fill={mint} />
      <path d="M18 30H12M44 30H52M23 44L17 52M40 44L47 52" />
      <rect x="4" y="49" width="57" height="8" rx="4" fill={peach} />
    </g>
  ),
  gelato: (
    <g transform="rotate(9 40 40)">
      <path d="M20 33H60L40 75Z" fill={peach} />
      <path d="M26 44l18 18M34 41l16 15M52 43L36 62M42 42L31 56" />
      <path d="M16 35Q16 9 40 9T64 35Q70 46 56 44Q50 44 51 51Q45 61 41 48V42H18Q8 41 16 35Z" fill={lilac} />
      <path d="M19 22Q24 7 40 9Q58 9 62 26L52 22Q48 33 37 22Q31 29 19 22Z" fill={paper} />
      <circle cx="40" cy="9" r="6" fill={coral} />
    </g>
  ),
  toast: (
    <g transform="rotate(-9 40 40)">
      <path d="M15 36Q-2 18 20 12Q45 3 65 17Q77 26 67 38V66Q66 72 57 72H21L15 66Z" fill={peach} />
      <path d="M15 36Q0 21 20 14Q34 8 57 14Q74 21 61 36V66H15Z" fill={paper} />
      <path d="M24 32L42 25 53 40 34 48Z" fill={peach} />
      <circle cx="27" cy="53" r="1.5" fill={ink} />
      <circle cx="49" cy="53" r="1.5" fill={ink} />
      <path d="M34 55q4 5 8 0" strokeWidth="2.4" />
    </g>
  ),
  ramen: (
    <g transform="rotate(4 40 40)">
      <path d="M9 38Q10 66 40 69Q70 66 71 38Z" fill={peach} />
      <ellipse cx="40" cy="38" rx="31" ry="10" fill={paper} />
      <path d="M10 43Q40 54 70 43L67 51Q40 61 13 51Z" fill={lilac} />
      <path d="M22 38V21Q22 16 26 16H38Q42 16 42 21V41" fill={peach} />
      <path d="M27 18V40M32 18V43M37 18V38" />
      <circle cx="53" cy="36" r="9" fill={paper} />
      <circle cx="53" cy="36" r="5" fill={peach} />
      <path d="M15 16L68 6M15 19H68" strokeWidth="2.4" />
      <circle cx="40" cy="60" r="4" fill={coral} />
    </g>
  ),
  strawberry: (
    <g transform="rotate(-11 40 40)">
      <path d="M12 34Q11 14 40 19Q69 14 68 34Q65 55 43 71Q40 74 37 71Q15 55 12 34Z" fill={coral} />
      <path d="M40 18Q47 7 62 10L51 20 63 29 46 27 39 37 33 26 15 29 27 20 18 9Q34 10 40 18Z" fill={mint} />
      <path d="M22 34v4m8-4v4m19-4v4m9-4v4M29 46v4m11-6v4m11-2v4M39 56v4" strokeWidth="2.4" />
    </g>
  ),
  pretzel: (
    <g transform="rotate(8 40 40)" strokeLinecap="round">
      {[ink, peach].map((color, i) => (
        <path
          key={color}
          d="M20 56C44 49 38 16 56 16C79 16 74 64 40 64S1 16 24 16C42 16 36 49 60 56"
          fill="none"
          stroke={color}
          strokeWidth={i ? 10 : 13}
        />
      ))}
      <path d="M35 25Q39 42 51 50" stroke={ink} strokeWidth="13" />
      <path d="M34 23Q39 42 52 51" stroke={peach} strokeWidth="10" />
      <path d="M15 29l3 1m4-14 1 2m32-2 2 2m7 16 3 1m-28 1 2 2m-3 25 3 1" stroke={paper} strokeWidth="3" />
    </g>
  ),
  watermelon: (
    <g transform="rotate(-12 40 40)">
      <path d="M5 29Q8 68 40 68Q72 68 75 29Z" fill={mint} />
      <path d="M10 29Q13 62 40 62Q67 62 70 29Z" fill={paper} />
      <path d="M14 29Q20 56 40 56Q60 56 66 29Z" fill={coral} />
      <path d="M24 35l2 5m10-5v5m10-5v5m10-5-2 5m-15 5v4" strokeWidth="2.4" />
      <path d="M22 12L28 21M40 8V19M57 13L52 21" stroke="var(--text)" />
    </g>
  ),
  soda: (
    <g transform="rotate(7 40 40)">
      <path d="M17 24H63L57 71H23Z" fill={coral} />
      <path d="M19 37H61L59 57H21Z" fill={paper} />
      <rect x="13" y="19" width="54" height="9" rx="3" fill={lilac} />
      <path d="M37 19V5H60V11H43V19Z" fill={mint} />
      <circle cx="40" cy="47" r="9" fill={peach} />
      <circle cx="37" cy="45" r="1" fill={ink} />
      <circle cx="43" cy="45" r="1" fill={ink} />
      <path d="M36 49q4 4 8 0" />
    </g>
  ),
  cake: (
    <g transform="rotate(-5 40 40)">
      <path d="M9 34L49 19L71 37V66H9Z" fill={paper} />
      <path d="M9 34L48 18Q68 18 71 37Z" fill={lilac} />
      <path d="M9 45H71V53H9Z" fill={peach} />
      <path d="M9 34H71V42H9Z" fill={coral} />
      <path d="M26 31Q20 24 30 22Q25 16 36 14Q44 12 43 21Q54 27 45 31Z" fill={paper} />
      <circle cx="37" cy="12" r="6" fill={coral} />
      <path d="M37 8L43 3" stroke="var(--text)" />
      <path d="M16 58H26M29 58H33" />
    </g>
  ),
  avocado: (
    <g transform="rotate(14 40 40)">
      <path d="M25 18Q38 0 54 17Q59 23 59 33C82 77 12 86 13 50Q15 39 21 32Z" fill={mint} />
      <path d="M29 19Q42 6 51 22Q51 33 59 46Q64 66 40 66Q11 62 23 41Z" fill={paper} />
      <circle cx="40" cy="48" r="13" fill={peach} />
      <circle cx="35" cy="47" r="1" fill={ink} />
      <circle cx="45" cy="47" r="1" fill={ink} />
      <path d="M37 51q3 4 6 0" />
    </g>
  ),
  sushi: (
    <g transform="rotate(-6 40 40)">
      <rect x="9" y="31" width="62" height="30" rx="13" fill={paper} />
      <path d="M5 38Q5 14 39 14Q75 14 75 38Z" fill={coral} />
      <path d="M13 37L27 17M27 38L42 14M47 38L60 18M60 38L68 25" />
      <rect x="33" y="14" width="13" height="47" rx="3" fill={ink} />
      <path d="M48 65L54 54 60 60 65 52 73 65Z" fill={mint} />
      <path d="M17 45l4 2m4 5 3-2m23-4 4 2" />
    </g>
  ),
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
