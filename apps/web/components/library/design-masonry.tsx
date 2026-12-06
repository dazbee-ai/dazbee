// The Designs page's tiles, as the Designs mock draws them: each design at its cover frame's real
// shape in columns (lib/masonry.ts), its size over the picture, and under it its name and its project
// (or Draft) with when it last changed; a design the AI is still drawing, or whose layers are nearly
// split, says so in that line. Each tile has the ⋯ menu.
import Link from 'next/link'

import { type DesignCover, type DesignSummary, type DesignWorking, type ProjectSummary, shapeOf } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { format, type Locale, type Messages } from '@/lib/i18n/index.ts'
import { masonryPlaces } from '@/lib/masonry.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'
import { tileOf } from '@/lib/tile.ts'

import { TileMenu } from './tile-menu.tsx'

/** What a tile's menu does to a design (#159), as server actions. */
export interface DesignActions {
  rename: (designId: string, form: FormData) => Promise<void>
  duplicate: (designId: string) => Promise<void>
  remove: (designId: string) => Promise<void>
  move: (designId: string, projectId: string | null) => Promise<void>
  snapshot: (designId: string, projectId: string, how: { update: boolean; sectionTitle: string }) => Promise<string>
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
  locale: Locale
  workspaceId: string
  brandId: string
  designs: MasonryDesign[]
  projects?: readonly ProjectSummary[]
  /** The designs with AI work on them, by id: drawing while it runs, almost done once their layers wait for a tab. */
  working?: Readonly<Record<string, DesignWorking['work']>>
  /** What each tile's menu does; left out, the tiles have no menu. */
  actions?: DesignActions
}) {
  const projectNames = new Map(projects.map((p) => [p.id, p.name]))
  const places = masonryPlaces(designs.map(({ cover }) => (cover ? cover.height / cover.width : 1)))

  const sizeOf = (cover: DesignCover | null) => {
    if (!cover) return t.library.designs
    const shape = shapeOf(cover.width, cover.height)
    const key = shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
    return format(t.projects.hub.designSize, { shape: t.library.shapes[key], w: cover.width, h: cover.height })
  }
  const lineOf = (design: MasonryDesign) => {
    const work = working[design.id]
    if (work === 'running') return t.library.aiWorking
    if (work === 'finishing') return t.library.layersAlmostDone
    const place = (design.projectId && projectNames.get(design.projectId)) || t.library.draftTag
    return format(t.library.projectMeta, { place, when: formatRelativeTime(locale, design.updatedAt) })
  }

  return (
    <div className="masonry-frame">
      <ul aria-label={t.library.designs} className="masonry" style={places.list}>
        {designs.map((design, i) => (
          <li
            key={design.id}
            data-design={design.id}
            data-testid="design-tile"
            className="rise group/tile"
            style={{ ...places.tiles[i], animationDelay: `${Math.min(i, 12) * 30}ms` }}
          >
            <Link
              href={brandPath(workspaceId, brandId, 'designs', design.id)}
              prefetch={false}
              className="group flex flex-col gap-1.5 rounded-[0.875rem] focus-visible:outline-offset-4"
            >
              <span className="truncate px-0.5 text-tiny leading-[1.45] text-muted">{sizeOf(design.cover)}</span>
              <span
                className="relative block overflow-hidden rounded-[0.875rem] border border-surface bg-surface transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:border-line-strong"
                style={{ aspectRatio: design.cover ? `${design.cover.width} / ${design.cover.height}` : '1 / 1' }}
              >
                {design.cover ? (
                  <img
                    src={designPictureSrc(workspaceId, brandId, design, design.cover)}
                    alt=""
                    width={design.cover.width}
                    height={design.cover.height}
                    loading={i < 10 ? 'eager' : 'lazy'}
                    className="absolute inset-0 size-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="absolute inset-0 grid place-items-center"
                    style={{ background: tileOf(design.id) }}
                  >
                    <span className="font-display text-3xl font-bold text-bg">
                      {design.name.trim().charAt(0).toUpperCase()}
                    </span>
                  </span>
                )}
              </span>
              <span className="flex h-(--masonry-caption) min-w-0 flex-col px-0.5 leading-[1.3]">
                <span className="truncate text-body font-medium text-text">{design.name}</span>
                <span className="truncate text-ctl-sm text-muted">{lineOf(design)}</span>
              </span>
            </Link>
            {actions && (
              <TileMenu
                name={design.name}
                rename={actions.rename.bind(null, design.id)}
                duplicate={actions.duplicate.bind(null, design.id)}
                remove={actions.remove.bind(null, design.id)}
                design={{
                  projectId: design.projectId ?? null,
                  projects,
                  move: actions.move.bind(null, design.id),
                  snapshot: actions.snapshot.bind(null, design.id),
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
