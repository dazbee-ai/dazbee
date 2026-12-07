'use client'

// A picked colour swatch's settings (`mood-swatch-picked`): its colour and hex code, which open a
// picker with the brand kit's colours first, its name, Copy hex, lock and Delete.
import * as Popover from '@radix-ui/react-popover'
import { useEffect, useState } from 'react'

import type { BoardAction, NotePatch } from '@dazbee/editor/board'
import { type BoardNote, inBrandRoleOrder } from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { CopyIcon, LockSimpleIcon, PencilSimpleIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { hexOf, parseHex } from '@/lib/colour.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BarButton, BarDivider } from './settings-bar.tsx'

/** Colours the picker offers after the brand kit's, as `#RRGGBB`. */
const PICKER_COLOURS = [
  '#1F2A44',
  '#2F5BD3',
  '#2E7D4F',
  '#F2B33D',
  '#E07A1F',
  '#C8553D',
  '#6B4BC8',
  '#F6EBD9',
  '#FFFFFF',
  '#8A8F8C',
  '#3A403C',
  '#000000',
] as const

/** The most characters a swatch's name holds. */
const NAME_MOST = 60

const POP =
  'pop-in z-40 w-64 rounded-[0.875rem] border border-line-strong bg-bg p-3 outline-none data-[state=closed]:hidden'

export function SwatchSettings({
  workspaceId,
  brandId,
  swatch,
  openPicker,
  onPickerShown,
  onChange,
  run,
}: {
  workspaceId: string
  brandId: string
  swatch: BoardNote
  /** Opens the picker as the bar shows: the swatch was just made. */
  openPicker: boolean
  /** Told once the picker has opened for a swatch just made, so it opens only that once. */
  onPickerShown: () => void
  onChange: (patch: NotePatch) => void
  run: (action: BoardAction) => void
}) {
  const t = useMessages()
  const s = t.board.settings
  const roles = t.editor.brandKit.brandRoles
  const kit = useBrandKit(workspaceId, brandId)
  const kitColours = inBrandRoleOrder('color', kit?.colors ?? [])
  const [open, setOpen] = useState<'colour' | 'name' | null>(openPicker ? 'colour' : null)
  const [hexDraft, setHexDraft] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState(swatch.text)
  const hex = swatch.ink ?? ''
  useEffect(() => {
    if (openPicker) onPickerShown()
  }, [openPicker, onPickerShown])
  const locked = swatch.locked === true
  const pick = (next: string) => onChange({ ink: hexOf(next).toUpperCase() })
  const chip = (colour: string, label: string, key: string) => (
    <button
      key={key}
      type="button"
      aria-label={label}
      aria-pressed={colour === hex}
      title={`${label} · ${colour}`}
      onClick={() => pick(colour)}
      className={cn(
        'h-7 cursor-pointer rounded-[0.5rem] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]',
        colour === hex && 'outline-2 outline-offset-2 outline-accent',
      )}
      style={{ backgroundColor: colour }}
    />
  )
  return (
    <>
      <Popover.Root open={open === 'colour'} onOpenChange={(next) => setOpen(next ? 'colour' : null)}>
        <Popover.Trigger asChild>
          <button
            type="button"
            data-testid="swatch-colour"
            aria-label={s.ink}
            className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full ps-1 pe-2.5 font-mono text-[0.71875rem] font-medium text-text"
          >
            <span aria-hidden className="size-6 rounded-full border border-line" style={{ backgroundColor: hex }} />
            <span>{hex}</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="bottom" align="start" sideOffset={8} className={POP} data-testid="swatch-picker">
            {kitColours.length > 0 && (
              <>
                <p className="mb-1.5 text-caption font-semibold text-muted">{s.brandKit}</p>
                <div className="mb-3 grid grid-cols-6 gap-1.5">
                  {kitColours.map((entry) =>
                    chip(hexOf(entry.value).toUpperCase(), kitEntryName(roles, 'color', entry), entry.token),
                  )}
                </div>
              </>
            )}
            <p className="mb-1.5 text-caption font-semibold text-muted">{s.moreColours}</p>
            <div className="mb-3 grid grid-cols-6 gap-1.5">
              {PICKER_COLOURS.map((colour) => chip(colour, colour, colour))}
            </div>
            <label className="flex items-center gap-2 text-caption text-muted">
              <span>{s.hex}</span>
              <input
                value={hexDraft ?? hex}
                spellCheck={false}
                name="swatch-hex"
                data-testid="swatch-hex"
                onChange={(event) => setHexDraft(event.target.value)}
                onBlur={() => setHexDraft(null)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  const parsed = parseHex(hexDraft ?? hex)
                  if (parsed) pick(parsed)
                  setHexDraft(null)
                }}
                className="h-7 min-w-0 flex-1 rounded-[0.5rem] border border-line bg-surface px-2 font-mono text-small text-text outline-none focus:border-accent"
              />
            </label>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <BarDivider />
      <Popover.Root
        open={open === 'name'}
        onOpenChange={(next) => {
          setOpen(next ? 'name' : null)
          setNameDraft(swatch.text)
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={locked}
            data-testid="swatch-name"
            className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full ps-2.5 pe-3 text-[0.78125rem] font-medium text-text disabled:cursor-default disabled:opacity-40"
          >
            <PencilSimpleIcon size={14} aria-hidden />
            <span className="max-w-32 truncate">{swatch.text || s.name}</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="bottom" align="start" sideOffset={8} className={POP}>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                onChange({ text: nameDraft.trim() })
                setOpen(null)
              }}
            >
              <input
                autoFocus
                value={nameDraft}
                maxLength={NAME_MOST}
                placeholder={s.namePlaceholder}
                aria-label={s.name}
                name="swatch-name"
                data-testid="swatch-name-field"
                onChange={(event) => setNameDraft(event.target.value)}
                className="h-8 w-full rounded-[0.5rem] border border-line bg-surface px-2 text-small text-text outline-none focus:border-accent"
              />
            </form>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <BarButton
        iconOnly
        icon={<CopyIcon size={14} aria-hidden />}
        label={s.copyHex}
        testId="swatch-copy-hex"
        onClick={() => void navigator.clipboard?.writeText(hex).catch(() => undefined)}
      />
      <BarDivider />
      <BarButton
        iconOnly
        icon={<LockSimpleIcon size={14} aria-hidden />}
        label={locked ? s.unlock : s.lock}
        pressed={locked}
        testId="swatch-lock"
        onClick={() => run('lock')}
      />
      <BarButton
        iconOnly
        icon={<TrashIcon size={14} aria-hidden />}
        label={s.delete}
        testId="swatch-delete"
        onClick={() => run('delete')}
      />
    </>
  )
}
