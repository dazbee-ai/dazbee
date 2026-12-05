'use client'

// Designs grid (with shape filters, search, sort, and `+ New design`) plus the
// "Drafts you can move in" shelf for the Project hub page (`mocks/03-project-page`).
import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'

import { type DesignCover, type DesignSummary, shapeOf } from '@dazbee/schema'

import { createProjectDesignAction } from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import {
  ArrowsVerticalIcon,
  FolderIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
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
      designSort === 'name'
        ? a.name.localeCompare(b.name, locale)
        : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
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
      <section aria-labelledby="project-designs-heading" className="flex flex-col gap-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="project-designs-heading"
              className="text-[20px] font-semibold tracking-tight text-text"
            >
              {h.designs}
            </h2>
            <div className="flex flex-wrap items-center gap-1 ps-1">
              <button
                type="button"
                onClick={() => setShapeFilter(null)}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-small font-medium transition-colors',
                  shapeFilter === null
                    ? 'bg-cur text-text'
                    : 'text-muted hover:bg-hover hover:text-text',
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
                    'inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-small font-medium transition-colors',
                    shapeFilter === shape
                      ? 'bg-cur text-text'
                      : 'text-muted hover:bg-hover hover:text-text',
                  )}
                >
                  {t.library.shapes[shape]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {designSearchOpen ? (
              <div className="relative flex items-center">
                <MagnifyingGlassIcon
                  size={14}
                  aria-hidden
                  className="pointer-events-none absolute inset-s-3 text-muted"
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
                  className="h-9 w-48 rounded-full border border-line-strong bg-surface ps-8 pe-8 text-small text-text placeholder:text-subtle focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={p.dialog.close}
                  onClick={() => {
                    setDesignQuery('')
                    setDesignSearchOpen(false)
                  }}
                  className="absolute inset-e-2 grid size-5 place-items-center rounded-full text-muted hover:text-text"
                >
                  <XIcon size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={p.searchDesignsAria}
                onClick={() => setDesignSearchOpen(true)}
                className="grid size-9 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
              >
                <MagnifyingGlassIcon size={16} />
              </button>
            )}

            <button
              type="button"
              aria-label={p.sort.label}
              onClick={() => setDesignSort((prev) => (prev === 'recent' ? 'name' : 'recent'))}
              className="grid size-9 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
            >
              <ArrowsVerticalIcon size={15} />
            </button>

            {canEdit && (
              <button
                type="button"
                disabled={creatingDesign}
                data-testid="project-new-design-button"
                onClick={() =>
                  startCreateDesign(() =>
                    createProjectDesignAction(
                      workspaceId,
                      brandId,
                      projectId,
                      t.library.untitled,
                    ),
                  )
                }
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-bg px-3.5 text-small font-medium text-text transition-colors hover:border-text hover:bg-hover disabled:opacity-60"
              >
                <PlusIcon size={14} aria-hidden />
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
          <EmptyState
            pose="shrug"
            size={84}
            title={t.library.noShape.title}
            line={t.library.noShape.line}
          />
        ) : (
          <ul className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {shownDesigns.map((design) => (
              <li key={design.id} data-testid={`project-design-${design.id}`}>
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', design.id)}
                  prefetch={false}
                  className="group flex flex-col gap-2 rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="truncate font-mono text-caption text-muted">
                    {eyebrowOf(design.cover)}
                  </span>
                  <div className="relative aspect-square overflow-hidden rounded-[12px] border border-line bg-raised transition-colors group-hover:border-accent">
                    {design.cover ? (
                      <img
                        src={designPictureSrc(workspaceId, brandId, design, design.cover)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-[var(--chrome)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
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
                  <div className="flex flex-col gap-0.5">
                    <span className="truncate text-label font-semibold text-text">
                      {design.name}
                    </span>
                    <span className="truncate font-mono text-caption text-muted">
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
        <section aria-labelledby="move-drafts-heading" className="flex flex-col gap-4 pt-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2
              id="move-drafts-heading"
              className="text-[20px] font-semibold tracking-tight text-text"
            >
              {p.drafts.moveTitle}
            </h2>
            <span className="text-small text-muted">{p.drafts.moveSubtitle}</span>
          </div>

          <ul className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex flex-col gap-2">
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', draft.id)}
                  prefetch={false}
                  className="group flex flex-col gap-2 rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="truncate font-mono text-caption text-muted">
                    {eyebrowOf(draft.cover)}
                  </span>
                  <div className="relative aspect-square overflow-hidden rounded-[12px] border border-line bg-raised transition-colors group-hover:border-accent">
                    {draft.cover ? (
                      <img
                        src={designPictureSrc(workspaceId, brandId, draft, draft.cover)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-[var(--chrome)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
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
                  <div className="flex flex-col gap-0.5">
                    <span className="truncate text-label font-semibold text-text">
                      {draft.name}
                    </span>
                    <span className="truncate font-mono text-caption text-muted">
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
                  className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line-strong bg-bg px-3 text-small font-medium text-text transition-colors hover:border-text hover:bg-hover disabled:opacity-60"
                >
                  <FolderIcon size={14} aria-hidden />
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
