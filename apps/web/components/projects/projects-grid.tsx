'use client'

// The Projects page (`mocks/03-projects`): the title with its counts, search, sort and New project;
// Active and Archived tabs; each project as a card of its latest designs in a 2×2 grid (or a drawing
// and No designs yet), with New project as the last card; the first-project card while there are
// none; and the Drafts under them.
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'

import type { BoardSummary, DesignSummary, ProjectSummary } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { EmptyArt } from '@/components/ui/empty-art.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { Field } from '@/components/ui/field.tsx'
import { ArrowsVerticalIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Pill } from '@/components/ui/pill.tsx'
import { projectPath, projectsPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { CollageGrid } from './board-collage.tsx'
import { type DraftDesignCard, DraftsShelf } from './drafts-shelf.tsx'
import { FirstProject } from './first-project.tsx'
import { NewProjectDialog } from './new-project-dialog.tsx'
import {
  askNewProject,
  type NewProjectAsk,
  projectsEmpty,
  visibleProjects,
  withoutNewProject,
} from './project-flows.ts'
import { DesignPicture, ProjectTile } from './project-tile.tsx'

export type { DraftDesignCard }

type Tab = 'active' | 'archived'
type SortKey = 'recent' | 'name'

export function ProjectsGrid({
  workspaceId,
  brandId,
  active,
  archived,
  projectDesigns,
  draftDesigns,
  draftBoards,
  canEdit,
  startNew = false,
}: {
  workspaceId: string
  brandId: string
  active: ProjectSummary[]
  archived: ProjectSummary[]
  /** Each project's latest designs, at most four, by project id. */
  projectDesigns: Readonly<Record<string, DesignSummary[]>>
  draftDesigns: DraftDesignCard[]
  draftBoards: BoardSummary[]
  canEdit: boolean
  /** Whether the page was opened to make a new project (`?new=1`, the sidebar's New project). */
  startNew?: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const router = useRouter()

  const [tab, setTab] = useState<Tab>('active')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [sort, setSort] = useState<SortKey>('recent')
  // The sidebar's New project, pressed again while this page is open, only changes `startNew`.
  const [ask, setAsk] = useState<NewProjectAsk>({ asked: startNew, open: startNew && canEdit })
  const nextAsk = askNewProject(ask, startNew, canEdit)
  if (nextAsk !== ask) setAsk(nextAsk)
  const dialogOpen = nextAsk.open
  const openDialog = () => setAsk((prev) => ({ ...prev, open: true }))

  const trimmedQuery = query.trim()
  const visible = useMemo(
    () => visibleProjects({ active, archived }, tab, query, sort, locale),
    [active, archived, tab, query, sort, locale],
  )

  const totalDrafts = draftDesigns.length + draftBoards.length
  const firstTime = active.length === 0 && archived.length === 0 && totalDrafts === 0
  const empty = projectsEmpty(tab, { active: active.length, archived: archived.length }, !!trimmedQuery, canEdit)
  const showFirst = visible.length === 0 && empty === 'first'
  const allArchived = empty === 'allArchived'

  const closeDialog = () => {
    setAsk((prev) => ({ ...prev, open: false }))
    if (startNew)
      router.replace(`${projectsPath(workspaceId, brandId)}${withoutNewProject(window.location.search)}`, {
        scroll: false,
      })
  }

  return (
    <div className="flex flex-col">
      <div className="flex min-h-11.5 flex-wrap items-center gap-4">
        <h1 className="font-display text-[2.5rem] leading-[2.875rem] font-medium tracking-[-0.035em] text-text [font-stretch:96%]">
          {p.title}
        </h1>
        {!firstTime && (
          <span className="mt-2.5 font-mono text-label text-muted tabular-nums">
            {format(p.summaryLine, {
              projects: counted(locale, p.projectCount, active.length),
              drafts: counted(locale, p.draftCount, totalDrafts),
            })}
          </span>
        )}
        <div className="flex-1" />
        <div className="flex items-center gap-1">
          {!firstTime &&
            (searchOpen ? (
              <div className="relative flex items-center">
                <MagnifyingGlassIcon
                  aria-hidden
                  className="pointer-events-none absolute inset-s-3.5 size-4 text-muted"
                />
                <Field
                  id="projects-search"
                  name="projects-search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      setQuery('')
                      setSearchOpen(false)
                    }
                  }}
                  placeholder={p.searchPlaceholder}
                  aria-label={p.searchAria}
                  autoFocus
                  className="w-56 rounded-full ps-10 pe-10 text-ctl-sm"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={p.clearSearch}
                  onClick={() => {
                    setQuery('')
                    setSearchOpen(false)
                  }}
                  className="absolute inset-e-1.5 size-8 px-0"
                >
                  <XIcon aria-hidden className="size-3.5" />
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label={p.searchAria}
                onClick={() => setSearchOpen(true)}
                className="size-11"
              >
                <MagnifyingGlassIcon aria-hidden className="size-4.5" />
              </Button>
            ))}
          {!firstTime && (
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
          {canEdit && (
            <Button
              variant="outline"
              size="lg"
              data-testid="new-project-button"
              onClick={() => openDialog()}
              className="ms-2 ps-3.5"
            >
              <PlusIcon aria-hidden className="size-4" />
              {p.newProject}
            </Button>
          )}
        </div>
      </div>

      <div role="tablist" aria-label={p.title} className="mt-5 flex items-center gap-1">
        {(['active', 'archived'] as const).map((key) => (
          <Pill
            key={key}
            role="tab"
            aria-selected={tab === key}
            aria-pressed={undefined}
            on={tab === key}
            onClick={() => setTab(key)}
          >
            {p.tabs[key]}
            <span className="font-mono text-label text-muted tabular-nums">
              {(key === 'active' ? active : archived).length}
            </span>
          </Pill>
        ))}
      </div>

      {showFirst ? (
        <FirstProject workspaceId={workspaceId} brandId={brandId} onNewProject={() => openDialog()} />
      ) : visible.length === 0 ? (
        <EmptyState
          art={trimmedQuery ? 'find' : tab === 'archived' ? 'archive' : 'folder'}
          title={
            trimmedQuery
              ? p.emptySearch.title
              : tab === 'archived'
                ? p.emptyArchived.title
                : allArchived
                  ? p.emptyActive.allArchivedTitle
                  : p.emptyActive.title
          }
          line={
            trimmedQuery
              ? p.emptySearch.line
              : tab === 'archived'
                ? p.emptyArchived.line
                : allArchived
                  ? p.emptyActive.allArchivedLine
                  : p.emptyActive.reviewerLine
          }
          className="mt-6"
        />
      ) : (
        <ul data-testid="projects-grid" className="mt-6 grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((project, index) => (
            <li key={project.id}>
              <ProjectCard
                workspaceId={workspaceId}
                brandId={brandId}
                project={project}
                designs={projectDesigns[project.id] ?? []}
                lit={index === 0 && tab === 'active' && !trimmedQuery}
              />
            </li>
          ))}
          {tab === 'active' && canEdit && !trimmedQuery && (
            <li>
              <button
                type="button"
                onClick={() => openDialog()}
                data-testid="new-project-card"
                className={cn(
                  'studio-card flex w-full cursor-pointer flex-col rounded-[0.875rem] text-start',
                  FOCUS_RING,
                )}
              >
                <span className="studio-card-box flex h-67.5 w-full flex-col items-center justify-center gap-2.5 rounded-[0.875rem] border border-dashed border-line-strong text-text">
                  <span className="grid size-12 place-items-center rounded-full border border-text">
                    <PlusIcon aria-hidden className="size-4.5" />
                  </span>
                  <span className="text-body font-semibold">{p.newProject}</span>
                  <span className="text-ctl-sm text-muted">{p.newCardLine}</span>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}

      <DraftsShelf
        workspaceId={workspaceId}
        brandId={brandId}
        designs={draftDesigns}
        boards={draftBoards}
        className={showFirst ? 'mt-11' : 'mt-10'}
      />

      {canEdit && (
        <NewProjectDialog open={dialogOpen} onClose={closeDialog} workspaceId={workspaceId} brandId={brandId} />
      )}
    </div>
  )
}

/**
 * A project's card: its latest designs as a 2×2 grid, or the picture-cards drawing and No designs
 * yet; its name, and its design count with when it last changed (or was made, with none yet). The
 * latest-changed card is edged in cobalt, as the mock draws it.
 */
function ProjectCard({
  workspaceId,
  brandId,
  project,
  designs,
  lit,
}: {
  workspaceId: string
  brandId: string
  project: ProjectSummary
  designs: DesignSummary[]
  lit: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const count = counted(locale, t.library.designCount, project.designCount)
  const meta =
    project.designCount === 0
      ? format(p.cardMade, { designs: count, when: formatRelativeTime(locale, project.createdAt) })
      : format(p.cardMeta, { designs: count, when: formatRelativeTime(locale, project.updatedAt) })
  const empty = designs.length === 0
  return (
    <ProjectTile
      href={projectPath(workspaceId, brandId, project.id)}
      name={project.name}
      meta={meta}
      testId={`project-card-${project.id}`}
      box={cn(
        'h-67.5',
        empty && 'border-dashed border-line-strong bg-bg',
        lit && !empty && 'border-[1.5px] border-accent',
      )}
    >
      {empty ? (
        <span className="flex flex-col items-center gap-2.5 px-6 text-center">
          <EmptyArt kind="designs" className="h-25 w-45" />
          <span className="flex flex-col items-center gap-0.5">
            <span className="text-body font-semibold text-text">{p.noDesignsCard.title}</span>
            <span className="text-ctl-sm text-muted">{p.noDesignsCard.line}</span>
          </span>
        </span>
      ) : (
        <CollageGrid>
          {designs.map((design) => (
            <DesignPicture key={design.id} workspaceId={workspaceId} brandId={brandId} design={design} />
          ))}
        </CollageGrid>
      )}
    </ProjectTile>
  )
}
