'use client'

// Projects overview (mock `02-projects`): Active / Archived tabs, search and sort controls,
// a 3-column grid of Project cards with 2×2 Board collages (or a dashed "No board yet" frame),
// a "+ New project" card and button for editors, and a Drafts shelf below.
import Link from 'next/link'
import { useMemo, useState } from 'react'

import { type BoardSummary, type DesignCover, type DesignSummary, type ProjectSummary, shapeOf } from '@dazbee/schema'

import { EmptyState } from '@/components/ui/empty-state.tsx'
import { ArrowsVerticalIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { boardPath, brandPath, projectPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, designCount, format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'
import { tileOf } from '@/lib/tile.ts'

import { BoardCollage } from './board-collage.tsx'
import { NewProjectDialog } from './new-project-dialog.tsx'

export interface DraftDesignCard extends DesignSummary {
  cover: DesignCover | null
}

type Tab = 'active' | 'archived'
type SortKey = 'recent' | 'name'

export function ProjectsGrid({
  workspaceId,
  brandId,
  initialActive,
  initialArchived,
  sectionCounts,
  draftDesigns,
  draftBoards,
  canEdit,
  startNew = false,
}: {
  workspaceId: string
  brandId: string
  initialActive: ProjectSummary[]
  initialArchived: ProjectSummary[]
  sectionCounts: Readonly<Record<string, number>>
  draftDesigns: DraftDesignCard[]
  draftBoards: BoardSummary[]
  canEdit: boolean
  startNew?: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects

  const [tab, setTab] = useState<Tab>('active')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sort, setSort] = useState<SortKey>('recent')
  const [dialogOpen, setDialogOpen] = useState(startNew && canEdit)
  const [activeList, setActiveList] = useState(initialActive)

  const list = tab === 'active' ? activeList : initialArchived
  const trimmedQuery = query.trim().toLowerCase()

  const visible = useMemo(() => {
    const filtered = trimmedQuery
      ? list.filter(
          (item) => item.name.toLowerCase().includes(trimmedQuery) || item.brief.toLowerCase().includes(trimmedQuery),
        )
      : list
    return [...filtered].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name, locale) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    )
  }, [list, trimmedQuery, sort, locale])

  const totalDrafts = draftDesigns.length + draftBoards.length

  const shapeLabel = (cover: DesignCover | null) => {
    if (!cover) return null
    const shape = shapeOf(cover.width, cover.height)
    const key = shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
    return format(p.hub.designSize, {
      shape: t.library.shapes[key],
      w: cover.width,
      h: cover.height,
    })
  }

  return (
    <div className="flex flex-col gap-[24px]">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-[12px]">
          <h1
            className="font-display text-[26px] leading-[1.15] font-medium tracking-[-0.035em] text-text sm:text-[32px] sm:leading-[38px]"
            style={{ fontStretch: '96%' }}
          >
            {p.title}
          </h1>
          <span className="mt-[4px] font-mono text-[11.5px] text-muted tabular-nums">
            {format(p.summaryLine, {
              projects: counted(locale, p.projectCount, activeList.length),
              drafts: counted(locale, p.draftCount, totalDrafts),
            })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-[4px]">
          {searchOpen ? (
            <div className="relative flex items-center">
              <MagnifyingGlassIcon
                size={14}
                aria-hidden
                className="pointer-events-none absolute inset-s-3 text-muted"
              />
              <input
                id="projects-search"
                name="projects-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={p.searchPlaceholder}
                aria-label={p.searchAria}
                autoFocus
                className="h-[34px] w-48 rounded-full border border-line-strong bg-surface ps-8 pe-7 text-[12.5px] text-text placeholder:text-subtle focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                aria-label={p.dialog.close}
                onClick={() => {
                  setQuery('')
                  setSearchOpen(false)
                }}
                className="absolute inset-e-2 grid size-5 place-items-center rounded-full text-muted hover:text-text"
              >
                <XIcon size={12} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label={p.searchAria}
              onClick={() => setSearchOpen(true)}
              className="studio-ghost grid size-[36px] cursor-pointer place-items-center rounded-full text-muted"
            >
              <MagnifyingGlassIcon size={16} />
            </button>
          )}

          <button
            type="button"
            onClick={() => setSort((prev) => (prev === 'recent' ? 'name' : 'recent'))}
            aria-label={p.sort.label}
            title={sort === 'recent' ? p.sort.recent : p.sort.name}
            className="studio-ghost grid size-[36px] cursor-pointer place-items-center rounded-full text-muted"
          >
            <ArrowsVerticalIcon size={16} aria-hidden />
          </button>

          {canEdit && (
            <button
              type="button"
              data-testid="new-project-button"
              onClick={() => setDialogOpen(true)}
              className="studio-btn ms-[4px] inline-flex h-[36px] cursor-pointer items-center gap-[6px] rounded-full border-[1.5px] border-text bg-bg ps-[12px] pe-[14px] text-[13px] font-semibold whitespace-nowrap text-text"
            >
              <PlusIcon size={16} aria-hidden />
              <span>{p.newProject}</span>
            </button>
          )}
        </div>
      </div>

      {/* Active / Archived tabs */}
      <div role="tablist" aria-label={p.title} className="flex items-center gap-[3px]">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'active'}
          onClick={() => setTab('active')}
          className={cn(
            'studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[12px] text-[13px] font-medium',
            tab === 'active' ? 'bg-surface text-text' : 'text-muted',
          )}
        >
          <span>{p.tabs.active}</span>
          <span className="font-mono text-[11px] text-muted tabular-nums">{activeList.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'archived'}
          onClick={() => setTab('archived')}
          className={cn(
            'studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[12px] text-[13px] font-medium',
            tab === 'archived' ? 'bg-surface text-text' : 'text-muted',
          )}
        >
          <span>{p.tabs.archived}</span>
          <span className="font-mono text-[11px] text-muted tabular-nums">{initialArchived.length}</span>
        </button>
      </div>

      {/* Project cards grid */}
      {visible.length === 0 && (trimmedQuery || tab === 'archived' || !canEdit) ? (
        <EmptyState
          pose={trimmedQuery ? 'shrug' : 'create'}
          size={96}
          title={trimmedQuery ? p.emptySearch.title : tab === 'archived' ? p.emptyArchived.title : p.emptyActive.title}
          line={
            trimmedQuery ? p.emptySearch.line : tab === 'archived' ? p.emptyArchived.line : p.emptyActive.reviewerLine
          }
        />
      ) : (
        <ul
          data-testid="projects-grid"
          className="grid grid-cols-1 gap-x-[16px] gap-y-[20px] sm:grid-cols-2 lg:grid-cols-3"
        >
          {visible.map((project, idx) => {
            const sections = project.boardId ? (sectionCounts[project.boardId] ?? 0) : 0
            const eyebrow = !project.boardId
              ? p.eyebrow.noBoard
              : sections > 0
                ? format(p.eyebrow.boardSections, {
                    sections: counted(locale, p.sectionCount, sections),
                  })
                : p.eyebrow.board
            const highlight =
              idx === 0 && tab === 'active' && project.boardId !== null && project.previewAssetIds.length > 0
            return (
              <li key={project.id} data-testid={`project-card-${project.id}`}>
                <Link
                  href={projectPath(workspaceId, brandId, project.id)}
                  className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span
                    className={cn(
                      'truncate px-[2px] text-[12px] transition-colors',
                      highlight ? 'font-semibold text-accent-text' : 'text-muted group-hover:text-accent-text',
                    )}
                  >
                    {eyebrow}
                  </span>
                  <BoardCollage
                    workspaceId={workspaceId}
                    brandId={brandId}
                    assetIds={project.previewAssetIds}
                    hasBoard={project.boardId !== null}
                    emptyLabel={project.boardId ? p.emptyBoardLine : p.noBoardLine}
                    aspectClass="h-[210px]"
                    className={cn('studio-card-box', highlight && 'border-[1.5px] border-accent')}
                  />
                  <div className="flex min-w-0 flex-col px-[2px] leading-[1.3]">
                    <span className="truncate text-[13.5px] font-medium text-text">{project.name}</span>
                    <span className="truncate text-[12px] text-muted">
                      {format(p.cardMeta, {
                        designs: designCount(locale, t, project.designCount),
                        when: formatRelativeTime(locale, project.updatedAt),
                      })}
                    </span>
                  </div>
                </Link>
              </li>
            )
          })}

          {tab === 'active' && canEdit && !trimmedQuery && (
            <li>
              <button
                type="button"
                onClick={() => setDialogOpen(true)}
                data-testid="new-project-card"
                className="studio-card group flex w-full cursor-pointer flex-col gap-[6px] text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              >
                <span className="px-[2px] text-[12px] text-muted">{p.newCardEyebrow}</span>
                <div className="studio-card-box flex h-[210px] w-full flex-col items-center justify-center gap-[8px] rounded-[12px] border border-dashed border-line-strong bg-bg px-6 text-center text-text">
                  <span className="grid size-[40px] place-items-center rounded-full border border-text text-text">
                    <PlusIcon size={18} aria-hidden />
                  </span>
                  <span className="text-[13.5px] font-semibold text-text">{p.newProject}</span>
                  <span className="text-[12px] text-muted">{p.newCardLine}</span>
                </div>
              </button>
            </li>
          )}
        </ul>
      )}

      {/* Drafts shelf */}
      {totalDrafts > 0 && (
        <section aria-labelledby="projects-drafts-heading" className="mt-[16px] flex flex-col gap-[14px]">
          <div className="flex flex-wrap items-baseline gap-[12px]">
            <h2 id="projects-drafts-heading" className="text-[20px] font-medium tracking-[-0.02em] text-text">
              {p.drafts.title}
            </h2>
            <span className="text-[13px] text-muted">{p.drafts.subtitle}</span>
          </div>

          <ul className="grid grid-cols-2 gap-x-[16px] gap-y-[20px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {draftDesigns.map((design) => {
              const eyebrow = shapeLabel(design.cover)
              return (
                <li key={`design-${design.id}`}>
                  <Link
                    href={brandPath(workspaceId, brandId, 'designs', design.id)}
                    prefetch={false}
                    className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    <span className="truncate px-[2px] text-[12px] text-muted">{eyebrow ?? t.library.designs}</span>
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
                        {format(p.drafts.designMeta, {
                          when: formatRelativeTime(locale, design.updatedAt),
                        })}
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}

            {draftBoards.map((board) => (
              <li key={`board-${board.id}`}>
                <Link
                  href={boardPath(workspaceId, brandId, board.id)}
                  className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="truncate px-[2px] text-[12px] text-muted">{p.eyebrow.board}</span>
                  <BoardCollage
                    workspaceId={workspaceId}
                    brandId={brandId}
                    assetIds={board.previewAssetIds}
                    hasBoard
                    emptyLabel={p.emptyBoardLine}
                    aspectClass="aspect-square"
                    className="studio-card-box p-[8px]"
                  />
                  <div className="flex min-w-0 flex-col px-[2px] leading-[1.3]">
                    <span className="truncate text-[14px] font-medium text-text">{board.name}</span>
                    <span className="truncate text-[13px] text-muted">
                      {format(p.drafts.boardMeta, {
                        when: formatRelativeTime(locale, board.updatedAt),
                      })}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NewProjectDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        workspaceId={workspaceId}
        brandId={brandId}
        onCreated={(created) => setActiveList((prev) => [created, ...prev])}
      />
    </div>
  )
}
