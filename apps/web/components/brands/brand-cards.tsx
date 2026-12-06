// A brand's card on the Brands page, as the Brands mock draws it: its latest work as the picture
// with the brand's square on it, then its name and how many designs and projects it has. A brand
// with nothing made shows a few soft shapes, one of them selected, with Make the first ad. Under the
// pointer, or reached by keyboard, the card is selected as a layer on the canvas is: a cobalt edge
// and four handles.
import Link from 'next/link'

import type { BrandSummary } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { brandBadge } from '@/lib/brand-badge.ts'
import { brandPath } from '@/lib/brand-routes.ts'

export interface BrandCardData extends BrandSummary {
  designCount: number
  /** The latest design's picture, when it has one. */
  latest: { src: string; width: number; height: number } | null
}

/** Where the handles of a selected card sit: its four corners. */
const HANDLES = ['-start-1.25 -top-1.25', '-end-1.25 -top-1.25', '-start-1.25 -bottom-1.25', '-end-1.25 -bottom-1.25']

export function BrandCard({
  workspaceId,
  brand,
  stats,
  words,
}: {
  workspaceId: string
  brand: BrandCardData
  /** The line under its name: its designs and projects, or that it has none. */
  stats: string
  words: { nothingMade: string; makeFirstAd: string }
}) {
  return (
    <Link
      href={brandPath(workspaceId, brand.id)}
      data-brand={brand.id}
      className="group flex min-w-0 flex-col gap-1.5 rounded-[0.875rem] focus-visible:outline-none"
    >
      <span className="relative block h-52.5 rounded-[0.875rem] border border-surface bg-surface transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:border-accent group-focus-visible:border-accent">
        <span className="absolute inset-0 grid place-items-center overflow-hidden rounded-[0.8125rem]">
          {brand.latest ? (
            <img
              src={brand.latest.src}
              alt=""
              width={brand.latest.width}
              height={brand.latest.height}
              loading="lazy"
              className="absolute inset-0 size-full object-cover"
            />
          ) : (
            <NothingMade words={words} />
          )}
          <Avatar
            name={brand.name}
            shape="square"
            colours={brandBadge(brand.id)}
            className="absolute start-3 bottom-3 size-10 rounded-[0.625rem] border-2 border-bg text-base font-bold"
          />
        </span>
        {HANDLES.map((place) => (
          <span
            key={place}
            aria-hidden
            className={`absolute ${place} z-10 size-2 border-[1.5px] border-accent bg-bg opacity-0 transition-opacity duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:opacity-100 group-focus-visible:opacity-100`}
          />
        ))}
      </span>
      <span className="flex min-w-0 flex-col px-0.5 leading-[1.3]">
        <span className="truncate text-body font-medium text-text">{brand.name}</span>
        <span className="truncate text-ctl-sm text-muted">{stats}</span>
      </span>
    </Link>
  )
}

/** A brand's card picture before it has any design: soft shapes, the dot selected, and the first step. */
function NothingMade({ words }: { words: { nothingMade: string; makeFirstAd: string } }) {
  return (
    <span className="-mt-4.5 flex flex-col items-center gap-3.5">
      <svg aria-hidden viewBox="0 0 184 80" className="h-20 w-46 overflow-visible">
        <rect x={0} y={20} width={58} height={58} rx={12} className="fill-hlc" />
        <circle cx={90} cy={33} r={32} className="fill-accent" />
        <rect x={58} y={1} width={64} height={64} fill="none" strokeWidth={1.2} className="stroke-accent" />
        {[
          [58, 1],
          [122, 1],
          [58, 65],
          [122, 65],
        ].map(([x = 0, y = 0]) => (
          <rect
            key={`${x}-${y}`}
            x={x - 3.5}
            y={y - 3.5}
            width={7}
            height={7}
            strokeWidth={1.4}
            className="fill-bg stroke-accent"
          />
        ))}
        <rect x={134} y={4} width={40} height={11} rx={5.5} className="fill-line-strong" />
        <path d="M154 30 L178 78 L130 78Z" className="fill-line-strong opacity-70" />
      </svg>
      <span className="flex flex-col items-center gap-0.5 leading-[1.3]">
        <span className="text-ctl-sm text-muted">{words.nothingMade}</span>
        <span className="inline-flex items-center gap-1 text-ctl-sm font-semibold text-accent-text">
          {words.makeFirstAd}
          <CaretRightIcon aria-hidden className="size-3 rtl:-scale-x-100" />
        </span>
      </span>
    </span>
  )
}
