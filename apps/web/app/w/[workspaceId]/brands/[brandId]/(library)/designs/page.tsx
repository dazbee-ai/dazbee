// A brand's designs, as the Designs mock draws it: how many designs and drafts, Sort and New design,
// the shape filters with the project filter at the end, then every design at its real shape in
// columns, each with the ⋯ menu. With no designs, the filters stay greyed over faded empty tiles
// and a card says how designs get made; a filter with nothing in it says so, with the way back.
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { shapeOf } from '@dazbee/schema'

import {
  deleteDesignAction,
  duplicateDesignAction,
  moveDesignAction,
  renameDesignAction,
  snapshotDesignAction,
  startDesignAction,
} from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { DesignMasonry, type MasonryDesign } from '@/components/library/design-masonry.tsx'
import { FilterChips } from '@/components/library/filter-chips.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { PageHead } from '@/components/library/page-head.tsx'
import { ProjectMenu, SortMenu } from '@/components/library/pick-menu.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { brandPath, projectsPath } from '@/lib/brand-routes.ts'
import { counted, designCount, format } from '@/lib/i18n/index.ts'
import { getLocale, getMessages } from '@/lib/i18n/server.ts'
import { designsWorking } from '@/lib/server/ai-flow.ts'
import { designCover, getRole, listBrands, listDesigns, listProjects } from '@/lib/server/api.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

const SHAPES = ['square', 'portrait', 'story', 'landscape'] as const
type Shape = (typeof SHAPES)[number]

/** The heights of the faded empty tiles behind the card on a page with no designs, as the mock draws them. */
const GHOST_TILES = ['h-65', 'h-52', 'h-92.5', 'h-65', 'h-52']

function chipOf(size: { width: number; height: number } | null): Shape | null {
  if (!size) return null
  const shape = shapeOf(size.width, size.height)
  return shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
}

export default async function DesignsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; brandId: string }>
  searchParams: Promise<{ shape?: string; project?: string; sort?: string }>
}) {
  const [{ workspaceId, brandId }, { shape, project, sort }] = await Promise.all([params, searchParams])
  const [t, locale, brands, role] = await Promise.all([
    getMessages(),
    getLocale(),
    listBrands(workspaceId),
    getRole(workspaceId),
  ])
  const brand = brands.find((b) => b.id === brandId)
  if (!brand) notFound()
  const changes = canChange(role)
  const [summaries, projects, working] = await Promise.all([
    listDesigns(workspaceId, brand.id),
    listProjects(workspaceId, brand.id).catch(() => []),
    changes ? designsWorking(workspaceId, brand.id).catch(() => []) : [],
  ])
  const designs: MasonryDesign[] = await Promise.all(
    summaries.map(async (design) => ({
      ...design,
      cover: await designCover(workspaceId, brand.id, design.id).catch(() => null),
    })),
  )

  const pickedShape = SHAPES.find((s) => s === shape) ?? null
  const pickedProject = project === 'drafts' ? 'drafts' : (projects.find((p) => p.id === project)?.id ?? null)
  const byName = sort === 'name'

  const byProject =
    pickedProject === 'drafts'
      ? designs.filter((d) => !d.projectId)
      : pickedProject
        ? designs.filter((d) => d.projectId === pickedProject)
        : designs
  const filtered = pickedShape ? byProject.filter((d) => chipOf(d.cover) === pickedShape) : byProject
  const shown = byName ? filtered.toSorted((a, b) => a.name.localeCompare(b.name, locale)) : filtered
  const draftTotal = designs.filter((d) => !d.projectId).length

  const here = brandPath(workspaceId, brand.id, 'designs')
  const urlOf = (next: { shape?: Shape | null; project?: string | null; sort?: string | null }) => {
    const query = new URLSearchParams()
    const s = next.shape === undefined ? pickedShape : next.shape
    const p = next.project === undefined ? pickedProject : next.project
    const o = next.sort === undefined ? (byName ? 'name' : null) : next.sort
    if (s) query.set('shape', s)
    if (p) query.set('project', p)
    if (o) query.set('sort', o)
    const qs = query.toString()
    return qs ? `${here}?${qs}` : here
  }
  const l = t.library
  const empty = designs.length === 0
  const projectName = pickedProject === 'drafts' ? l.draftsOnly : projects.find((p) => p.id === pickedProject)?.name

  const newDesign = changes && (
    <form action={startDesignAction.bind(null, workspaceId, brand.id, l.untitled)}>
      <button type="submit" className={buttonStyles({ variant: 'outline', size: 'lg', className: 'ps-3.5' })}>
        <PlusIcon size={18} aria-hidden />
        {l.newDesign}
      </button>
    </form>
  )

  return (
    <LibraryShell>
      <PageHead
        title={l.designs}
        {...(!empty && {
          meta: format(t.projects.summaryLine, {
            projects: designCount(locale, t, designs.length),
            drafts: counted(locale, t.projects.draftCount, draftTotal),
          }),
        })}
      >
        {!empty && (
          <SortMenu
            label={l.sort.label}
            picked={byName ? 'name' : 'latest'}
            orders={[
              { value: 'latest', label: l.sort.latest, href: urlOf({ sort: null }) },
              { value: 'name', label: l.sort.name, href: urlOf({ sort: 'name' }) },
            ]}
          />
        )}
        {newDesign}
      </PageHead>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <FilterChips
          label={l.filters}
          greyed={empty}
          chips={[
            { label: l.scopes.all, count: byProject.length, href: urlOf({ shape: null }), on: pickedShape === null },
            ...SHAPES.map((s) => ({
              label: l.shapes[s],
              href: urlOf({ shape: s }),
              on: pickedShape === s,
              ...(pickedShape === s && { count: filtered.length }),
            })),
          ]}
        />
        {!empty && (
          <ProjectMenu
            label={l.projectFilter}
            picked={pickedProject ?? 'all'}
            choices={[
              { value: 'all', label: l.allProjects, href: urlOf({ project: null }) },
              { value: 'drafts', label: l.draftsOnly, href: urlOf({ project: 'drafts' }) },
              ...projects.map((p) => ({ value: p.id, label: p.name, href: urlOf({ project: p.id }) })),
            ]}
          />
        )}
      </div>

      {empty ? (
        <div className="relative mt-7">
          <ul aria-hidden className="grid grid-cols-5 gap-4.5 opacity-35 max-md:grid-cols-2">
            {GHOST_TILES.map((height, i) => (
              <li key={i} className="flex flex-col">
                <span className={`${height} rounded-[0.875rem] border border-dashed border-line-strong bg-bg`} />
                <span className="mt-3 mb-2 h-2.25 w-27.5 rounded-full bg-surface" />
                <span className="h-1.75 w-37.5 rounded-full bg-surface" />
              </li>
            ))}
          </ul>
          <div
            aria-hidden
            className="absolute inset-x-0 top-12 bottom-0 bg-linear-to-b from-transparent to-bg to-40%"
          />
          <div className="absolute inset-x-0 top-20 flex justify-center px-4">
            <EmptyState
              row
              className="rounded-3xl border border-line bg-card"
              art="cards"
              title={l.designsEmpty.title}
              line={changes ? l.designsEmpty.line : l.review.emptyRecent}
              className="w-fit"
              {...(changes && {
                action: (
                  <form action={startDesignAction.bind(null, workspaceId, brand.id, l.untitled)}>
                    <button type="submit" className={buttonStyles({ variant: 'primary', className: 'h-10 ps-3.5' })}>
                      <PlusIcon size={16} aria-hidden />
                      {l.designsEmpty.action}
                    </button>
                  </form>
                ),
                secondary: (
                  <Link
                    href={projectsPath(workspaceId, brand.id)}
                    className={buttonStyles({ variant: 'outline', className: 'h-10' })}
                  >
                    {l.designsEmpty.secondary}
                  </Link>
                ),
              })}
            />
          </div>
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          art="search"
          className="mt-12"
          title={
            pickedShape && projectName
              ? format(l.noMatch.shapeIn, { shape: l.shapes[pickedShape], project: projectName })
              : pickedShape
                ? format(l.noMatch.shape, { shape: l.shapes[pickedShape] })
                : format(l.noMatch.project, { project: projectName ?? '' })
          }
          line={l.noMatch.line}
          action={
            pickedShape && (
              <Link
                href={urlOf({ shape: null })}
                scroll={false}
                className={buttonStyles({ variant: 'outline', className: 'h-10' })}
              >
                {l.noMatch.allSizes}
              </Link>
            )
          }
          secondary={
            pickedProject && (
              <Link
                href={urlOf({ project: null })}
                scroll={false}
                className={buttonStyles({ variant: 'outline', className: 'h-10' })}
              >
                {l.allProjects}
              </Link>
            )
          }
        />
      ) : (
        <div className="mt-6">
          <DesignMasonry
            t={t}
            locale={locale}
            workspaceId={workspaceId}
            brandId={brand.id}
            designs={shown}
            projects={projects}
            working={Object.fromEntries(working.map((w) => [w.designId, w.work]))}
            {...(changes && {
              actions: {
                rename: renameDesignAction.bind(null, workspaceId, brand.id),
                duplicate: duplicateDesignAction.bind(null, workspaceId, brand.id),
                remove: deleteDesignAction.bind(null, workspaceId, brand.id),
                move: moveDesignAction.bind(null, workspaceId, brand.id),
                snapshot: snapshotDesignAction.bind(null, workspaceId, brand.id),
              },
            })}
          />
        </div>
      )}
    </LibraryShell>
  )
}
