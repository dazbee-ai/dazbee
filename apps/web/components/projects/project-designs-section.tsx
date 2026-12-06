'use client'

// The project page's designs (`mocks/03-projects` project): Designs with All and a filter for each
// kind of size the project holds (Social, Story, Ad, Banner), search, sort and New design; the
// designs six across, each labelled with its kind and size; with none yet, a dashed card with the
// picture-cards drawing. Below, the brand's drafts that can be moved in.
import { useMemo, useState, useTransition } from 'react'

import type { DesignCover, DesignSummary } from '@dazbee/schema'

import { createProjectDesignAction } from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { Field } from '@/components/ui/field.tsx'
import { ArrowsVerticalIcon, FolderIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { Pill } from '@/components/ui/pill.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { useSizeLabel } from './drafts-shelf.tsx'
import { kindsIn, type SizeKind, sizeKindOf } from './project-cards.ts'
import { DesignPicture, ProjectTile } from './project-tile.tsx'

export interface ProjectDesignCard extends DesignSummary {
  cover: DesignCover | null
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
      variant={designs.length === 0 ? 'outline' : 'secondary'}
      size="lg"
      disabled={creating}
      data-testid="project-new-design-button"
      onClick={() => startCreate(() => createProjectDesignAction(workspaceId, brandId, projectId, t.library.untitled))}
      className="ps-3.5 pe-3 text-ctl-sm"
    >
      <PlusIcon aria-hidden className="size-4" />
      {creating ? h.creatingDesign : h.newDesign}
    </Button>
  )

  return (
    <>
      <section aria-labelledby="project-designs-heading" className="mt-10 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-1">
          <h2 id="project-designs-heading" className="me-2 text-xl font-medium tracking-[-0.02em] text-text">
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
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${p.sort.label}: ${sort === 'recent' ? p.sort.recent : p.sort.name}`}
              title={sort === 'recent' ? p.sort.recent : p.sort.name}
              onClick={() => setSort((prev) => (prev === 'recent' ? 'name' : 'recent'))}
              className="size-11"
            >
              <ArrowsVerticalIcon aria-hidden className="size-4.5" />
            </Button>
          )}
          {newDesign && <span className="ms-1">{newDesign}</span>}
        </div>

        {designs.length === 0 ? (
          <EmptyState
            row
            art="designs"
            title={h.noDesigns}
            line={canEdit ? h.noDesignsLine : h.reviewerNoDesignsLine}
            className="rounded-[1.25rem] border border-dashed border-line-strong bg-bg px-6.5 py-4.5 [&_h2]:text-ctl-lg"
          />
        ) : shown.length === 0 ? (
          <EmptyState art="find" title={h.noKind.title} line={h.noKind.line} />
        ) : (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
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

      {canEdit && drafts.length > 0 && (
        <section aria-labelledby="move-drafts-heading" className="mt-10 flex flex-col gap-3.5">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 id="move-drafts-heading" className="text-xl font-medium tracking-[-0.02em] text-text">
              {p.drafts.moveTitle}
            </h2>
            <span className="text-ctl-sm text-muted">{p.drafts.moveSubtitle}</span>
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex flex-col gap-2">
                <ProjectTile
                  href={brandPath(workspaceId, brandId, 'designs', draft.id)}
                  eyebrow={sizeLabel(draft.cover) ?? t.library.designs}
                  name={draft.name}
                  meta={format(p.drafts.designMeta, { when: formatRelativeTime(locale, draft.updatedAt) })}
                >
                  <DesignPicture
                    workspaceId={workspaceId}
                    brandId={brandId}
                    design={draft}
                    draftAssetId={draft.cover?.draftAssetId}
                  />
                </ProjectTile>
                <Button
                  variant="outline"
                  size="md"
                  disabled={movingId === draft.id}
                  data-testid={`move-draft-${draft.id}`}
                  onClick={() => onMoveDraftIn(draft)}
                  className="w-full"
                >
                  <FolderIcon aria-hidden className="size-3.5" />
                  {movingId === draft.id ? p.drafts.moving : p.drafts.moveIn}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
