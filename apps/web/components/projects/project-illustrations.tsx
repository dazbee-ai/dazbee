import type { ReactNode } from 'react'

import { studioInk } from '@/components/ui/studio-art.tsx'

import { extraProjectIllustrations } from './project-illustrations-more.tsx'
import type { ProjectMotif } from './project-motifs.ts'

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
  ...extraProjectIllustrations,
} satisfies Partial<Record<ProjectMotif, ReactNode>>
