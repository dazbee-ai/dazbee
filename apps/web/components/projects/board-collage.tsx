'use client'

// The 2×2 collage of a board's or a project's pictures (`mocks/02-home`, `03-projects`): up to four
// pictures 4 apart, each rounded 6, inside a grey box rounded 14; a board with no pictures shows a
// dashed frame and one line instead.
import type { ReactNode } from 'react'

import { SquaresFourIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'

/** The most pictures a collage shows. */
export const COLLAGE_PICTURES = 4

export function BoardCollage({
  workspaceId,
  brandId,
  assetIds,
  hasBoard = true,
  emptyLabel,
  aspectClass = 'h-67.5',
  className,
}: {
  workspaceId: string
  brandId: string
  assetIds: readonly string[]
  hasBoard?: boolean
  emptyLabel: string
  aspectClass?: string
  className?: string
}) {
  const shown = assetIds.slice(0, COLLAGE_PICTURES)

  if (!hasBoard || shown.length === 0) {
    return (
      <div
        className={cn(
          'grid place-items-center rounded-[0.875rem] border border-dashed border-line-strong bg-bg px-6 text-center',
          aspectClass,
          className,
        )}
      >
        <div className="flex flex-col items-center gap-2 text-muted">
          <SquaresFourIcon aria-hidden className="size-5.5" />
          <span className="max-w-64 text-ctl-sm leading-snug">{emptyLabel}</span>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-[0.875rem] border border-surface bg-surface',
        aspectClass,
        className,
      )}
    >
      <CollageGrid>
        {shown.map((assetId) => (
          <img
            key={assetId}
            src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
            alt=""
            loading="lazy"
            className="block size-full min-h-0 object-cover"
          />
        ))}
      </CollageGrid>
    </div>
  )
}

/**
 * Up to four pictures filling their box as a 2×2 grid, `inset` in from its edges (the mocks' 10, or
 * 8 on a small card); one picture fills it, two sit side by side.
 */
export function CollageGrid({ inset = 'p-2.5', children }: { inset?: string; children: ReactNode[] }) {
  const count = children.length
  return (
    <span
      className={cn(
        'absolute inset-0 grid gap-1 [&>*]:overflow-hidden [&>*]:rounded-md',
        count === 1 ? 'grid-cols-1 grid-rows-1' : 'grid-cols-2',
        count > 2 ? 'grid-rows-2' : 'grid-rows-1',
        inset,
      )}
    >
      {children}
    </span>
  )
}
