'use client'

// Reusable 2×2 collage frame for Board previews (`mocks/01-home`, `02-projects`, `03-project-page`):
// 14px outer radius, 10px padding, 4px grid gap, 6px inner tile radius, and dashed empty state.
import { SquaresFourIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'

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
  const shown = assetIds.slice(0, 4)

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
          <SquaresFourIcon size={22} aria-hidden />
          <span className="max-w-[16rem] text-[0.8125rem] leading-snug">{emptyLabel}</span>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-[0.875rem] border border-surface bg-surface p-2.5',
        aspectClass,
        className,
      )}
    >
      <div
        className={cn(
          'grid size-full gap-1',
          shown.length === 1 ? 'grid-cols-1 grid-rows-1' : 'grid-cols-2',
          shown.length > 2 && 'grid-rows-2',
        )}
      >
        {shown.map((assetId) => (
          <div key={assetId} className="relative min-h-0 overflow-hidden rounded-[0.375rem] bg-raised">
            <img
              src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
              alt=""
              loading="lazy"
              className="size-full object-cover"
            />
          </div>
        ))}
      </div>
    </div>
  )
}
