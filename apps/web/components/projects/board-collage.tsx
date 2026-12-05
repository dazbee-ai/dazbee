'use client'

// Reusable 2×2 collage frame for Board previews on Projects, Drafts, and Home Recents cards.
// Shows up to four asset thumbnails from the board, or a calm dashed frame when no board exists yet.
import { SquaresFourIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'

export function BoardCollage({
  workspaceId,
  brandId,
  assetIds,
  hasBoard = true,
  emptyLabel,
  aspectClass = 'aspect-[1.28]',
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
          'grid place-items-center rounded-[14px] border border-dashed border-line-strong bg-surface/40 px-6 text-center transition-colors duration-[var(--chrome-fast)]',
          aspectClass,
          className,
        )}
      >
        <div className="flex flex-col items-center gap-2.5 text-muted">
          <SquaresFourIcon size={20} className="text-subtle" aria-hidden />
          <span className="max-w-[16rem] text-small leading-snug">{emptyLabel}</span>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[14px] border border-line bg-surface p-2 transition-colors duration-[var(--chrome-fast)]',
        aspectClass,
        className,
      )}
    >
      <div
        className={cn(
          'grid size-full gap-2',
          shown.length === 1 ? 'grid-cols-1 grid-rows-1' : 'grid-cols-2',
          shown.length > 2 && 'grid-rows-2',
        )}
      >
        {shown.map((assetId) => (
          <div key={assetId} className="relative overflow-hidden rounded-[8px] bg-raised">
            <img
              src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
              alt=""
              loading="lazy"
              className="size-full object-cover transition-transform duration-[var(--chrome)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
            />
          </div>
        ))}
      </div>
    </div>
  )
}
