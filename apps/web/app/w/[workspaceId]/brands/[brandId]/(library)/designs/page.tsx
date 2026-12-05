// Studio Designs page (`mocks/12-designs`): shape filter chips, project/Drafts filter,
// `+ New design` button, and 5-col masonry with Move to project + Snapshot to board actions.
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { shapeOf } from '@dazbee/schema'

import {
  deleteDesignAction,
  duplicateDesignAction,
  renameDesignAction,
} from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { DesignMasonry, type MasonryDesign } from '@/components/library/design-masonry.tsx'
import { FilterChips } from '@/components/library/filter-chips.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { showsBrandList } from '@/lib/home.ts'
import { brandWords, counted, designCount, format } from '@/lib/i18n/index.ts'
import { getLocale, getMessages } from '@/lib/i18n/server.ts'
import { designsWorking } from '@/lib/server/ai-flow.ts'
import { designCover, getRole, getWorkspace, listBrands, listDesigns, listProjects } from '@/lib/server/api.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

const SHAPES = ['square', 'portrait', 'story', 'landscape'] as const
type Shape = (typeof SHAPES)[number]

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
  searchParams: Promise<{ shape?: string; project?: string }>
}) {
  const [{ workspaceId, brandId }, { shape, project }] = await Promise.all([params, searchParams])
  const [t, locale, workspace, brands, role] = await Promise.all([
    getMessages(),
    getLocale(),
    getWorkspace(workspaceId),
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

  const byProject =
    pickedProject === 'drafts'
      ? designs.filter((d) => !d.projectId)
      : pickedProject
        ? designs.filter((d) => d.projectId === pickedProject)
        : designs

  const shown = pickedShape ? byProject.filter((d) => chipOf(d.cover) === pickedShape) : byProject
  const draftTotal = designs.filter((d) => !d.projectId).length

  const here = brandPath(workspaceId, brand.id, 'designs')
  const filterUrl = (nextShape: Shape | null, nextProject: string | null) => {
    const query = new URLSearchParams()
    if (nextShape) query.set('shape', nextShape)
    if (nextProject) query.set('project', nextProject)
    const qs = query.toString()
    return qs ? `${here}?${qs}` : here
  }
  const l = t.library

  return (
    <LibraryShell
      t={t}
      words={brandWords(t)}
      workspace={workspace}
      brands={brands}
      activeBrandId={brand.id}
      showBrands={showsBrandList(brands)}
      place="designs"
    >
      <div className="flex flex-col gap-[20px]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-[12px] gap-y-1">
            <h1
              className="font-display text-[26px] leading-[1.15] font-medium tracking-[-0.035em] text-text sm:text-[32px] sm:leading-[38px]"
              style={{ fontStretch: '96%' }}
            >
              {l.designs}
            </h1>
            <span className="font-mono text-[11.5px] text-muted tabular-nums">
              {format(t.projects.summaryLine, {
                projects: designCount(locale, t, designs.length),
                drafts: counted(locale, t.projects.draftCount, draftTotal),
              })}
            </span>
          </div>

          {changes && (
            <Link
              href={brandPath(workspaceId, brand.id)}
              className="studio-btn inline-flex h-[36px] items-center gap-[6px] rounded-full border-[1.5px] border-text bg-bg ps-[12px] pe-[14px] text-[13px] font-semibold whitespace-nowrap text-text"
            >
              <PlusIcon size={16} aria-hidden />
              <span>{l.newDesign}</span>
            </Link>
          )}
        </div>

        {designs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterChips
              label={l.filters}
              chips={[
                {
                  label: format(l.filterAll, { n: byProject.length }),
                  href: filterUrl(null, pickedProject),
                  on: pickedShape === null,
                },
                ...SHAPES.map((s) => ({
                  label: l.shapes[s],
                  href: filterUrl(s, pickedProject),
                  on: pickedShape === s,
                })),
              ]}
            />

            <nav aria-label={l.projectFilter} className="flex flex-wrap items-center gap-[4px]">
              <Link
                href={filterUrl(pickedShape, null)}
                scroll={false}
                className={cn(
                  'studio-ghost inline-flex h-[32px] items-center rounded-full border px-[12px] text-[12px] font-medium',
                  pickedProject === null ? 'border-text bg-bg text-text' : 'border-line bg-bg text-muted',
                )}
              >
                {l.allProjects}
              </Link>
              <Link
                href={filterUrl(pickedShape, 'drafts')}
                scroll={false}
                className={cn(
                  'studio-ghost inline-flex h-[32px] items-center rounded-full border px-[12px] text-[12px] font-medium',
                  pickedProject === 'drafts' ? 'border-text bg-bg text-text' : 'border-line bg-bg text-muted',
                )}
              >
                {l.draftsOnly}
              </Link>
              {projects.slice(0, 6).map((proj) => (
                <Link
                  key={proj.id}
                  href={filterUrl(pickedShape, proj.id)}
                  scroll={false}
                  className={cn(
                    'studio-ghost inline-flex h-[32px] max-w-[150px] items-center rounded-full border px-[12px] text-[12px] font-medium',
                    pickedProject === proj.id ? 'border-text bg-bg text-text' : 'border-line bg-bg text-muted',
                  )}
                >
                  <span className="truncate">{proj.name}</span>
                </Link>
              ))}
            </nav>
          </div>
        )}

        {designs.length === 0 ? (
          <EmptyState
            pose="create"
            title={l.emptyRecent.title}
            line={changes ? l.emptyRecent.line : l.review.emptyRecent}
            action={
              changes && (
                <Link
                  href={brandPath(workspaceId, brand.id, 'templates')}
                  className={buttonStyles({ variant: 'primary', size: 'lg' })}
                >
                  {l.emptyRecent.action}
                </Link>
              )
            }
          />
        ) : shown.length === 0 ? (
          <EmptyState pose="shrug" size={96} title={l.noShape.title} line={l.noShape.line} />
        ) : (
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
              },
            })}
          />
        )}
      </div>
    </LibraryShell>
  )
}
