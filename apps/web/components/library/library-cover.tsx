import { StudioArt } from '@/components/ui/studio-art.tsx'
import { brandBadgeIndex } from '@/lib/brand-badge.ts'
import { initialsOf } from '@/lib/initials.ts'

const badges = ['#ffb83e', '#a391ff', '#ff8266', '#62a7ff', '#63c9a2', '#ff6817'] as const

export function LibraryCover({ id, name }: { id: string; name: string }) {
  const index = brandBadgeIndex(id)
  const mark = initialsOf(name)
  const face = badges[index] ?? badges[0]
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-accent-soft/50">
      <StudioArt scene="plain" kind="cards" className="h-[88%] w-full font-display">
        <g transform={index % 2 ? 'rotate(6 40 40)' : 'rotate(-7 40 40)'}>
          <path d="M6 34C9 6 72 4 73 34S3 81 6 34" fill={face} stroke="none" />
          <path d="M-20 56C15 74 13 52 1 56C-13 63 48 86 68 49C92 3 9 -3 11 33Q12 69 72 52Q92 44 97 14" />
          <text
            x="38"
            y="38"
            dominantBaseline="central"
            textAnchor="middle"
            fontWeight="850"
            fontSize={Math.min(32, 50 / [...mark].length)}
            fill="#181511"
            stroke="none"
          >
            {mark}
          </text>
        </g>
      </StudioArt>
    </span>
  )
}
