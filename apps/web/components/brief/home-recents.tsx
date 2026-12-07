'use client'

// Recents on Home (`mocks/02-home`): the brand's latest designs and boards in six columns, filtered by
// the All, Designs, Boards and Drafts tabs, searched by name and sorted newest first or by name. Each
// shows its size or kind over its picture (a board as a 2×2 of its pictures), its name, and when.
import Link from 'next/link'
import { useMemo, useState } from 'react'

import { type BoardSummary, type DesignCover, type DesignSummary, shapeOf } from '@dazbee/schema'

import { SortMenu } from '@/components/library/pick-menu.tsx'
import { BoardCollage } from '@/components/projects/board-collage.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { Field } from '@/components/ui/field.tsx'
import { MagnifyingGlassIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Pill } from '@/components/ui/pill.tsx'
import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import { studioFormatOf } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'
import { tileOf } from '@/lib/tile.ts'

export type HomeRecentEntry =
  { kind: 'design'; item: DesignSummary; cover: DesignCover | null } | { kind: 'board'; item: BoardSummary }

type RecentsTab = 'all' | 'designs' | 'boards' | 'drafts'

const TABS = ['all', 'designs', 'boards', 'drafts'] as const

const HANDLES = ['-start-1.25 -top-1.25', '-end-1.25 -top-1.25', '-start-1.25 -bottom-1.25', '-end-1.25 -bottom-1.25']

/** A card's picture frame: square, crisp 6px radius, cobalt border + handles on hover/focus. */
const CARD_BOX =
  'relative block aspect-square rounded-md border border-surface bg-surface transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:border-accent group-focus-visible:border-accent'
const CARD = 'group flex min-w-0 flex-col gap-1.5 rounded-md focus-visible:outline-none'

/** What a design's card says over its picture: its Home size and dimensions, or its shape's. */
function designEyebrow(t: Messages, cover: DesignCover | null): string {
  if (!cover) return t.library.designs
  const formatId = studioFormatOf(cover.width, cover.height)
  if (formatId)
    return format(t.home.studio.sizeLabel, {
      name: t.home.studio.formats[formatId],
      dims: `${cover.width}×${cover.height}`,
    })
  const shape = shapeOf(cover.width, cover.height)
  const key = shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
  return format(t.projects.hub.designSize, { shape: t.library.shapes[key], w: cover.width, h: cover.height })
}

export function HomeRecents({
  workspaceId,
  brandId,
  items,
}: {
  workspaceId: string
  brandId: string
  items: HomeRecentEntry[]
}) {
  const t = useMessages()
  const locale = useLocale()
  const r = t.home.studio.recents

  const [tab, setTab] = useState<RecentsTab>('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sort, setSort] = useState<'recent' | 'name'>('recent')

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = items.filter((entry) => {
      if (tab === 'designs' && entry.kind !== 'design') return false
      if (tab === 'boards' && entry.kind !== 'board') return false
      if (tab === 'drafts' && entry.item.projectId) return false
      return !q || entry.item.name.toLowerCase().includes(q)
    })
    return matches.sort((a, b) =>
      sort === 'name'
        ? a.item.name.localeCompare(b.item.name, locale)
        : Date.parse(b.item.updatedAt) - Date.parse(a.item.updatedAt),
    )
  }, [items, tab, query, sort, locale])

  return (
    <section aria-labelledby="home-recents-heading" className="mt-10 flex w-full flex-col gap-3.5 lg:mt-21">
      <div className="flex flex-wrap items-center gap-1">
        <h2 id="home-recents-heading" className="me-2 text-[1.25rem] font-medium tracking-[-0.02em]">
          {r.title}
        </h2>
        <div role="group" aria-label={r.title} className="flex flex-wrap items-center gap-1">
          {TABS.map((choice) => (
            <Pill key={choice} on={tab === choice} onClick={() => setTab(choice)}>
              {r[choice]}
            </Pill>
          ))}
        </div>
        <span className="flex-1" />
        {searchOpen ? (
          <div className="relative flex items-center">
            <MagnifyingGlassIcon className="pointer-events-none absolute inset-s-3 size-3.5 text-muted" aria-hidden />
            <Field
              id="home-recents-search"
              name="home-recents-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={r.searchPlaceholder}
              aria-label={r.searchAria}
              autoFocus
              className="h-9 w-48 rounded-full ps-8 pe-8 text-ctl-sm"
            />
            <button
              type="button"
              aria-label={t.projects.dialog.close}
              onClick={() => {
                setQuery('')
                setSearchOpen(false)
              }}
              className={cn(
                'absolute inset-e-2 grid size-5 cursor-pointer place-items-center rounded-full text-muted hovered:text-text',
                FOCUS_RING,
              )}
            >
              <XIcon className="size-3" aria-hidden />
            </button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={r.searchAria}
            className="size-11"
            onClick={() => setSearchOpen(true)}
          >
            <MagnifyingGlassIcon className="size-4.5" aria-hidden />
          </Button>
        )}
        <SortMenu
          label={t.projects.sort.label}
          picked={sort}
          orders={[
            { value: 'recent', label: t.projects.sort.recent },
            { value: 'name', label: t.projects.sort.name },
          ]}
          onPick={(value) => setSort(value === 'name' ? 'name' : 'recent')}
        />
      </div>

      {shown.length === 0 ? (
        query.trim() ? (
          <NoMatch query={query.trim()} />
        ) : (
          <EmptyState art="pictures" title={r.emptyFilter} line={r.emptyFilterLine} />
        )
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {shown.map((entry) => (
            <li key={`${entry.kind}-${entry.item.id}`}>
              {entry.kind === 'board' ? (
                <Link href={boardPath(workspaceId, brandId, entry.item.id)} className={CARD}>
                  <Eyebrow>{t.projects.eyebrow.board}</Eyebrow>
                  <span className={CARD_BOX}>
                    <span className="absolute inset-0 overflow-hidden rounded-[0.3125rem]">
                      <BoardCollage
                        workspaceId={workspaceId}
                        brandId={brandId}
                        assetIds={entry.item.previewAssetIds}
                        emptyLabel={t.projects.emptyBoardLine}
                        aspectClass="size-full border-0 rounded-none"
                        className="p-2"
                      />
                    </span>
                    <CardHandles />
                  </span>
                  <Caption
                    name={entry.item.name}
                    meta={format(r.boardMeta, { when: formatRelativeTime(locale, entry.item.updatedAt) })}
                  />
                </Link>
              ) : (
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', entry.item.id)}
                  prefetch={false}
                  className={CARD}
                >
                  <Eyebrow>{designEyebrow(t, entry.cover)}</Eyebrow>
                  <span className={CARD_BOX}>
                    <span className="absolute inset-0 overflow-hidden rounded-[0.3125rem]">
                      {entry.cover ? (
                        <img
                          src={designPictureSrc(workspaceId, brandId, entry.item, entry.cover)}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden
                          className="grid size-full place-items-center font-display text-2xl font-bold text-on-accent"
                          style={{ background: tileOf(entry.item.id) }}
                        >
                          {entry.item.name.trim().charAt(0).toUpperCase()}
                        </span>
                      )}
                    </span>
                    <CardHandles />
                  </span>
                  <Caption
                    name={entry.item.name}
                    meta={format(entry.item.projectId ? r.designMeta : r.draftDesignMeta, {
                      when: formatRelativeTime(locale, entry.item.updatedAt),
                    })}
                  />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CardHandles() {
  return HANDLES.map((place) => (
    <span
      key={place}
      aria-hidden
      className={`absolute ${place} z-10 size-2 border-[1.5px] border-accent bg-bg opacity-0 transition-opacity duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:opacity-100 group-focus-visible:opacity-100`}
    />
  ))
}

/** The size or kind over a card's picture. */
function Eyebrow({ children }: { children: string }) {
  return <span className="truncate px-0.5 text-label text-muted">{children}</span>
}

/** A card's name and when it last changed, under its picture. */
function Caption({ name, meta }: { name: string; meta: string }) {
  return (
    <span className="flex min-w-0 flex-col px-0.5 leading-[1.3]">
      <span className="truncate font-medium">{name}</span>
      <span className="truncate text-ctl-sm text-muted">{meta}</span>
    </span>
  )
}
