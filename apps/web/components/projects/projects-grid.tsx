'use client'

// Projects overview (mock `02-projects`): Active / Archived tabs, search and sort controls,
// a 3-column grid of Project cards with 2×2 Board collages (or a dashed "No board yet" frame),
// a "+ New project" card and button for editors, and a Drafts shelf below.
import Link from 'next/link'
import { useMemo, useState } from 'react'

import {
  type BoardSummary,
  type DesignCover,
  type DesignSummary,
  type ProjectSummary,
  shapeOf,
} from '@dazbee/schema'

import { EmptyState } from '@/components/ui/empty-state.tsx'
import {
  ArrowsVerticalIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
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
          (item) =>
            item.name.toLowerCase().includes(trimmedQuery) ||
            item.brief.toLowerCase().includes(trimmedQuery),
        )
      : list
    return [...filtered].sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, locale)
        : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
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
    <div className="flex flex-col gap-8">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-text">
            {p.title}
          </h1>
          <span className="font-mono text-caption text-muted tabular-nums">
            {format(p.summaryLine, {
              projects: counted(locale, p.projectCount, activeList.length),
              drafts: counted(locale, p.draftCount, totalDrafts),
            })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                className="h-9 w-52 rounded-full border border-line-strong bg-surface ps-8 pe-8 text-small text-text placeholder:text-subtle focus:border-accent focus:outline-none"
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
              className="grid size-9 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
            >
              <MagnifyingGlassIcon size={16} />
            </button>
          )}

          <button
            type="button"
            onClick={() => setSort((prev) => (prev === 'recent' ? 'name' : 'recent'))}
            aria-label={p.sort.label}
            title={sort === 'recent' ? p.sort.recent : p.sort.name}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-small text-muted transition-colors hover:bg-hover hover:text-text"
          >
            <ArrowsVerticalIcon size={15} aria-hidden />
            <span className="hidden sm:inline">
              {sort === 'recent' ? p.sort.recent : p.sort.name}
            </span>
          </button>

          {canEdit && (
            <button
              type="button"
              data-testid="new-project-button"
              onClick={() => setDialogOpen(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-bg px-4 text-small font-medium text-text transition-colors hover:border-text hover:bg-hover"
            >
              <PlusIcon size={14} aria-hidden />
              <span>{p.newProject}</span>
            </button>
          )}
        </div>
      </div>

      {/* Active / Archived tabs */}
      <div role="tablist" aria-label={p.title} className="flex items-center gap-1.5">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'active'}
          onClick={() => setTab('active')}
          className={cn(
            'inline-flex h-8 cursor-pointer items-center gap-2 rounded-full px-3.5 text-small font-medium transition-colors',
            tab === 'active'
              ? 'bg-cur text-text'
              : 'text-muted hover:bg-hover hover:text-text',
          )}
        >
          <span>{p.tabs.active}</span>
          <span className="font-mono text-caption text-subtle tabular-nums">
            {activeList.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'archived'}
          onClick={() => setTab('archived')}
          className={cn(
            'inline-flex h-8 cursor-pointer items-center gap-2 rounded-full px-3.5 text-small font-medium transition-colors',
            tab === 'archived'
              ? 'bg-cur text-text'
              : 'text-muted hover:bg-hover hover:text-text',
          )}
        >
          <span>{p.tabs.archived}</span>
          <span className="font-mono text-caption text-subtle tabular-nums">
            {initialArchived.length}
          </span>
        </button>
      </div>

      {/* Project cards grid */}
      {visible.length === 0 && (trimmedQuery || tab === 'archived' || !canEdit) ? (
        <EmptyState
          pose={trimmedQuery ? 'shrug' : 'create'}
          size={96}
          title={
            trimmedQuery
              ? p.emptySearch.title
              : tab === 'archived'
                ? p.emptyArchived.title
                : p.emptyActive.title
          }
          line={
            trimmedQuery
              ? p.emptySearch.line
              : tab === 'archived'
                ? p.emptyArchived.line
                : p.emptyActive.reviewerLine
          }
        />
      ) : (
        <ul
          data-testid="projects-grid"
          className="grid grid-cols-1 gap-x-6 gap-y-7 sm:grid-cols-2 xl:grid-cols-3"
        >
          {visible.map((project) => {
            const sections = project.boardId ? (sectionCounts[project.boardId] ?? 0) : 0
            const eyebrow = !project.boardId
              ? p.eyebrow.noBoard
              : sections > 0
                ? format(p.eyebrow.boardSections, {
                    sections: counted(locale, p.sectionCount, sections),
                  })
                : p.eyebrow.board
            return (
              <li key={project.id} data-testid={`project-card-${project.id}`}>
                <Link
                  href={projectPath(workspaceId, brandId, project.id)}
                  className="group flex flex-col gap-2 rounded-[16px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="font-mono text-caption text-muted transition-colors group-hover:text-accent-text">
                    {eyebrow}
                  </span>
                  <BoardCollage
                    workspaceId={workspaceId}
                    brandId={brandId}
                    assetIds={project.previewAssetIds}
                    hasBoard={project.boardId !== null}
                    emptyLabel={project.boardId ? p.emptyBoardLine : p.noBoardLine}
                    className="group-hover:border-accent"
                  />
                  <div className="flex flex-col gap-0.5 pt-0.5">
                    <span className="truncate text-label font-semibold text-text">
                      {project.name}
                    </span>
                    <span className="truncate font-mono text-caption text-muted">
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
                className="group flex w-full cursor-pointer flex-col gap-2 text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              >
                <span className="font-mono text-caption text-muted transition-colors group-hover:text-accent-text">
                  {p.newCardEyebrow}
                </span>
                <div className="grid aspect-[1.28] w-full place-items-center rounded-[14px] border border-dashed border-line-strong bg-surface/40 px-6 text-center transition-colors group-hover:border-accent group-hover:bg-surface/70">
                  <div className="flex flex-col items-center gap-2">
                    <span className="grid size-10 place-items-center rounded-full border border-line-strong bg-bg text-text transition-colors group-hover:border-accent group-hover:text-accent-text">
                      <PlusIcon size={18} aria-hidden />
                    </span>
                    <span className="text-label font-semibold text-text">{p.newProject}</span>
                    <span className="text-small text-muted">{p.newCardLine}</span>
                  </div>
                </div>
              </button>
            </li>
          )}
        </ul>
      )}

      {/* Drafts shelf */}
      {totalDrafts > 0 && (
        <section aria-labelledby="projects-drafts-heading" className="flex flex-col gap-4 pt-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="projects-drafts-heading" className="text-[20px] font-semibold tracking-tight text-text">
              {p.drafts.title}
            </h2>
            <span className="text-small text-muted">{p.drafts.subtitle}</span>
          </div>

          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {draftDesigns.map((design) => {
              const eyebrow = shapeLabel(design.cover)
              return (
                <li key={`design-${design.id}`}>
                  <Link
                    href={brandPath(workspaceId, brandId, 'designs', design.id)}
                    prefetch={false}
                    className="group flex flex-col gap-2 rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    <span className="min-h-4 font-mono text-caption text-muted">
                      {eyebrow ?? t.library.designs}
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
                  className="group flex flex-col gap-2 rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="min-h-4 font-mono text-caption text-muted">
                    {p.eyebrow.board}
                  </span>
                  <BoardCollage
                    workspaceId={workspaceId}
                    brandId={brandId}
                    assetIds={board.previewAssetIds}
                    hasBoard
                    emptyLabel={p.emptyBoardLine}
                    aspectClass="aspect-square"
                    className="rounded-[12px] group-hover:border-accent"
                  />
                  <div className="flex flex-col gap-0.5">
                    <span className="truncate text-label font-semibold text-text">
                      {board.name}
                    </span>
                    <span className="truncate font-mono text-caption text-muted">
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
