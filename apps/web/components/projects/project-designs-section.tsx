'use client'

// Designs grid (with shape filters, search, sort, and `+ New design`) plus the
// "Drafts you can move in" shelf for the Project hub page (`mocks/03-project-page`).
import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'

import { type DesignCover, type DesignSummary, shapeOf } from '@dazbee/schema'

import { createProjectDesignAction } from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { ArrowsVerticalIcon, FolderIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'
import { tileOf } from '@/lib/tile.ts'

export interface ProjectDesignCard extends DesignSummary {
  cover: DesignCover | null
}

const SHAPES = ['portrait', 'story', 'square', 'landscape'] as const
type Shape = (typeof SHAPES)[number]

function chipOf(cover: DesignCover | null): Shape | null {
  if (!cover) return null
  const shape = shapeOf(cover.width, cover.height)
  return shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
}

export function ProjectDesignsSection({
  workspaceId,
  brandId,
  projectId,
  designs,
  drafts,
  canEdit,
  movingId,
  onMoveDraftIn,
}: {
  workspaceId: string
  brandId: string
  projectId: string
  designs: ProjectDesignCard[]
  drafts: ProjectDesignCard[]
  canEdit: boolean
  movingId: string | null
  onMoveDraftIn: (draft: ProjectDesignCard) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const h = p.hub

  const [shapeFilter, setShapeFilter] = useState<Shape | null>(null)
  const [designQuery, setDesignQuery] = useState('')
  const [designSearchOpen, setDesignSearchOpen] = useState(false)
  const [designSort, setDesignSort] = useState<'recent' | 'name'>('recent')
  const [creatingDesign, startCreateDesign] = useTransition()

  const shownDesigns = useMemo(() => {
    const q = designQuery.trim().toLowerCase()
    const filtered = designs.filter((item) => {
      if (shapeFilter && chipOf(item.cover) !== shapeFilter) return false
      if (q && !item.name.toLowerCase().includes(q)) return false
      return true
    })
    return [...filtered].sort((a, b) =>
      designSort === 'name' ? a.name.localeCompare(b.name, locale) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    )
  }, [designs, shapeFilter, designQuery, designSort, locale])

  const eyebrowOf = (cover: DesignCover | null) => {
    const chip = chipOf(cover)
    if (!cover || !chip) return t.library.designs
    return format(h.designSize, {
      shape: t.library.shapes[chip],
      w: cover.width,
      h: cover.height,
    })
  }

  return (
    <>
      <section aria-labelledby="project-designs-heading" className="mt-[16px] flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-[4px]">
            <h2 id="project-designs-heading" className="me-[8px] text-[20px] font-medium tracking-[-0.02em] text-text">
              {h.designs}
            </h2>
            <div className="flex flex-wrap items-center gap-[4px]">
              <button
                type="button"
                onClick={() => setShapeFilter(null)}
                className={cn(
                  'studio-ghost inline-flex h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-[14px] text-[14px] font-medium',
                  shapeFilter === null ? 'bg-surface text-text' : 'text-muted',
                )}
              >
                <span>{format(t.library.filterAll, { n: designs.length })}</span>
              </button>
              {SHAPES.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  onClick={() => setShapeFilter(shape)}
                  className={cn(
                    'studio-ghost inline-flex h-[36px] cursor-pointer items-center rounded-full px-[14px] text-[14px] font-medium',
                    shapeFilter === shape ? 'bg-surface text-text' : 'text-muted',
                  )}
                >
                  {t.library.shapes[shape]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-[4px]">
            {designSearchOpen ? (
              <div className="relative flex items-center">
                <MagnifyingGlassIcon
                  size={15}
                  aria-hidden
                  className="pointer-events-none absolute inset-s-3.5 text-muted"
                />
                <input
                  id="project-designs-search"
                  name="project-designs-search"
                  type="search"
                  value={designQuery}
                  onChange={(event) => setDesignQuery(event.target.value)}
                  placeholder={p.searchDesignsPlaceholder}
                  aria-label={p.searchDesignsAria}
                  autoFocus
                  className="h-[40px] w-48 rounded-full border border-line-strong bg-surface ps-9 pe-8 text-[13px] text-text placeholder:text-subtle focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={p.dialog.close}
                  onClick={() => {
                    setDesignQuery('')
                    setDesignSearchOpen(false)
                  }}
                  className="absolute inset-e-2.5 grid size-5 place-items-center rounded-full text-muted hover:text-text"
                >
                  <XIcon size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={p.searchDesignsAria}
                onClick={() => setDesignSearchOpen(true)}
                className="studio-ghost grid size-[44px] cursor-pointer place-items-center rounded-full text-muted"
              >
                <MagnifyingGlassIcon size={18} />
              </button>
            )}

            <button
              type="button"
              aria-label={p.sort.label}
              onClick={() => setDesignSort((prev) => (prev === 'recent' ? 'name' : 'recent'))}
              className="studio-ghost grid size-[44px] cursor-pointer place-items-center rounded-full text-muted"
            >
              <ArrowsVerticalIcon size={18} />
            </button>

            {canEdit && (
              <button
                type="button"
                disabled={creatingDesign}
                data-testid="project-new-design-button"
                onClick={() =>
                  startCreateDesign(() =>
                    createProjectDesignAction(workspaceId, brandId, projectId, t.library.untitled),
                  )
                }
                className="studio-ghost ms-[4px] inline-flex h-[44px] cursor-pointer items-center gap-[8px] rounded-full border border-line bg-transparent ps-[14px] pe-[14px] text-[13px] font-medium whitespace-nowrap text-text disabled:opacity-60"
              >
                <PlusIcon size={16} aria-hidden />
                <span>{creatingDesign ? h.creatingDesign : h.newDesign}</span>
              </button>
            )}
          </div>
        </div>

        {designs.length === 0 ? (
          <EmptyState
            pose="create"
            size={84}
            title={h.noDesigns}
            line={canEdit ? h.noDesignsLine : h.reviewerNoDesignsLine}
          />
        ) : shownDesigns.length === 0 ? (
          <EmptyState pose="shrug" size={84} title={t.library.noShape.title} line={t.library.noShape.line} />
        ) : (
          <ul className="grid grid-cols-2 gap-x-[16px] gap-y-[20px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {shownDesigns.map((design) => (
              <li key={design.id} data-testid={`project-design-${design.id}`}>
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', design.id)}
                  prefetch={false}
                  className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="truncate px-[2px] text-[12px] text-muted">{eyebrowOf(design.cover)}</span>
                  <div className="studio-card-box relative aspect-square overflow-hidden rounded-[14px] border border-line bg-surface">
                    {design.cover ? (
                      <img
                        src={designPictureSrc(workspaceId, brandId, design, design.cover)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden
                        className="grid size-full place-items-center"
                        style={{ background: tileOf(design.id) }}
                      >
                        <span className="font-display text-3xl font-bold text-white/90">
                          {design.name.trim().charAt(0).toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col px-[2px] leading-[1.3]">
                    <span className="truncate text-[14px] font-medium text-text">{design.name}</span>
                    <span className="truncate text-[13px] text-muted">
                      {format(h.designMeta, { when: formatRelativeTime(locale, design.updatedAt) })}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && drafts.length > 0 && (
        <section aria-labelledby="move-drafts-heading" className="mt-[16px] flex flex-col gap-[14px]">
          <div className="flex flex-wrap items-baseline gap-[12px]">
            <h2 id="move-drafts-heading" className="text-[20px] font-medium tracking-[-0.02em] text-text">
              {p.drafts.moveTitle}
            </h2>
            <span className="text-[13px] text-muted">{p.drafts.moveSubtitle}</span>
          </div>

          <ul className="grid grid-cols-2 gap-x-[16px] gap-y-[20px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex flex-col gap-[8px]">
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', draft.id)}
                  prefetch={false}
                  className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="truncate px-[2px] text-[12px] text-muted">{eyebrowOf(draft.cover)}</span>
                  <div className="studio-card-box relative aspect-square overflow-hidden rounded-[14px] border border-line bg-surface">
                    {draft.cover ? (
                      <img
                        src={designPictureSrc(workspaceId, brandId, draft, draft.cover)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden
                        className="grid size-full place-items-center"
                        style={{ background: tileOf(draft.id) }}
                      >
                        <span className="font-display text-3xl font-bold text-white/90">
                          {draft.name.trim().charAt(0).toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col px-[2px] leading-[1.3]">
                    <span className="truncate text-[14px] font-medium text-text">{draft.name}</span>
                    <span className="truncate text-[13px] text-muted">
                      {format(p.drafts.designMeta, {
                        when: formatRelativeTime(locale, draft.updatedAt),
                      })}
                    </span>
                  </div>
                </Link>
                <button
                  type="button"
                  disabled={movingId === draft.id}
                  data-testid={`move-draft-${draft.id}`}
                  onClick={() => onMoveDraftIn(draft)}
                  className="studio-btn inline-flex h-[36px] w-full cursor-pointer items-center justify-center gap-[6px] rounded-full border-[1.5px] border-text bg-bg text-[13px] font-semibold text-text disabled:opacity-60"
                >
                  <FolderIcon size={15} aria-hidden />
                  <span>{movingId === draft.id ? p.drafts.moving : p.drafts.moveIn}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
