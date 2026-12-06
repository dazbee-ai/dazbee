// A brand's templates (#54), as the Templates mock draws it: This brand / Every brand as a switch with
// the shape filters beside it, a card per template with its size, picture and name, Use <name> on
// the picture under the pointer, and a line at the bottom saying templates are saved from the editor.
// Picking one starts a design from it; each card's menu renames or deletes it (#159). A Reviewer sees
// the cards only: picking one starts nothing, and there is no menu. A member limited to some brands
// starts from a template for every brand, but its card has no menu.
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { shapeOf, type TemplateSummary } from '@dazbee/schema'

import {
  deleteTemplateAction,
  renameTemplateAction,
  startTemplate,
} from '@/app/w/[workspaceId]/brands/[brandId]/actions.ts'
import { AddressSwitch } from '@/components/library/address-switch.tsx'
import { FilterChips } from '@/components/library/filter-chips.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { PageHead } from '@/components/library/page-head.tsx'
import { SortMenu } from '@/components/library/pick-menu.tsx'
import { TileMenu } from '@/components/library/tile-menu.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { CopyIcon, DownloadSimpleIcon, InfoIcon, PencilSimpleIcon, TextAaIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { brandWords, counted, format, type Messages } from '@/lib/i18n/index.ts'
import { getLocale, getMessages } from '@/lib/i18n/server.ts'
import { getAccess, listBrands, listTemplates } from '@/lib/server/api.ts'
import { canChange, canChangeTemplate } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

const SHAPES = ['square', 'portrait', 'story', 'landscape'] as const
type Shape = (typeof SHAPES)[number]

function shapeKey(template: TemplateSummary): Shape {
  const shape = shapeOf(template.width, template.height)
  return shape === 'tall' ? 'story' : shape === 'wide' ? 'landscape' : shape
}

export default async function TemplatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; brandId: string }>
  searchParams: Promise<{ scope?: string; shape?: string; sort?: string }>
}) {
  const [{ workspaceId, brandId }, { scope, shape, sort }] = await Promise.all([params, searchParams])
  const [t, locale, brands, { role, limited }] = await Promise.all([
    getMessages(),
    getLocale(),
    listBrands(workspaceId),
    getAccess(workspaceId),
  ])
  const brand = brands.find((b) => b.id === brandId)
  if (!brand) notFound()
  const templates = await listTemplates(workspaceId, brand.id)
  const pickedScope = scope === 'workspace' ? 'workspace' : 'brand'
  const pickedShape = SHAPES.find((s) => s === shape) ?? null
  const byName = sort === 'name'
  const inScope = templates.filter((tpl) => tpl.scope === pickedScope)
  const filtered = pickedShape ? inScope.filter((tpl) => shapeKey(tpl) === pickedShape) : inScope
  const shown = byName ? filtered.toSorted((a, b) => a.name.localeCompare(b.name, locale)) : filtered
  const everyBrand = templates.filter((tpl) => tpl.scope === 'workspace').length

  const here = brandPath(workspaceId, brand.id, 'templates')
  const urlOf = (next: { scope?: string; shape?: Shape | null; sort?: string | null }) => {
    const query = new URLSearchParams()
    const s = next.scope ?? pickedScope
    const sh = next.shape === undefined ? pickedShape : next.shape
    const o = next.sort === undefined ? (byName ? 'name' : null) : next.sort
    if (s === 'workspace') query.set('scope', s)
    if (sh) query.set('shape', sh)
    if (o) query.set('sort', o)
    const qs = query.toString()
    return qs ? `${here}?${qs}` : here
  }
  const l = t.library
  const words = brandWords(t)
  const changes = canChange(role)
  const noneHere = inScope.length === 0

  return (
    <LibraryShell>
      <PageHead title={l.templates} {...(!noneHere && { meta: counted(locale, l.templateCount, inScope.length) })}>
        {!noneHere && (
          <SortMenu
            label={l.sort.label}
            picked={byName ? 'name' : 'latest'}
            orders={[
              { value: 'latest', label: l.sort.latest, href: urlOf({ sort: null }) },
              { value: 'name', label: l.sort.name, href: urlOf({ sort: 'name' }) },
            ]}
          />
        )}
      </PageHead>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <AddressSwitch
          label={l.templatesScope}
          picked={pickedScope}
          choices={[
            { value: 'brand', label: l.scopes.brand, href: urlOf({ scope: 'brand', shape: null }) },
            {
              value: 'workspace',
              label:
                noneHere && pickedScope === 'brand' && everyBrand > 0 ? (
                  <span className="inline-flex items-center gap-1.5">
                    {l.scopes.workspace}
                    <span className="font-mono text-micro">{everyBrand}</span>
                  </span>
                ) : (
                  l.scopes.workspace
                ),
              href: urlOf({ scope: 'workspace', shape: null }),
            },
          ]}
        />
        {!noneHere && (
          <>
            <span aria-hidden className="h-5.5 w-px bg-line" />
            <FilterChips
              label={l.filters}
              chips={[
                { label: l.scopes.all, href: urlOf({ shape: null }), on: pickedShape === null },
                ...SHAPES.map((s) => ({ label: l.shapes[s], href: urlOf({ shape: s }), on: pickedShape === s })),
              ]}
            />
          </>
        )}
      </div>

      {noneHere ? (
        <TemplatesEmpty
          t={t}
          brandName={brand.name}
          changes={changes}
          designsHref={brandPath(workspaceId, brand.id, 'designs')}
          everyBrandHref={pickedScope === 'brand' && everyBrand > 0 ? urlOf({ scope: 'workspace' }) : null}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          art="search"
          className="mt-12"
          title={format(l.noMatch.templates, { shape: pickedShape ? l.shapes[pickedShape] : '' })}
          line={l.noShape.line}
          action={
            <Link
              href={urlOf({ shape: null })}
              scroll={false}
              className={buttonStyles({ variant: 'outline', className: 'h-10' })}
            >
              {l.noMatch.allSizes}
            </Link>
          }
        />
      ) : (
        <>
          <ul aria-label={l.templates} className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3 xl:grid-cols-4">
            {shown.map((template, i) => {
              const card = (
                <TemplateCard
                  src={brandPath(workspaceId, brand.id, 'templates', template.id, 'thumbnail')}
                  template={template}
                  size={format(t.projects.hub.designSize, {
                    shape: l.shapes[shapeKey(template)],
                    w: template.width,
                    h: template.height,
                  })}
                  madeFor={template.scope === 'workspace' ? words.all : brand.name}
                  useLabel={format(l.useTemplate, { name: template.name })}
                  eager={i < 8}
                  starts={changes}
                />
              )
              return (
                <li
                  key={template.id}
                  data-template={template.id}
                  className="rise group/tile relative min-w-0"
                  style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}
                >
                  {changes ? (
                    <>
                      <form action={startTemplate.bind(null, workspaceId, brand.id, template.id)}>
                        <button
                          type="submit"
                          aria-label={format(l.useTemplate, { name: template.name })}
                          className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-[0.875rem] text-start focus-visible:outline-offset-4"
                        >
                          {card}
                        </button>
                      </form>
                      {canChangeTemplate(role, limited, template.scope) && (
                        <TileMenu
                          name={template.name}
                          rename={renameTemplateAction.bind(null, workspaceId, brand.id, template.id)}
                          remove={deleteTemplateAction.bind(null, workspaceId, brand.id, template.id)}
                        />
                      )}
                    </>
                  ) : (
                    <div className="flex flex-col gap-1.5">{card}</div>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="mt-7 flex items-center gap-2 text-ctl-sm text-muted">
            <InfoIcon size={16} aria-hidden className="shrink-0" />
            {l.templatesHint}
          </p>
        </>
      )}
    </LibraryShell>
  )
}

/** A template's size, picture and name, with Use <name> on the picture under the pointer. */
function TemplateCard({
  src,
  template,
  size,
  madeFor,
  useLabel,
  eager,
  starts,
}: {
  src: string
  template: TemplateSummary
  size: string
  madeFor: string
  useLabel: string
  /** Whether the picture loads at once, for the first rows. */
  eager: boolean
  /** Whether picking the card starts a design, so Use shows under the pointer. */
  starts: boolean
}) {
  return (
    <>
      <span className="truncate px-0.5 text-tiny leading-[1.45] text-muted">{size}</span>
      <span className="relative block aspect-[1/1.1] w-full overflow-hidden rounded-[0.875rem] border border-surface bg-surface transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:border-line-strong">
        <img
          src={src}
          alt=""
          width={template.width}
          height={template.height}
          loading={eager ? 'eager' : 'lazy'}
          className="absolute inset-0 size-full object-cover"
        />
        {starts && (
          <span
            aria-hidden
            className="pointer-events-none absolute start-1/2 bottom-3.5 inline-flex h-9 -translate-x-1/2 items-center rounded-full bg-text px-4 text-ctl-sm font-semibold whitespace-nowrap text-bg opacity-0 transition-opacity duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:opacity-100 group-focus-visible:opacity-100 rtl:translate-x-1/2"
          >
            {useLabel}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col px-0.5 leading-[1.3]">
        <span className="truncate text-body font-medium text-text">{template.name}</span>
        <span className="truncate text-ctl-sm text-muted">{madeFor}</span>
      </span>
    </>
  )
}

/** The page while this brand (or every brand) has no templates: how one is kept, and where to find it. */
function TemplatesEmpty({
  t,
  brandName,
  changes,
  designsHref,
  everyBrandHref,
}: {
  t: Messages
  brandName: string
  changes: boolean
  designsHref: string
  everyBrandHref: string | null
}) {
  const e = t.library.templatesEmpty
  const rows = [
    { icon: PencilSimpleIcon, label: t.library.rename },
    { icon: CopyIcon, label: t.library.duplicate },
    { icon: TextAaIcon, label: e.saveAsTemplate, on: true },
    { icon: DownloadSimpleIcon, label: e.export },
  ]
  return (
    <>
      <EmptyState
        row
        art="template"
        className="mt-7.5 rounded-3xl border border-line bg-card"
        title={e.title}
        line={changes ? format(e.line, { brand: brandName }) : t.library.review.noTemplates}
        action={
          <Link href={designsHref} className={buttonStyles({ variant: 'primary', className: 'h-10' })}>
            {e.action}
          </Link>
        }
        secondary={
          everyBrandHref && (
            <Link
              href={everyBrandHref}
              scroll={false}
              className={buttonStyles({ variant: 'outline', className: 'h-10' })}
            >
              {e.secondary}
            </Link>
          )
        }
      />
      {changes && (
        <div className="mt-6 flex items-center gap-6 max-sm:flex-col max-sm:items-start">
          <span className="w-30 text-tiny text-muted">{e.where}</span>
          <div aria-hidden className="flex w-62.5 flex-col rounded-[0.875rem] border border-line bg-card p-2">
            {rows.map(({ icon: Icon, label, on }) => (
              <span
                key={label}
                className={
                  on
                    ? 'flex h-9.5 items-center gap-2.5 rounded-[0.5625rem] bg-sel px-2.5 font-semibold text-accent-text'
                    : 'flex h-9.5 items-center gap-2.5 rounded-[0.5625rem] px-2.5'
                }
              >
                <Icon size={16} aria-hidden />
                {label}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
