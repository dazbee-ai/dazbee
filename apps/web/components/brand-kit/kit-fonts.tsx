'use client'

// The brand kit form's fonts: the brand roles first, each set or not yet set, then the brand's own
// fonts, each with its name and family. Down the editor's flyout they are rows; on the Brand kit page
// each is a specimen, its family drawn in its own face.
import { useMemo } from 'react'

import {
  type BrandFont,
  type BrandKit,
  type BrandRole,
  brandRoleOf,
  brandRolesOf,
  type FontFamily,
  freeToken,
  kitIsFull,
  withBrandRole,
  withoutBrandRole,
  withoutKitFont,
} from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { CheckIcon, PlusIcon, TextAaIcon, XIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { FontPreview } from './font-preview.tsx'
import { field, heading, iconButton, type KitBinding } from './kit-parts.ts'
import { fontsToUpload, UnmatchedFonts } from './unmatched-fonts.tsx'

/** Where the Brand kit page's specimens draw their families from. */
export interface KitFontsWide {
  workspaceId: string
  brandId: string
  catalog: FontFamily[]
  /** The fonts the brand's site uses that the catalog lacks, for the person to upload. */
  unmatched: readonly string[]
  /** Fetches the catalog again once a font is uploaded. */
  refreshCatalog: () => Promise<void>
}

/** One row of the form: a role, set (`entry`) or not, or a font of the brand's own and its place among them. */
type Row = { role: BrandRole; entry: BrandFont | undefined } | { role?: undefined; entry: BrandFont; n: number }

export function KitFonts({
  kit,
  change,
  binding,
  section,
  families,
  wide,
}: {
  kit: BrandKit
  change: (next: BrandKit) => void
  binding: KitBinding | undefined
  section: string
  families: string[]
  /** Laid out as specimens on the Brand kit page. */
  wide?: KitFontsWide | undefined
}) {
  const t = useMessages().editor.brandKit
  const own = kit.fonts.filter((f) => !brandRoleOf('font', f.token))
  // A full kit offers no place it can't fill: no role that isn't set, and no Add.
  const full = kitIsFull(kit, 'font')
  const roles = brandRolesOf(kit, 'font').filter((r) => r.entry || !full)
  const rows: Row[] = [...roles, ...own.map((entry, i) => ({ entry, n: i + 1 }))]
  const add = () => {
    const name = format(t.newFont, { n: own.length + 1 })
    change({
      ...kit,
      fonts: [...kit.fonts, { token: freeToken(kit, name), name, family: families[0] ?? 'Noto Sans' }],
    })
  }

  if (wide)
    return (
      <section key="fonts" aria-labelledby="kit-fonts" className={section}>
        <h3 id="kit-fonts" className={heading}>
          {t.fonts}
        </h3>
        <ul className="flex flex-col gap-2.5">
          {rows.map((row) => (
            <FontSpecimen
              key={row.role ?? row.entry.token}
              row={row}
              kit={kit}
              change={change}
              families={families}
              wide={wide}
            />
          ))}
        </ul>
        <UnmatchedFonts
          workspaceId={wide.workspaceId}
          brandId={wide.brandId}
          kit={kit}
          change={change}
          fonts={fontsToUpload(wide.unmatched, wide.catalog)}
          onUploaded={wide.refreshCatalog}
        />
        {!full && (
          <Button variant="secondary" size="md" onClick={add} className="self-start ps-3">
            <PlusIcon size={14} aria-hidden />
            {t.addFont}
          </Button>
        )}
      </section>
    )

  return (
    <section key="fonts" aria-labelledby="kit-fonts" className={section}>
      <h3 id="kit-fonts" className={heading}>
        {t.fonts}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <FontRow
            key={row.role ?? row.entry.token}
            row={row}
            kit={kit}
            change={change}
            binding={binding}
            families={families}
          />
        ))}
      </ul>
      {!full && (
        <button type="button" onClick={add} className={DASHED_BUTTON}>
          <PlusIcon size={13} aria-hidden />
          {t.addFont}
        </button>
      )}
    </section>
  )
}

/**
 * A font's name and family, its binding button in the editor, and its remove button. A role's name
 * is fixed; an unset role's family reads Not set until one is picked.
 */
function FontRow({
  row,
  kit,
  change,
  binding,
  families,
}: {
  row: Row
  kit: BrandKit
  change: (next: BrandKit) => void
  binding: KitBinding | undefined
  families: string[]
}) {
  const t = useMessages().editor.brandKit
  const { entry, role } = row
  const name = role ? t.brandRoles[role] : row.entry.name
  const token = role ?? row.entry.token
  const on = entry ? (binding?.follows('font', token) ?? false) : false
  /** The kit with this font's family, or its name, changed. */
  const set = (patch: Partial<BrandFont>) => {
    if (role && patch.family) return change(withBrandRole(kit, 'font', role, patch.family))
    change({ ...kit, fonts: kit.fonts.map((f) => (f.token === token ? { ...f, ...patch } : f)) })
  }
  const remove = () => change(role ? withoutBrandRole(kit, 'font', role) : withoutKitFont(kit, token))
  const entryFamily = entry?.family
  const options = useMemo(
    () =>
      (entryFamily ? [...new Set([entryFamily, ...families])] : families).map((family) => ({
        value: family,
        label: family,
      })),
    [entryFamily, families],
  )

  return (
    <li data-token={token} data-set={entry ? undefined : 'no'} className="flex items-start gap-1.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {role ? (
          <span className="flex h-8 items-center px-2 text-small font-medium">{name}</span>
        ) : (
          <input
            name="font-name"
            key={`name-${name}`}
            defaultValue={name}
            aria-label={format(t.fontName, { n: row.n })}
            maxLength={60}
            onBlur={(e) =>
              e.target.value.trim() && e.target.value.trim() !== name && set({ name: e.target.value.trim() })
            }
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={field}
          />
        )}
        <Select
          name="font-family"
          label={format(t.fontFamily, { name })}
          value={entry?.family ?? ''}
          placeholder={t.notSet}
          options={options}
          onChange={(family) => set({ family })}
          className="h-7 bg-bg/40 px-2 text-tiny"
        />
      </div>
      {binding && entry && (
        <button
          type="button"
          aria-label={format(on ? t.unbind : t.apply, { name })}
          aria-pressed={on}
          disabled={!binding.canFont}
          onClick={() => binding.apply('font', token)}
          className={iconButton}
        >
          {on ? <CheckIcon size={15} aria-hidden /> : <TextAaIcon size={15} aria-hidden />}
        </button>
      )}
      {entry && (
        <button type="button" aria-label={format(t.remove, { name })} onClick={remove} className={iconButton}>
          <XIcon size={13} aria-hidden />
        </button>
      )}
    </li>
  )
}

/**
 * The Brand kit page's specimen for one font: its name and family over the family drawn in its own
 * face, the family a dropdown. An unset role is a dashed row with the role's name that opens the
 * families to pick from.
 */
function FontSpecimen({
  row,
  kit,
  change,
  families,
  wide,
}: {
  row: Row
  kit: BrandKit
  change: (next: BrandKit) => void
  families: string[]
  wide: KitFontsWide
}) {
  const t = useMessages().editor.brandKit
  const { entry, role } = row
  const name = role ? t.brandRoles[role] : row.entry.name
  const token = role ?? row.entry.token
  const set = (patch: Partial<BrandFont>) => {
    if (role && patch.family) return change(withBrandRole(kit, 'font', role, patch.family))
    change({ ...kit, fonts: kit.fonts.map((f) => (f.token === token ? { ...f, ...patch } : f)) })
  }
  const remove = () => change(role ? withoutBrandRole(kit, 'font', role) : withoutKitFont(kit, token))
  const entryFamily = entry?.family
  const choices = useMemo(
    () =>
      (entryFamily ? [...new Set([entryFamily, ...families])] : families).map((family) => ({
        value: family,
        label: family,
      })),
    [entryFamily, families],
  )

  if (!entry)
    return (
      <li data-token={token} data-set="no" className="relative">
        <TextAaIcon
          size={22}
          aria-hidden
          className="pointer-events-none absolute inset-s-4 top-1/2 -translate-y-1/2 text-subtle"
        />
        <Select
          name="font-family"
          label={format(t.fontFamily, { name })}
          value=""
          placeholder={name}
          options={choices}
          onChange={(family) => set({ family })}
          className="h-13 w-full rounded-xl border-dashed border-line-strong ps-13 pe-4 text-body hover:border-accent"
        />
      </li>
    )

  const family = wide.catalog.find((f) => f.family === entry.family)
  return (
    <li data-token={token} className="group flex min-w-0 flex-col gap-1.5 rounded-xl bg-surface px-3.5 pt-2 pb-3">
      <div className="flex min-w-0 items-center gap-1">
        {role ? (
          <span className="shrink-0 font-mono text-micro text-muted">{name}</span>
        ) : (
          <input
            name="font-name"
            key={`name-${name}`}
            defaultValue={name}
            aria-label={format(t.fontName, { n: row.n })}
            maxLength={60}
            size={Math.max(name.length, 4)}
            onBlur={(e) =>
              e.target.value.trim() && e.target.value.trim() !== name && set({ name: e.target.value.trim() })
            }
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="-ms-1 h-6 min-w-0 rounded-[0.3125rem] border border-transparent bg-transparent px-1 font-mono text-micro text-muted hover:border-line focus:border-accent focus:text-text focus:outline-none"
          />
        )}
        <span aria-hidden className="font-mono text-micro text-subtle">
          ·
        </span>
        <Select
          name="font-family"
          label={format(t.fontFamily, { name })}
          value={entry.family}
          options={choices}
          onChange={(family) => set({ family })}
          className="h-6 w-auto max-w-56 border-transparent px-1 font-mono text-micro text-muted hover:border-line"
        />
        <button
          type="button"
          aria-label={format(t.remove, { name })}
          title={format(t.remove, { name })}
          onClick={remove}
          className={cn(
            'ms-auto grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-hover hover:text-text focus-visible:opacity-100',
          )}
        >
          <XIcon size={11} aria-hidden />
        </button>
      </div>
      {family ? (
        <FontPreview workspaceId={wide.workspaceId} brandId={wide.brandId} family={family} big />
      ) : (
        <span className="truncate text-heading-lg leading-8 font-semibold tracking-tight">{entry.family}</span>
      )}
    </li>
  )
}
