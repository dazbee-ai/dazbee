// A brand's Studio Home (`mocks/01-home`): architectural hero prompt frame that starts a Board
// round (on the chosen Project's board or a new Draft board), Create from scratch blank-size menu,
// and unified Recents (`All / Designs / Boards / Drafts`) with a link to all designs.
// Preserves Reviewer empty state, `?made=1` celebration banner, and legacy `?show=` redirects.
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import type { HomeRecentEntry } from '@/components/brief/home-recents.tsx'
import { StudioHome } from '@/components/brief/studio-home.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { justMade } from '@/lib/brand-start.ts'
import { briefDesign, type BriefSize } from '@/lib/brief.ts'
import { brandPage } from '@/lib/home.ts'
import { format } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import {
  createDesign,
  designCover,
  getBrandKit,
  getRole,
  listBrands,
  listDesigns,
} from '@/lib/server/api.ts'
import { getProjects, listRecents } from '@/lib/server/projects.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

/** How many recent designs the brief offers as a reference ad. */
const REFERENCES = 24

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; brandId: string }>
  searchParams: Promise<{ show?: string; made?: string }>
}) {
  const [{ workspaceId, brandId }, { show, made }] = await Promise.all([params, searchParams])
  // The panels these pages replaced were linked as ?show=recent, ?show=templates and ?show=kit.
  const moved = brandPage(show)
  if (moved) redirect(brandPath(workspaceId, brandId, moved))

  const [t, brands, role] = await Promise.all([
    getMessages(),
    listBrands(workspaceId),
    getRole(workspaceId),
  ])
  const brand = brands.find((c) => c.id === brandId)
  if (!brand) notFound()

  if (!canChange(role)) {
    const words = t.library.review.home
    return (
      <LibraryShell place="home">
        <div className="pt-[8vh] md:pt-[14vh]">
          <EmptyState
            pose="hello"
            titleAs="h1"
            title={format(words.title, { brand: brand.name })}
            line={words.line}
            action={
              <Link
                href={brandPath(workspaceId, brand.id, 'designs')}
                className={buttonStyles({ variant: 'primary', size: 'lg' })}
              >
                {words.action}
              </Link>
            }
          />
        </div>
      </LibraryShell>
    )
  }

  const [projects, kit, rawRecents, designs] = await Promise.all([
    getProjects(workspaceId, brand.id, 'false'),
    getBrandKit(workspaceId, brand.id),
    listRecents(workspaceId, brand.id),
    listDesigns(workspaceId, brand.id),
  ])

  // Fetch cover dimensions once per design id needed by either Recents or Reference-ad picker.
  const neededIds = new Set<string>()
  for (const item of rawRecents) {
    if (item.kind === 'design') neededIds.add(item.item.id)
  }
  for (const item of designs.slice(0, REFERENCES)) {
    neededIds.add(item.id)
  }
  const coverEntries = await Promise.all(
    [...neededIds].map(async (id) => [
      id,
      await designCover(workspaceId, brand.id, id).catch(() => null),
    ] as const),
  )
  const covers = new Map(coverEntries)

  const recents: HomeRecentEntry[] = rawRecents.map((entry) =>
    entry.kind === 'design'
      ? { kind: 'design', item: entry.item, cover: covers.get(entry.item.id) ?? null }
      : entry,
  )

  const references = designs.slice(0, REFERENCES).map(({ id, name, updatedAt }) => ({
    id,
    name,
    updatedAt,
    cover: covers.get(id) ?? null,
  }))

  const untitled = t.library.untitled
  const presetName = t.editor.sizes.preset

  /** A design of one empty frame in one size, named Untitled design. */
  async function startBlank(sizeId: BriefSize) {
    'use server'
    const design = await createDesign(
      workspaceId,
      brandId,
      untitled,
      briefDesign(untitled, [sizeId], (id) => presetName[id]),
    )
    redirect(brandPath(workspaceId, brandId, 'designs', design.id))
  }

  return (
    <main className="min-w-0 flex-1">
      <StudioHome
        workspaceId={workspaceId}
        brandId={brand.id}
        brandName={brand.name}
        initialProjects={projects}
        kit={kit}
        references={references}
        recents={recents}
        justMade={justMade(made)}
        startBlank={startBlank}
      />
    </main>
  )
}
