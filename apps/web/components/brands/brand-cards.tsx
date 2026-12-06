// Studio Brand cards (`mocks/11-brands`): clean 180px artwork box with cover or geometric Studio
// placeholder + bottom-start monogram tile, with brand name, design count, and kit swatches underneath.
import Link from 'next/link'

import type { BrandSummary } from '@dazbee/schema'

import { brandBadge } from '@/lib/brand-badge.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { initialsOf } from '@/lib/initials.ts'

export interface BrandCardData extends BrandSummary {
  designCount: number
  /** The kit's colours, as #RRGGBB. */
  colors: string[]
  /** The latest design's picture, when it has one. */
  latest: { src: string; width: number; height: number } | null
}

function badgeOf(brand: BrandCardData) {
  if (brand.colors[0]) return { bg: brand.colors[0], fg: '#FFFFFF' }
  return brandBadge(brand.id)
}

export function BrandCard({ workspaceId, brand, count }: { workspaceId: string; brand: BrandCardData; count: string }) {
  const badge = badgeOf(brand)
  const initial = brand.name.trim().charAt(0).toUpperCase() || initialsOf(brand.name)
  return (
    <Link
      href={brandPath(workspaceId, brand.id)}
      data-brand={brand.id}
      className="studio-card group flex min-w-0 flex-col gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      <div className="studio-card-box relative h-45 overflow-hidden rounded-[0.875rem] border border-line bg-surface">
        {brand.latest ? (
          <img
            src={brand.latest.src}
            alt=""
            width={brand.latest.width}
            height={brand.latest.height}
            loading="lazy"
            className="size-full object-cover"
          />
        ) : (
          <div aria-hidden className="grid size-full place-items-center bg-surface">
            <div className="flex items-center gap-2.5 opacity-80">
              <span className="size-9 rounded-[0.5rem] bg-hlc" />
              <span className="size-10 rounded-full border-[1.5px] border-accent bg-accent-solid" />
              <span className="h-9 w-7 rounded-[0.25rem] bg-line-strong/60" />
            </div>
          </div>
        )}
        <span
          aria-hidden
          className="absolute inset-s-3 bottom-3 grid size-8.5 place-items-center rounded-[0.5625rem] text-[0.8125rem] font-bold shadow-panel ring-1 ring-white/25"
          style={{ backgroundColor: badge.bg, color: badge.fg }}
        >
          {initial}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5 px-0.5 leading-[1.3]">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[0.875rem] font-medium text-text">{brand.name}</span>
          {brand.colors.length > 0 && (
            <span className="flex shrink-0 items-center gap-1">
              {brand.colors.slice(0, 4).map((color, i) => (
                <span
                  key={`${color}-${i}`}
                  aria-hidden
                  className="size-2.5 rounded-full border border-line-strong"
                  style={{ backgroundColor: color }}
                />
              ))}
            </span>
          )}
        </div>
        <span className="truncate font-mono text-[0.71875rem] text-muted tabular-nums">{count}</span>
      </div>
    </Link>
  )
}
