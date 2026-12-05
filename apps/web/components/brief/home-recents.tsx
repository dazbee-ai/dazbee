'use client'

// Unified Recents grid on Studio Home (`mocks/01-home`): `All / Designs / Boards / Drafts` tabs,
// search, sort, "See all designs" link to `/designs`, 6-col responsive grid with 2×2 Board
// collages and Design covers, plus the 3 empty-brand starting-point cards when nothing exists yet.
import Link from 'next/link'
import { useMemo, useState } from 'react'

import { type BoardSummary, type DesignCover, type DesignSummary, shapeOf } from '@dazbee/schema'

import { BoardCollage } from '@/components/projects/board-collage.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import {
  ArrowsVerticalIcon,
  CaretRightIcon,
  FolderIcon,
  MagnifyingGlassIcon,
  PageIcon,
  PaletteIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'
import { tileOf } from '@/lib/tile.ts'

export type HomeRecentEntry =
  { kind: 'design'; item: DesignSummary; cover: DesignCover | null } | { kind: 'board'; item: BoardSummary }

type RecentsTab = 'all' | 'designs' | 'boards' | 'drafts'

export function HomeRecents({
  workspaceId,
  brandId,
  brandName,
  items,
  onStartProject,
  onFocusDraftPrompt,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  items: HomeRecentEntry[]
  onStartProject: () => void
  onFocusDraftPrompt: () => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const r = t.home.studio.recents
  const e = t.home.studio.emptyCards

  const [tab, setTab] = useState<RecentsTab>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sort, setSort] = useState<'recent' | 'name'>('recent')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = items.filter((entry) => {
      if (tab === 'designs' && entry.kind !== 'design') return false
      if (tab === 'boards' && entry.kind !== 'board') return false
      if (tab === 'drafts') {
        const isDraft = entry.item.projectId === null || entry.item.projectId === undefined
        if (!isDraft) return false
      }
      if (q && !entry.item.name.toLowerCase().includes(q)) return false
      return true
    })
    return [...matches].sort((a, b) =>
      sort === 'name'
        ? a.item.name.localeCompare(b.item.name, locale)
        : Date.parse(b.item.updatedAt) - Date.parse(a.item.updatedAt),
    )
  }, [items, tab, query, sort, locale])

  const designEyebrow = (cover: DesignCover | null) => {
    if (!cover) return t.library.designs
    const shape = shapeOf(cover.width, cover.height)
    const key = shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
    return format(t.projects.hub.designSize, {
      shape: t.library.shapes[key],
      w: cover.width,
      h: cover.height,
    })
  }

  // Empty brand state: 3 starting-point cards matching `home-empty-light.png`
  if (items.length === 0) {
    return (
      <section
        aria-labelledby="home-recents-heading"
        className="mx-auto mt-[36px] w-full max-w-[1040px] 2xl:max-w-[1280px]"
      >
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="home-recents-heading" className="text-[18px] font-medium tracking-[-0.02em] text-text">
            {r.title}
          </h2>
          <span className="text-[12.5px] text-muted">{format(r.emptyLead, { brand: brandName })}</span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-3">
          <Link
            href={brandPath(workspaceId, brandId, 'kit')}
            className="group flex flex-col gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <span className="font-mono text-caption text-muted">{e.eyebrow}</span>
            <div className="flex flex-1 flex-col gap-3 rounded-[14px] border border-dashed border-line-strong bg-surface/40 p-5 transition-colors group-hover:border-accent">
              <span className="grid size-9 place-items-center rounded-full border border-line bg-bg text-muted group-hover:border-accent group-hover:text-accent-text">
                <PaletteIcon size={16} aria-hidden />
              </span>
              <div className="flex flex-col gap-1">
                <span className="text-label font-semibold text-text">{e.kitTitle}</span>
                <span className="text-small leading-relaxed text-muted">{e.kitLine}</span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 pt-0.5 text-small font-semibold text-text group-hover:text-accent-text">
              <span>{e.kitAction}</span>
              <CaretRightIcon size={12} weight="bold" aria-hidden className="rtl:-scale-x-100" />
            </span>
          </Link>

          <button
            type="button"
            onClick={onStartProject}
            className="group flex cursor-pointer flex-col gap-2 text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <span className="font-mono text-caption text-muted">{e.eyebrow}</span>
            <div className="flex flex-1 flex-col gap-3 rounded-[14px] border border-dashed border-line-strong bg-surface/40 p-5 transition-colors group-hover:border-accent">
              <span className="grid size-9 place-items-center rounded-full border border-line bg-bg text-muted group-hover:border-accent group-hover:text-accent-text">
                <FolderIcon size={16} aria-hidden />
              </span>
              <div className="flex flex-col gap-1">
                <span className="text-label font-semibold text-text">{e.projectTitle}</span>
                <span className="text-small leading-relaxed text-muted">{e.projectLine}</span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 pt-0.5 text-small font-semibold text-text group-hover:text-accent-text">
              <span>{e.projectAction}</span>
              <CaretRightIcon size={12} weight="bold" aria-hidden className="rtl:-scale-x-100" />
            </span>
          </button>

          <button
            type="button"
            onClick={onFocusDraftPrompt}
            className="group flex cursor-pointer flex-col gap-2 text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <span className="font-mono text-caption text-muted">{e.eyebrow}</span>
            <div className="flex flex-1 flex-col gap-3 rounded-[14px] border border-dashed border-line-strong bg-surface/40 p-5 transition-colors group-hover:border-accent">
              <span className="grid size-9 place-items-center rounded-full border border-line bg-bg text-muted group-hover:border-accent group-hover:text-accent-text">
                <PageIcon size={16} aria-hidden />
              </span>
              <div className="flex flex-col gap-1">
                <span className="text-label font-semibold text-text">{e.draftTitle}</span>
                <span className="text-small leading-relaxed text-muted">{e.draftLine}</span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 pt-0.5 text-small font-semibold text-text group-hover:text-accent-text">
              <span>{e.draftAction}</span>
              <CaretRightIcon size={12} weight="bold" aria-hidden className="rtl:-scale-x-100" />
            </span>
          </button>
        </div>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="home-recents-heading"
      className="mx-auto mt-[36px] flex w-full max-w-[1040px] flex-col gap-[12px] 2xl:max-w-[1280px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-[3px]">
          <h2 id="home-recents-heading" className="me-[8px] text-[18px] font-medium tracking-[-0.02em] text-text">
            {r.title}
          </h2>
          <div role="tablist" aria-label={r.title} className="flex flex-wrap items-center gap-[3px]">
            {(['all', 'designs', 'boards', 'drafts'] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                role="tab"
                aria-selected={tab === choice}
                onClick={() => setTab(choice)}
                className={cn(
                  'studio-ghost inline-flex h-[32px] cursor-pointer items-center rounded-full px-[12px] text-[13px] font-medium',
                  tab === choice ? 'bg-surface text-text' : 'text-muted',
                )}
              >
                {r[choice]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Link
            href={brandPath(workspaceId, brandId, 'designs')}
            data-testid="see-all-designs-link"
            className="studio-ghost inline-flex h-[32px] items-center gap-1 rounded-full px-[12px] text-[12.5px] font-medium text-muted"
          >
            <span>{r.seeAllDesigns}</span>
            <CaretRightIcon size={11} weight="bold" aria-hidden className="rtl:-scale-x-100" />
          </Link>

          {searchOpen ? (
            <div className="relative flex items-center">
              <MagnifyingGlassIcon
                size={14}
                aria-hidden
                className="pointer-events-none absolute inset-s-3 text-muted"
              />
              <input
                id="home-recents-search"
                name="home-recents-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={r.searchPlaceholder}
                aria-label={r.searchAria}
                autoFocus
                className="h-[34px] w-44 rounded-full border border-line-strong bg-surface ps-8 pe-7 text-[12.5px] text-text placeholder:text-subtle focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                aria-label={t.projects.dialog.close}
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
              aria-label={r.searchAria}
              onClick={() => setSearchOpen(true)}
              className="studio-ghost grid size-[36px] cursor-pointer place-items-center rounded-full text-muted"
            >
              <MagnifyingGlassIcon size={16} />
            </button>
          )}

          <button
            type="button"
            aria-label={t.projects.sort.label}
            onClick={() => setSort((prev) => (prev === 'recent' ? 'name' : 'recent'))}
            className="studio-ghost grid size-[36px] cursor-pointer place-items-center rounded-full text-muted"
          >
            <ArrowsVerticalIcon size={16} />
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-4">
          <EmptyState pose="shrug" size={84} title={r.emptyFilter} line={r.emptyFilterLine} />
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-x-[16px] gap-y-[20px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {filtered.map((entry) => {
            if (entry.kind === 'board') {
              const board = entry.item
              return (
                <li key={`board-${board.id}`}>
                  <Link
                    href={boardPath(workspaceId, brandId, board.id)}
                    className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    <span className="truncate px-[2px] text-[11px] text-muted">{t.projects.eyebrow.board}</span>
                    <BoardCollage
                      workspaceId={workspaceId}
                      brandId={brandId}
                      assetIds={board.previewAssetIds}
                      hasBoard
                      emptyLabel={t.projects.emptyBoardLine}
                      aspectClass="aspect-square"
                      className="studio-card-box p-[7px]"
                    />
                    <div className="flex min-w-0 flex-col px-[2px] leading-[1.3]">
                      <span className="truncate text-[13px] font-medium text-text">{board.name}</span>
                      <span className="truncate text-[12px] text-muted">
                        {format(r.boardMeta, {
                          when: formatRelativeTime(locale, board.updatedAt),
                        })}
                      </span>
                    </div>
                  </Link>
                </li>
              )
            }

            const { item: design, cover } = entry
            const isDraft = !design.projectId
            return (
              <li key={`design-${design.id}`}>
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', design.id)}
                  prefetch={false}
                  className="studio-card group flex min-w-0 flex-col gap-[6px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="truncate px-[2px] text-[11px] text-muted">{designEyebrow(cover)}</span>
                  <div className="studio-card-box relative aspect-square overflow-hidden rounded-[12px] border border-line bg-surface">
                    {cover ? (
                      <img
                        src={designPictureSrc(workspaceId, brandId, design, cover)}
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
                        <span className="font-display text-2xl font-bold text-white/90">
                          {design.name.trim().charAt(0).toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col px-[2px] leading-[1.3]">
                    <span className="truncate text-[13px] font-medium text-text">{design.name}</span>
                    <span className="truncate text-[12px] text-muted">
                      {format(isDraft ? r.draftDesignMeta : r.designMeta, {
                        when: formatRelativeTime(locale, design.updatedAt),
                      })}
                    </span>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
