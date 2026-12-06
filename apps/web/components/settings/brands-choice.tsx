'use client'

// The brands an Editor or Reviewer may see: All brands, or the brands ticked. In the Invite form it is a
// choice of the two with the workspace's brands as chips to tick under Chosen brands (`BrandsChoice`); on a
// member's row it is a bordered pill with a folder icon opening `"Brands {Name} may see"` (`BrandsMenu`).
import { useState } from 'react'

import type { BrandSummary, MemberBrands } from '@dazbee/schema'

import { CaretDownIcon, CheckIcon, FolderIcon } from '@/components/ui/icons.tsx'
import { MENU_ITEM } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem, MenuRadio, MenuRadios } from '@/components/ui/menu.tsx'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** A choice of brands: every brand, or those ticked, kept while every brand is picked so they come back. */
export interface BrandsPick {
  all: boolean
  ticked: string[]
}

const MODES = ['all', 'chosen'] as const

const pickOf = (brandIds: MemberBrands): BrandsPick =>
  brandIds ? { all: false, ticked: brandIds } : { all: true, ticked: [] }

const brandIdsOf = (pick: BrandsPick): MemberBrands => (pick.all ? null : pick.ticked)

const sameBrands = (a: MemberBrands, b: MemberBrands) =>
  a === null || b === null ? a === b : a.length === b.length && a.every((id) => b.includes(id))

const toggled = (pick: BrandsPick, brands: BrandSummary[], brandId: string): BrandsPick => ({
  all: false,
  ticked: brands
    .map((brand) => brand.id)
    .filter((id) => (id === brandId ? !pick.ticked.includes(id) : pick.ticked.includes(id))),
})

/** The words a member's brands go by: All brands, their names, or No brands. */
export function brandsLabel(
  brandIds: MemberBrands,
  brands: BrandSummary[],
  words: { all: string; none: string; comma: string },
) {
  if (!brandIds) return words.all
  const names = brands.filter((brand) => brandIds.includes(brand.id)).map((brand) => brand.name)
  return names.length > 0 ? names.join(words.comma) : words.none
}

/** The brands choice in the Invite form: All brands or Chosen brands, and under Chosen the brands to tick. */
export function BrandsChoice({
  brands,
  pick,
  onPick,
}: {
  brands: BrandSummary[]
  pick: BrandsPick
  onPick: (pick: BrandsPick) => void
}) {
  const b = useMessages().settings.brands
  return (
    <div className="flex flex-col gap-2" data-testid="brands-choice">
      <RadioGroup
        label={b.label}
        options={MODES}
        value={pick.all ? 'all' : 'chosen'}
        onPick={(mode) => onPick({ ...pick, all: mode === 'all' })}
        className="inline-grid grid-flow-col gap-0.5 self-start rounded-full bg-surface p-[3px]"
      >
        <Radio
          value="all"
          className="grid h-7.5 cursor-pointer place-items-center rounded-full px-3 text-[0.8125rem] font-medium text-muted transition-colors hover:text-text aria-checked:bg-card aria-checked:font-semibold aria-checked:text-text aria-checked:ring-1 aria-checked:ring-line"
        >
          {b.all}
        </Radio>
        <Radio
          value="chosen"
          className="grid h-7.5 cursor-pointer place-items-center rounded-full px-3 text-[0.8125rem] font-medium text-muted transition-colors hover:text-text aria-checked:bg-card aria-checked:font-semibold aria-checked:text-text aria-checked:ring-1 aria-checked:ring-line"
        >
          {b.chosen}
        </Radio>
      </RadioGroup>
      {!pick.all && (
        <div role="group" aria-label={b.chosen} className="flex flex-wrap gap-1.5">
          {brands.map((brand) => {
            const on = pick.ticked.includes(brand.id)
            return (
              <button
                key={brand.id}
                type="button"
                aria-pressed={on}
                data-brand={brand.id}
                onClick={() => onPick(toggled(pick, brands, brand.id))}
                className={cn(
                  'inline-flex h-8 max-w-64 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors',
                  on
                    ? 'border-accent bg-accent-soft text-text'
                    : 'border-line bg-bg text-muted hover:border-line-strong hover:text-text',
                )}
              >
                {on && <CheckIcon size={13} weight="bold" aria-hidden className="shrink-0 text-accent" />}
                <span className="truncate">{brand.name}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * A member's brands on their row: bordered pill with folder icon opening "Brands {Name} may see",
 * All brands / Chosen brands radios, indented brand checkboxes, and Save when changed.
 */
export function BrandsMenu({
  brands,
  brandIds,
  name,
  busy,
  onSave,
}: {
  brands: BrandSummary[]
  brandIds: MemberBrands
  name: string
  busy: boolean
  onSave: (brandIds: MemberBrands) => void
}) {
  const s = useMessages().settings
  const b = s.brands
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState(() => pickOf(brandIds))
  const firstName = name.trim().split(/\s+/)[0] || name
  const label = format(b.of, { name: firstName })
  const shown = brandsLabel(brandIds, brands, b)
  const next = brandIdsOf(pick)
  const changed = !sameBrands(next, brandIds)

  return (
    <Menu
      trigger={
        <button
          type="button"
          disabled={busy}
          aria-label={`${label}: ${shown}`}
          data-testid="member-brands"
          className="studio-ghost inline-flex h-8.5 max-w-56 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-transparent px-3 text-[0.8125rem] font-medium text-text hover:border-line-strong disabled:opacity-50"
        >
          <FolderIcon size={14} aria-hidden className="shrink-0 text-muted" />
          <span className="truncate">{shown}</span>
          <CaretDownIcon size={12} aria-hidden className="shrink-0 text-muted" />
        </button>
      }
      open={open}
      onOpenChange={(opening) => {
        if (opening) setPick(pickOf(brandIds))
        setOpen(opening)
      }}
      label={label}
      place={{ side: 'bottom', align: 'end', sideOffset: 6, collisionPadding: 12 }}
      className="w-70 p-2.5"
    >
      <p className="px-2 pt-0.5 pb-1.5 text-[0.875rem] font-semibold text-text">{label}</p>
      <MenuRadios
        value={pick.all ? 'all' : 'chosen'}
        label={label}
        onValueChange={(mode) => setPick({ ...pick, all: mode === 'all' })}
      >
        {MODES.map((mode) => {
          const active = (mode === 'all') === pick.all
          return (
            <MenuRadio
              key={mode}
              value={mode}
              label={b[mode]}
              stayOpen
              data-mode={mode}
              className={cn(MENU_ITEM, 'justify-start gap-2.5', active && 'bg-surface font-medium text-text')}
            >
              <span
                aria-hidden
                className={cn(
                  'grid size-4 shrink-0 place-items-center rounded-full border',
                  active ? 'border-accent' : 'border-line-strong',
                )}
              >
                {active && <span className="size-2 rounded-full bg-accent" />}
              </span>
              <span>{b[mode]}</span>
            </MenuRadio>
          )
        })}
      </MenuRadios>
      {!pick.all && (
        <div className="mt-1 flex flex-col gap-0.5 ps-6">
          {brands.map((brand) => {
            const on = pick.ticked.includes(brand.id)
            return (
              <MenuItem
                key={brand.id}
                label={brand.name}
                checked={on}
                keepOpen
                onSelect={() => setPick(toggled(pick, brands, brand.id))}
                className="h-8 justify-start gap-2.5"
              >
                <span
                  aria-hidden
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded-[0.25rem] border',
                    on ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-transparent',
                  )}
                >
                  {on && <CheckIcon size={11} weight="bold" />}
                </span>
                <span className="truncate">{brand.name}</span>
              </MenuItem>
            )
          })}
        </div>
      )}
      {changed && (
        <>
          <MenuDivider />
          <MenuItem
            label={s.save}
            why={next?.length === 0 ? b.noneChosen : null}
            testId="member-brands-save"
            onSelect={() => onSave(next)}
          />
        </>
      )}
    </Menu>
  )
}
