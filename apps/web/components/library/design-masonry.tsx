// Studio Designs masonry (`mocks/12-designs`): columns of real design covers in their own aspect
// ratio, with dimensions eyebrow, project/Draft subline, AI working dots, and `⋯` menu holding
// Rename, Duplicate, Move to project, Snapshot to board, and Delete.
import Link from 'next/link'

import { type DesignCover, type DesignSummary, type DesignWorking, type ProjectSummary, shapeOf } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { format, type Messages } from '@/lib/i18n/index.ts'
import { masonryPlaces } from '@/lib/masonry.ts'
import { tileOf } from '@/lib/tile.ts'

import { TileMenu } from './tile-menu.tsx'

/** What a tile's menu does to a design (#159), as server actions. */
export interface DesignActions {
  rename: (designId: string, form: FormData) => Promise<void>
  duplicate: (designId: string) => Promise<void>
  remove: (designId: string) => Promise<void>
}

export interface MasonryDesign extends DesignSummary {
  /** The cover frame's size, when the design has a picture, and the AI draft the picture shows in it meanwhile. */
  cover: DesignCover | null
}

export function DesignMasonry({
  t,
  locale,
  workspaceId,
  brandId,
  designs,
  projects = [],
  working = {},
  actions,
}: {
  t: Messages
  locale: string
  workspaceId: string
  brandId: string
  designs: MasonryDesign[]
  projects?: readonly ProjectSummary[]
  /** The designs with AI work on them, by id: a dot while it runs, a line once their layers wait for a tab. */
  working?: Readonly<Record<string, DesignWorking['work']>>
  /** What each tile's menu does; left out, the tiles have no menu. */
  actions?: DesignActions
}) {
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  const projectNames = new Map(projects.map((p) => [p.id, p.name]))
  const places = masonryPlaces(designs.map(({ cover }) => (cover ? cover.height / cover.width : 1)))

  const eyebrowOf = (cover: DesignCover | null) => {
    if (!cover) return t.library.designs
    const shape = shapeOf(cover.width, cover.height)
    const key = shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
    return format(t.projects.hub.designSize, {
      shape: t.library.shapes[key],
      w: cover.width,
      h: cover.height,
    })
  }

  return (
    <div className="masonry-frame">
      <ul aria-label={t.home.recent} className="masonry" style={places.list}>
        {designs.map((design, i) => {
          const projectName = design.projectId
            ? (projectNames.get(design.projectId) ?? t.library.draftTag)
            : t.library.draftTag
          const metaLine =
            working[design.id] === 'finishing'
              ? t.library.layersAlmostDone
              : format(t.library.projectMeta, {
                  place: projectName,
                  when: when.format(new Date(design.updatedAt)),
                })
          return (
            <li
              key={design.id}
              data-design={design.id}
              data-testid="design-tile"
              className="rise studio-card group/tile"
              style={{ ...places.tiles[i], animationDelay: `${Math.min(i, 12) * 30}ms` }}
            >
              <Link
                href={brandPath(workspaceId, brandId, 'designs', design.id)}
                prefetch={false}
                className="group flex flex-col gap-1.5 rounded-[0.875rem] focus-visible:outline-offset-4"
              >
                <span className="truncate px-0.5 font-mono text-[0.65625rem] text-muted tabular-nums">
                  {eyebrowOf(design.cover)}
                </span>
                <span
                  className="studio-card-box relative block overflow-hidden rounded-[0.875rem] border border-line bg-surface"
                  style={{ aspectRatio: design.cover ? `${design.cover.width} / ${design.cover.height}` : '1 / 1' }}
                >
                  {design.cover ? (
                    <img
                      src={designPictureSrc(workspaceId, brandId, design, design.cover)}
                      alt=""
                      width={design.cover.width}
                      height={design.cover.height}
                      loading={i < 8 ? 'eager' : 'lazy'}
                      className="absolute inset-0 size-full object-cover transition-transform duration-[var(--chrome)] ease-[var(--ease-out)] group-hover:scale-[1.02]"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="absolute inset-0 grid place-items-center"
                      style={{ background: tileOf(design.id) }}
                    >
                      <span className="font-display text-3xl font-bold text-white/90">
                        {design.name.trim().charAt(0).toUpperCase()}
                      </span>
                    </span>
                  )}
                </span>
                <span className="flex h-(--masonry-caption) min-w-0 flex-col px-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {working[design.id] === 'running' && (
                      <span
                        role="img"
                        aria-label={t.library.aiWorking}
                        title={t.library.aiWorking}
                        data-testid="ai-working-dot"
                        className="size-2 shrink-0 animate-pulse rounded-full bg-accent"
                      />
                    )}
                    <span className="truncate text-[0.8125rem] leading-5 font-medium text-text">{design.name}</span>
                  </span>
                  <span
                    className={cn(
                      'truncate text-[0.75rem] leading-4',
                      working[design.id] === 'finishing' ? 'font-semibold text-accent-text' : 'text-muted',
                    )}
                  >
                    {metaLine}
                  </span>
                </span>
              </Link>
              {actions && (
                <TileMenu
                  name={design.name}
                  rename={actions.rename.bind(null, design.id)}
                  duplicate={actions.duplicate.bind(null, design.id)}
                  remove={actions.remove.bind(null, design.id)}
                  designExtras={{
                    workspaceId,
                    brandId,
                    designId: design.id,
                    projectId: design.projectId ?? null,
                    projects,
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
