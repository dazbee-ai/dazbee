import { StudioArt, studioInk } from '@/components/ui/studio-art.tsx'
import { brandBadgeIndex } from '@/lib/brand-badge.ts'
import { initialsOf } from '@/lib/initials.ts'

const { ink, paper, coral, lilac, mint, peach, blue } = studioInk
const badges = [
  [mint, lilac, ink],
  [lilac, peach, ink],
  [mint, coral, ink],
  [blue, mint, paper],
  [peach, lilac, ink],
  [lilac, mint, ink],
] as const

export function LibraryCover({ id, name }: { id: string; name: string }) {
  const index = brandBadgeIndex(id)
  const mark = initialsOf(name)
  const [face, edge, letter] = badges[index] ?? badges[0]
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-accent-soft/50">
      <StudioArt scene="plain" kind="cards" className="h-[88%] w-full font-display">
        <g transform={index % 2 ? 'rotate(6 40 40)' : 'rotate(-7 40 40)'}>
          <rect x="4" y="7" width="72" height="66" fill="none" stroke="var(--accent-text)" strokeWidth=".8" />
          <rect x="14" y="18" width="56" height="49" rx="12" fill={edge} />
          <rect x="10" y="13" width="56" height="49" rx="12" fill={face} />
          <text
            x="38"
            y="38"
            dominantBaseline="central"
            textAnchor="middle"
            fontWeight="850"
            fontSize={Math.min(32, 50 / [...mark].length)}
            fill={letter}
            stroke="none"
          >
            {mark}
          </text>
          {[4, 76].map((x) =>
            [7, 73].map((y) => (
              <rect
                key={x + '-' + y}
                x={x - 2.6}
                y={y - 2.6}
                width="5.2"
                height="5.2"
                fill={paper}
                stroke={ink}
                strokeWidth="1.1"
              />
            )),
          )}
          <path d="M59 47L82 58L71 61L67 72Z" fill={paper} />
        </g>
      </StudioArt>
    </span>
  )
}
