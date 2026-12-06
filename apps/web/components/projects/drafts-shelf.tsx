'use client'

// Drafts under the projects (`mocks/03-projects`): the brand's draft designs and draft boards in one
// row of cards, the latest changed first, each design labelled with its kind and size and each
// board with Board; with none, a dashed line saying where drafts come from and Start a draft.
import Link from 'next/link'

import type { BoardSummary, DesignCover, DesignSummary } from '@dazbee/schema'

import { CaretRightIcon, FilesIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { CollageGrid } from './board-collage.tsx'
import { draftShelf, sizeKindOf } from './project-cards.ts'
import { DesignPicture, ProjectTile } from './project-tile.tsx'

export interface DraftDesignCard extends DesignSummary {
  cover: DesignCover | null
}

/** The grey label over a design's card: its kind of size and its cover frame's size, as "Ad 1080×1080". */
export function useSizeLabel() {
  const t = useMessages()
  return (cover: Pick<DesignCover, 'width' | 'height'> | null): string | undefined =>
    cover
      ? format(t.projects.hub.designSize, {
          shape: t.projects.hub.kinds[sizeKindOf(cover.width, cover.height)],
          w: cover.width,
          h: cover.height,
        })
      : undefined
}

export function DraftsShelf({
  workspaceId,
  brandId,
  designs,
  boards,
  className,
}: {
  workspaceId: string
  brandId: string
  designs: readonly DraftDesignCard[]
  boards: readonly BoardSummary[]
  className?: string
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const sizeLabel = useSizeLabel()
  const shelf = draftShelf(designs, boards)

  return (
    <section aria-labelledby="projects-drafts-heading" className={cn('flex flex-col gap-3.5', className)}>
      <h2 id="projects-drafts-heading" className="text-xl font-medium tracking-[-0.02em] text-text">
        {p.drafts.title}
      </h2>
      {shelf.length === 0 ? (
        <div className="flex h-21 items-center gap-3.5 rounded-[1.25rem] border border-dashed border-line-strong bg-bg px-5.5">
          <FilesIcon aria-hidden className="size-5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 text-body text-muted">{p.drafts.none}</span>
          <Link
            href={brandPath(workspaceId, brandId)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-full text-body font-semibold text-text hovered:text-accent-text',
              FOCUS_RING,
            )}
          >
            {p.drafts.start}
            <CaretRightIcon aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {shelf.map((entry) =>
            entry.kind === 'design' ? (
              <li key={`design-${entry.item.id}`}>
                <ProjectTile
                  href={brandPath(workspaceId, brandId, 'designs', entry.item.id)}
                  eyebrow={sizeLabel(entry.item.cover)}
                  name={entry.item.name}
                  meta={format(p.drafts.designMeta, { when: formatRelativeTime(locale, entry.item.updatedAt) })}
                >
                  <DesignPicture
                    workspaceId={workspaceId}
                    brandId={brandId}
                    design={entry.item}
                    draftAssetId={entry.item.cover?.draftAssetId}
                  />
                </ProjectTile>
              </li>
            ) : (
              <li key={`board-${entry.item.id}`}>
                <ProjectTile
                  href={boardPath(workspaceId, brandId, entry.item.id)}
                  eyebrow={p.eyebrow.board}
                  name={entry.item.name}
                  meta={format(p.drafts.boardMeta, { when: formatRelativeTime(locale, entry.item.updatedAt) })}
                >
                  {entry.item.previewAssetIds.length > 0 && (
                    <CollageGrid inset="p-2">
                      {entry.item.previewAssetIds.slice(0, 4).map((assetId) => (
                        <img
                          key={assetId}
                          src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
                          alt=""
                          loading="lazy"
                          className="block size-full min-h-0 object-cover"
                        />
                      ))}
                    </CollageGrid>
                  )}
                </ProjectTile>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  )
}
