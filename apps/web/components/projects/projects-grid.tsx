'use client'

import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'

import type { ProjectSummary } from '@dazbee/schema'

import { SortMenu } from '@/components/library/pick-menu.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { Field } from '@/components/ui/field.tsx'
import { MagnifyingGlassIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { useLibraryTime } from '@/components/ui/library-clock.tsx'
import { PAGE_TITLE } from '@/components/ui/looks.ts'
import { Pill } from '@/components/ui/pill.tsx'
import { projectPath, projectsPath } from '@/lib/brand-routes.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { FirstProject } from './first-project.tsx'
import { NewProjectDialog } from './new-project-dialog.tsx'
import { ProjectCover } from './project-cover.tsx'
import {
  askNewProject,
  type NewProjectAsk,
  projectsEmpty,
  visibleProjects,
  withoutNewProject,
} from './project-flows.ts'
import { type ProjectMotif, projectMotifs } from './project-motifs.ts'
import { ProjectTile } from './project-tile.tsx'

type Tab = 'active' | 'archived'
type SortKey = 'recent' | 'name'

export function ProjectsGrid({
  workspaceId,
  brandId,
  active,
  archived,
  canEdit,
  startNew = false,
}: {
  workspaceId: string
  brandId: string
  active: ProjectSummary[]
  archived: ProjectSummary[]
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
  const covers = useMemo(() => projectMotifs([...active, ...archived]), [active, archived])
  const visible = useMemo(
    () => visibleProjects({ active, archived }, tab, query, sort, locale),
    [active, archived, tab, query, sort, locale],
  )

  const firstTime = active.length === 0 && archived.length === 0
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
        <h1 className={PAGE_TITLE}>{p.title}</h1>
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
                  className="w-56 rounded-row ps-10 pe-10 text-ctl-sm [&::-webkit-search-cancel-button]:hidden"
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
          {canEdit && (
            <Button
              variant="primary"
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
        <FirstProject />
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
        <ul data-testid="projects-grid" className="mt-6 grid project-grid gap-5">
          {visible.map((project) => (
            <li key={project.id}>
              <ProjectCard
                workspaceId={workspaceId}
                brandId={brandId}
                project={project}
                motif={covers.get(project.id) ?? 'cat'}
              />
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <NewProjectDialog open={dialogOpen} onClose={closeDialog} workspaceId={workspaceId} brandId={brandId} />
      )}
    </div>
  )
}

function ProjectCard({
  workspaceId,
  brandId,
  project,
  motif,
}: {
  workspaceId: string
  brandId: string
  motif: ProjectMotif
  project: ProjectSummary
}) {
  const t = useMessages()
  const locale = useLocale()
  const now = useLibraryTime()
  const p = t.projects
  const count = counted(locale, t.library.designCount, project.designCount)
  const meta =
    project.designCount === 0
      ? format(p.cardMade, { designs: count, when: formatRelativeTime(locale, project.createdAt, now) })
      : format(p.cardMeta, { designs: count, when: formatRelativeTime(locale, project.updatedAt, now) })
  return (
    <ProjectTile
      href={projectPath(workspaceId, brandId, project.id)}
      name={project.name}
      meta={meta}
      testId={`project-card-${project.id}`}
      box="aspect-[1.65]"
    >
      <ProjectCover motif={motif} />
    </ProjectTile>
  )
}
