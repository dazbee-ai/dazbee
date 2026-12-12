'use client'

// The project page's designs (`mocks/03-projects` project): Designs with All and a filter for each
// kind of size the project holds (Social, Story, Ad, Banner), search, sort and New design; the
// designs six across, each labelled with its kind and size; with none yet, a centred empty state.
import { useMemo, useState, useTransition } from 'react'

import type { DesignCover, DesignSummary } from '@dazbee/schema'

import { createProjectDesignAction } from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { SortMenu } from '@/components/library/pick-menu.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { Field } from '@/components/ui/field.tsx'
import { MagnifyingGlassIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { SECTION_TITLE } from '@/components/ui/looks.ts'
import { Pill } from '@/components/ui/pill.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { kindsIn, type SizeKind, sizeKindOf } from './project-cards.ts'
import { DesignPicture, ProjectTile } from './project-tile.tsx'

export interface ProjectDesignCard extends DesignSummary {
  cover: DesignCover | null
}

/** The grey label over a design's card: its kind of size and its cover frame's size, as "Ad 1080×1080". */
function useSizeLabel() {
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

export function ProjectDesignsSection({
  workspaceId,
  brandId,
  projectId,
  designs,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  projectId: string
  designs: ProjectDesignCard[]
  canEdit: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const h = p.hub
  const sizeLabel = useSizeLabel()

  const [kind, setKind] = useState<SizeKind | null>(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sort, setSort] = useState<'recent' | 'name'>('recent')
  const [creating, startCreate] = useTransition()

  const kinds = useMemo(() => kindsIn(designs.map((design) => design.cover)), [designs])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const found = designs.filter(
      (design) =>
        (!kind || (design.cover && sizeKindOf(design.cover.width, design.cover.height) === kind)) &&
        (!q || design.name.toLowerCase().includes(q)),
    )
    return [...found].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name, locale) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    )
  }, [designs, kind, query, sort, locale])

  const closeSearch = () => {
    setQuery('')
    setSearchOpen(false)
  }

  const newDesign = canEdit && (
    <Button
      variant="primary"
      size="lg"
      disabled={creating}
      data-testid="project-new-design-button"
      onClick={() => startCreate(() => createProjectDesignAction(workspaceId, brandId, projectId, t.library.untitled))}
      className="ps-3.5"
    >
      <PlusIcon aria-hidden className="size-4" />
      {creating ? h.creatingDesign : h.newDesign}
    </Button>
  )

  return (
    <section aria-labelledby="project-designs-heading" className="mt-10 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-1">
          <h2 id="project-designs-heading" className={cn(SECTION_TITLE, 'me-2')}>
            {h.designs}
          </h2>
          {designs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <Pill on={kind === null} onClick={() => setKind(null)}>
                {t.library.scopes.all}
                <span className="font-mono text-label text-muted tabular-nums">{designs.length}</span>
              </Pill>
              {kinds.map((key) => (
                <Pill key={key} on={kind === key} onClick={() => setKind(key)}>
                  {h.kinds[key]}
                </Pill>
              ))}
            </div>
          )}
          <div className="flex-1" />
          {designs.length > 0 &&
            (searchOpen ? (
              <div className="relative flex items-center">
                <MagnifyingGlassIcon
                  aria-hidden
                  className="pointer-events-none absolute inset-s-3.5 size-4 text-muted"
                />
                <Field
                  name="project-designs-search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') closeSearch()
                  }}
                  placeholder={p.searchDesignsPlaceholder}
                  aria-label={p.searchDesignsAria}
                  autoFocus
                  className="w-56 rounded-full ps-10 pe-10 text-ctl-sm"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={p.clearSearch}
                  onClick={closeSearch}
                  className="absolute inset-e-1.5 size-8 px-0"
                >
                  <XIcon aria-hidden className="size-3.5" />
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label={p.searchDesignsAria}
                onClick={() => setSearchOpen(true)}
                className="size-11"
              >
                <MagnifyingGlassIcon aria-hidden className="size-4.5" />
              </Button>
            ))}
          {designs.length > 0 && (
            <SortMenu
              label={p.sort.label}
              picked={sort}
              orders={[
                { value: 'recent', label: p.sort.recent },
                { value: 'name', label: p.sort.name },
              ]}
              onPick={(value) => setSort(value === 'name' ? 'name' : 'recent')}
            />
          )}
          {newDesign && <span className="ms-1">{newDesign}</span>}
        </div>

        {designs.length === 0 ? (
          <EmptyState
            art="cards"
            title={h.noDesigns}
            line={canEdit ? h.noDesignsLine : h.reviewerNoDesignsLine}
            artClassName="h-72 w-111 max-w-full"
            className="px-4 pt-8 pb-4 [&_h2]:mt-5 [&_h2]:text-heading-lg [&_p]:max-w-115 [&_p]:text-ctl"
          />
        ) : shown.length === 0 ? (
          <EmptyState art="find" title={h.noKind.title} line={h.noKind.line} />
        ) : (
          <ul className="grid grid-cols-3 gap-x-4 gap-y-5 md:grid-cols-4 lg:grid-cols-6">
            {shown.map((design) => (
              <li key={design.id}>
                <ProjectTile
                  href={brandPath(workspaceId, brandId, 'designs', design.id)}
                  eyebrow={sizeLabel(design.cover) ?? t.library.designs}
                  name={design.name}
                  meta={format(h.designMeta, { when: formatRelativeTime(locale, design.updatedAt) })}
                  testId={`project-design-${design.id}`}
                >
                  <DesignPicture
                    workspaceId={workspaceId}
                    brandId={brandId}
                    design={design}
                    draftAssetId={design.cover?.draftAssetId}
                  />
                </ProjectTile>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
