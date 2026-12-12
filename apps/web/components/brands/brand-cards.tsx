import Link from 'next/link'

import type { BrandSummary } from '@dazbee/schema'

import { Avatar, avatarLetters } from '@/components/ui/avatar.tsx'
import { ArrowUpRightIcon } from '@/components/ui/icons.tsx'
import { brandBadge, brandBadgeIndex } from '@/lib/brand-badge.ts'
import { brandPath } from '@/lib/brand-routes.ts'

export interface BrandCardData extends BrandSummary {
  designCount: number
  latest: { src: string; width: number; height: number } | null
}

export function BrandCard({ workspaceId, brand, stats }: { workspaceId: string; brand: BrandCardData; stats: string }) {
  return (
    <Link
      href={brandPath(workspaceId, brand.id)}
      data-brand={brand.id}
      className="brand-poster group flex min-w-0 flex-col border border-line-strong bg-card"
    >
      <span className="relative block aspect-[2/1] overflow-hidden border-b border-line">
        {brand.latest ? (
          <img
            src={brand.latest.src}
            alt=""
            width={brand.latest.width}
            height={brand.latest.height}
            loading="lazy"
            className="checker size-full object-cover"
          />
        ) : (
          <Monogram id={brand.id} name={brand.name} />
        )}
      </span>
      <span className="flex min-w-0 items-center gap-3.5 px-5 py-5">
        <Avatar name={brand.name} shape="square" size="xl" colours={brandBadge(brand.id)} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-lead font-semibold tracking-[-0.02em]">{brand.name}</span>
          <span className="truncate text-ctl-sm text-muted">{stats}</span>
        </span>
        <ArrowUpRightIcon aria-hidden className="size-6 shrink-0 rtl:-scale-x-100" />
      </span>
    </Link>
  )
}

// Give each brand a stable print until there's work to show. The letter is live
// type, so a rename updates the cover without persisting a placeholder image.
const prints = [
  ['#fd9c78', '#ff6438'],
  ['#9685ff', '#6451e1'],
  ['#ffce55', '#ff853f'],
  ['#ffade1', '#fb7198'],
  ['#79ead5', '#2dbea7'],
  ['#a8a1ff', '#6656dc'],
] as const

function Monogram({ id, name }: { id: string; name: string }) {
  const index = brandBadgeIndex(id)
  const [base, tint] = prints[index] ?? prints[0]
  const ink = '#111114'
  const paper = '#fffcec'
  const mark = avatarLetters(name, 'square')
  return (
    <svg aria-hidden className="size-full" viewBox="0 0 560 280" preserveAspectRatio="xMidYMid slice">
      <rect width="560" height="280" fill={base} />
      {index % 2 === 0
        ? Array.from({ length: 28 }, (_, i) => (
            <path key={i} d="M280 140 680 115v50Z" transform={`rotate(${(i * 360) / 28} 280 140)`} fill={tint} />
          ))
        : Array.from({ length: 17 }, (_, i) => (
            <ellipse
              key={i}
              cx="280"
              cy="140"
              rx={90 + i * 18}
              ry={40 + i * 7}
              transform="rotate(-23 280 140)"
              stroke={tint}
              strokeWidth="5"
              fill="none"
            />
          ))}
      <g transform="rotate(-10 280 140)" stroke={ink} strokeWidth="2.5">
        <path d="M42 137H518M280 32V248" strokeDasharray="2 6" strokeWidth="1" />
        {index % 2 === 0 ? (
          <circle cx="280" cy="140" r="108" fill={ink} />
        ) : (
          <path
            d="M280 21 310 69 363 47 356 100 414 116 369 153 409 201 345 201 339 247 287 219 249 257 231 206 169 225 193 173 140 145 193 119 166 59 229 79 235 27 271 61Z"
            fill={ink}
          />
        )}
        <text
          x="280"
          y="198"
          direction="ltr"
          textAnchor="middle"
          fontSize="170"
          fontWeight="700"
          paintOrder="stroke"
          strokeLinejoin="round"
          fill={base}
          transform="translate(7 7)"
        >
          {mark}
        </text>
        <text
          x="280"
          y="198"
          direction="ltr"
          textAnchor="middle"
          fontSize="170"
          fontWeight="700"
          paintOrder="stroke"
          fill={paper}
        >
          {mark}
        </text>
        <path
          d="M82 48q0 39 38 39-38 0-38 39 0-39-38-39 38 0 38-39ZM457 128q0 47 48 47-48 0-48 47 0-47-48-47 48 0 48-47Z"
          fill={paper}
        />
        <path d="M124 84v36m-18-18h36m348 25v28m-14-14h28" />
      </g>
      <path d="M20 32V20h12m496 0h12v12M20 248v12h12m496 0h12v-12" stroke={ink} strokeWidth="2" fill="none" />
    </svg>
  )
}
