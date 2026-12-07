'use client'

// The brand kit form's colours: the brand roles first, each set or not yet set, then the brand's own
// colours, each with its name and value. Down the editor's flyout they are rows; on the Brand kit page
// they are swatches side by side, each named with its value under it.
import {
  type BrandColor,
  type BrandKit,
  type BrandRole,
  brandRoleOf,
  brandRolesOf,
  freeToken,
  kitIsFull,
  withBrandRole,
  withoutBrandRole,
} from '@dazbee/schema'

import { CheckIcon, PaintBucketIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON, FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf, hexText, parseHex } from '@/lib/colour.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { field, heading, iconButton, type KitBinding } from './kit-parts.ts'

/** One row of the form: a role, set (`entry`) or not, or a colour of the brand's own and its place among them. */
type Row = { role: BrandRole; entry: BrandColor | undefined } | { role?: undefined; entry: BrandColor; n: number }

const SWATCH =
  'h-16 w-12 shrink-0 cursor-pointer rounded-[0.75rem] border border-line-strong bg-transparent p-0 [&::-webkit-color-swatch]:rounded-[0.6875rem] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-moz-color-swatch]:rounded-[0.6875rem] [&::-moz-color-swatch]:border-0'
/**
 * The colour an unset role's picker opens on: a grey, so picking black or white, as a Text or
 * Background role often is, is a change the picker reports.
 */
const UNSET_PICK = '#808080FF'
/** An unset role's swatch: a dashed outline with nothing in it, which picking a colour fills. */
const EMPTY_SWATCH =
  'border-dashed [&::-webkit-color-swatch]:opacity-0 [&::-moz-color-swatch]:opacity-0 hover:border-accent'

export function KitColours({
  kit,
  change,
  binding,
  section,
  wide = false,
}: {
  kit: BrandKit
  change: (next: BrandKit) => void
  binding: KitBinding | undefined
  section: string
  wide?: boolean
}) {
  const t = useMessages().editor.brandKit
  const own = kit.colors.filter((c) => !brandRoleOf('color', c.token))
  // A full kit offers no place it can't fill: no role that isn't set, and no Add.
  const full = kitIsFull(kit, 'color')
  const roles = brandRolesOf(kit, 'color').filter((r) => r.entry || !full)
  const rows: Row[] = [...roles, ...own.map((entry, i) => ({ entry, n: i + 1 }))]
  const add = () => {
    const name = format(t.newColor, { n: own.length + 1 })
    change({ ...kit, colors: [...kit.colors, { token: freeToken(kit, name), name, value: '#000000FF' }] })
  }

  if (wide)
    return (
      <section key="colours" aria-labelledby="kit-colors" className={section}>
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="kit-colors" className="text-ctl-lg font-semibold text-text">
            {t.colors}
          </h3>
          {kit.colors.length > 0 && (
            <span className="font-mono text-label text-muted tabular-nums">{kit.colors.length}</span>
          )}
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-4">
          {rows.map((row) => (
            <ColourTile key={row.role ?? row.entry.token} row={row} kit={kit} change={change} />
          ))}
          {!full && (
            <li>
              <button
                type="button"
                aria-label={t.addColor}
                title={t.addColor}
                onClick={add}
                className={cn(
                  'grid size-19 cursor-pointer place-items-center rounded-xl border border-dashed border-line-strong text-muted transition-colors duration-[var(--chrome-fast)] hover:border-accent hover:text-text',
                  FOCUS_RING,
                )}
              >
                <PlusIcon size={16} aria-hidden />
              </button>
            </li>
          )}
        </ul>
      </section>
    )

  return (
    <section key="colours" aria-labelledby="kit-colors" className={section}>
      <h3 id="kit-colors" className={heading}>
        {t.colors}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <ColourRow key={row.role ?? row.entry.token} row={row} kit={kit} change={change} binding={binding} />
        ))}
      </ul>
      {!full && (
        <button type="button" onClick={add} className={DASHED_BUTTON}>
          <PlusIcon size={13} aria-hidden />
          {t.addColor}
        </button>
      )}
    </section>
  )
}

/**
 * A colour's swatch, name and hex value, its binding button in the editor, and its remove button.
 * A role's name is fixed; an unset role shows an empty swatch and hex field, either of which sets it.
 */
function ColourRow({
  row,
  kit,
  change,
  binding,
}: {
  row: Row
  kit: BrandKit
  change: (next: BrandKit) => void
  binding: KitBinding | undefined
}) {
  const t = useMessages().editor.brandKit
  const { entry, role } = row
  const name = role ? t.brandRoles[role] : row.entry.name
  const token = role ?? row.entry.token
  const on = entry ? (binding?.follows('color', token) ?? false) : false
  /** The kit with this colour's value, or its name, changed. */
  const set = (patch: Partial<BrandColor>) => {
    if (role && patch.value) return change(withBrandRole(kit, 'color', role, patch.value))
    change({ ...kit, colors: kit.colors.map((c) => (c.token === token ? { ...c, ...patch } : c)) })
  }
  const remove = () =>
    change(
      role ? withoutBrandRole(kit, 'color', role) : { ...kit, colors: kit.colors.filter((c) => c.token !== token) },
    )

  return (
    <li data-token={token} data-set={entry ? undefined : 'no'} className="flex items-start gap-1.5">
      <input
        name="colour"
        type="color"
        value={hexOf(entry?.value ?? UNSET_PICK)}
        aria-label={format(t.pick, { name })}
        onChange={(e) => set({ value: `${e.target.value}${entry?.value.slice(7) ?? 'FF'}`.toUpperCase() })}
        className={cn(SWATCH, !entry && EMPTY_SWATCH)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {role ? (
          <span className="flex h-8 items-center px-2 text-small font-medium">{name}</span>
        ) : (
          <input
            name="colour-name"
            key={`name-${name}`}
            defaultValue={name}
            aria-label={format(t.colorName, { n: row.n })}
            maxLength={60}
            onBlur={(e) =>
              e.target.value.trim() && e.target.value.trim() !== name && set({ name: e.target.value.trim() })
            }
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={field}
          />
        )}
        <input
          name="colour-hex"
          key={`hex-${entry?.value ?? ''}`}
          defaultValue={entry ? hexText(entry.value) : ''}
          placeholder={entry ? undefined : t.notSet}
          aria-label={format(t.colorValue, { name })}
          spellCheck={false}
          onBlur={(e) => {
            const value = parseHex(e.target.value)
            if (value && value !== entry?.value) set({ value })
            else e.target.value = entry ? hexText(entry.value) : ''
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className={cn(field, 'h-7 font-mono text-tiny uppercase placeholder:font-sans placeholder:normal-case')}
        />
      </div>
      {binding && entry && (
        <button
          type="button"
          aria-label={format(on ? t.unbind : t.apply, { name })}
          aria-pressed={on}
          disabled={!binding.canColor}
          onClick={() => binding.apply('color', token)}
          className={iconButton}
        >
          {on ? <CheckIcon size={15} aria-hidden /> : <PaintBucketIcon size={15} aria-hidden />}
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

/** The Brand kit page's swatch for one colour: the swatch opens the picker, its name and hex sit under it, and a remove button shows over it on hover. An unset role is a dashed swatch with the role's name. */
function ColourTile({ row, kit, change }: { row: Row; kit: BrandKit; change: (next: BrandKit) => void }) {
  const t = useMessages().editor.brandKit
  const { entry, role } = row
  const name = role ? t.brandRoles[role] : row.entry.name
  const token = role ?? row.entry.token
  /** The kit with this colour's value, or its name, changed. */
  const set = (patch: Partial<BrandColor>) => {
    if (role && patch.value) return change(withBrandRole(kit, 'color', role, patch.value))
    change({ ...kit, colors: kit.colors.map((c) => (c.token === token ? { ...c, ...patch } : c)) })
  }
  const remove = () =>
    change(
      role ? withoutBrandRole(kit, 'color', role) : { ...kit, colors: kit.colors.filter((c) => c.token !== token) },
    )
  const quiet =
    'h-5 w-full min-w-0 rounded-[0.3125rem] border border-transparent bg-transparent px-1 -mx-1 hover:border-line focus:border-accent focus:outline-none'

  return (
    <li data-token={token} data-set={entry ? undefined : 'no'} className="group relative flex w-19 flex-col gap-1">
      <input
        name="colour"
        type="color"
        value={hexOf(entry?.value ?? UNSET_PICK)}
        aria-label={format(t.pick, { name })}
        title={format(t.pick, { name })}
        onChange={(e) => set({ value: `${e.target.value}${entry?.value.slice(7) ?? 'FF'}`.toUpperCase() })}
        className={cn(
          'size-19 cursor-pointer rounded-xl border border-line-strong bg-transparent p-0 [&::-moz-color-swatch]:rounded-[0.6875rem] [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-[0.6875rem] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0',
          FOCUS_RING,
          !entry && EMPTY_SWATCH,
        )}
      />
      {entry && (
        <button
          type="button"
          aria-label={format(t.remove, { name })}
          title={format(t.remove, { name })}
          onClick={remove}
          className="absolute -end-1.5 -top-1.5 grid size-6 cursor-pointer place-items-center rounded-full border border-line-strong bg-card text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
        >
          <XIcon size={11} aria-hidden />
        </button>
      )}
      <div className="mt-0.5 flex flex-col">
        {role ? (
          <span className={cn('truncate text-small', entry ? 'text-text' : 'text-muted')}>{name}</span>
        ) : (
          <input
            name="colour-name"
            key={`name-${name}`}
            defaultValue={name}
            aria-label={format(t.colorName, { n: row.n })}
            maxLength={60}
            onBlur={(e) =>
              e.target.value.trim() && e.target.value.trim() !== name && set({ name: e.target.value.trim() })
            }
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={cn(quiet, 'text-small text-text')}
          />
        )}
        {entry && (
          <input
            name="colour-hex"
            key={`hex-${entry.value}`}
            defaultValue={hexText(entry.value)}
            aria-label={format(t.colorValue, { name })}
            spellCheck={false}
            onBlur={(e) => {
              const value = parseHex(e.target.value)
              if (value && value !== entry.value) set({ value })
              else e.target.value = hexText(entry.value)
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={cn(quiet, 'font-mono text-micro text-muted uppercase')}
          />
        )}
      </div>
    </li>
  )
}
