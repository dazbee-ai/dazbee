// The Brands page (ADR-0011, ADR-0013), as the Brands mock draws it: a card per brand with its latest
// design, its square and how many designs and projects it has, and New brand as a button and the last
// card for a member who may add one. A member limited to some brands sees only theirs, and with none,
// a line saying to ask the Owner for one.
import { redirect } from 'next/navigation'

import { addBrand } from '@/app/actions.ts'
import { BrandCard, type BrandCardData } from '@/components/brands/brand-cards.tsx'
import { NewBrandButton, NewBrandCard, NewBrandProvider } from '@/components/brands/new-brand-card.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { PageHead } from '@/components/library/page-head.tsx'
import { SortMenu } from '@/components/library/pick-menu.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { needsWelcome, openingBrand } from '@/lib/home.ts'
import { brandWords, counted, designCount, format } from '@/lib/i18n/index.ts'
import { getLocale, getMessages } from '@/lib/i18n/server.ts'
import { designCover, getAccess, listBrands, listDesigns, listProjects } from '@/lib/server/api.ts'
import { canAddBrand } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function HomePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>
  searchParams: Promise<{ sort?: string }>
}) {
  const [{ workspaceId }, { sort }] = await Promise.all([params, searchParams])
  const [t, locale, brands, { role, limited }] = await Promise.all([
    getMessages(),
    getLocale(),
    listBrands(workspaceId),
    getAccess(workspaceId),
  ])
  const words = brandWords(t)
  if (needsWelcome(brands, limited)) redirect(workspacePath(workspaceId, 'welcome'))
  const opening = openingBrand(brands)
  if (opening) redirect(brandPath(workspaceId, opening.id))
  const l = t.library

  const cards = await Promise.all(
    brands.map(async (brand) => {
      const [designs, projects] = await Promise.all([
        listDesigns(workspaceId, brand.id),
        listProjects(workspaceId, brand.id).catch(() => []),
      ])
      const latest = designs[0]
      const cover = latest ? await designCover(workspaceId, brand.id, latest.id).catch(() => null) : null
      const card: BrandCardData = {
        ...brand,
        designCount: designs.length,
        latest:
          latest && cover
            ? { src: designPictureSrc(workspaceId, brand.id, latest, cover), width: cover.width, height: cover.height }
            : null,
      }
      return { card, projects: projects.length, changedAt: latest?.updatedAt ?? '' }
    }),
  )
  const byName = sort === 'name'
  const shown = byName
    ? cards.toSorted((a, b) => a.card.name.localeCompare(b.card.name, locale))
    : cards.toSorted((a, b) => (a.changedAt < b.changedAt ? 1 : a.changedAt > b.changedAt ? -1 : 0))
  const statsOf = ({ card, projects }: (typeof cards)[number]) =>
    card.designCount === 0
      ? l.noDesignsCount
      : format(l.brandStats, {
          designs: designCount(locale, t, card.designCount),
          projects: counted(locale, t.projects.projectCount, projects),
        })

  if (brands.length === 0)
    return (
      <LibraryShell>
        <EmptyState
          art="cards"
          titleAs="h1"
          title={l.noBrands.title}
          line={l.noBrands.line}
          className="pt-16 md:pt-24"
        />
      </LibraryShell>
    )

  const adds = canAddBrand(role, limited)
  const here = workspacePath(workspaceId)
  return (
    <LibraryShell rulersTarget="#brands-grid">
      <NewBrandProvider>
        <PageHead title={words.title}>
          <SortMenu
            label={l.sort.label}
            picked={byName ? 'name' : 'latest'}
            orders={[
              { value: 'latest', label: l.sort.latest, href: here },
              { value: 'name', label: l.sort.name, href: `${here}?sort=name` },
            ]}
          />
          {adds && <NewBrandButton label={words.add} />}
        </PageHead>
        <ul
          id="brands-grid"
          aria-label={words.title}
          className="mt-6.5 grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-3"
        >
          {shown.map((entry, i) => (
            <li key={entry.card.id} className="rise min-w-0" style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
              <BrandCard
                workspaceId={workspaceId}
                brand={entry.card}
                stats={statsOf(entry)}
                words={{ nothingMade: l.brandNothingMade, makeFirstAd: l.makeFirstAd }}
              />
            </li>
          ))}
          {adds && (
            <li className="rise min-w-0" style={{ animationDelay: `${Math.min(cards.length, 12) * 40}ms` }}>
              <NewBrandCard
                action={addBrand.bind(null, workspaceId)}
                words={{
                  add: words.add,
                  line: l.newBrandLine,
                  start: l.start,
                  placeholder: l.startPlaceholder,
                  callIt: l.callIt,
                  change: l.change,
                  name: words.name,
                  create: l.create,
                  cancel: l.cancel,
                }}
              />
            </li>
          )}
        </ul>
      </NewBrandProvider>
    </LibraryShell>
  )
}
