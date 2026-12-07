'use client'

// A picked sticky note's settings (`mood-sticky-picked`): its colour, size, font style, whether its
// author shows, and More with lock and Delete.
import { useState } from 'react'

import type { BoardAction, NotePatch } from '@dazbee/editor/board'
import { type BoardNote, FONT_STYLES, NOTE_SIZES } from '@dazbee/schema'

import { CaretDownIcon, DotsThreeIcon, LockSimpleIcon, TrashIcon, UserIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BarButton, BarColours, BarDivider } from './settings-bar.tsx'

/** A bar button that opens a list, showing what is chosen. */
function dropTrigger(label: string, testId: string) {
  return (
    <button
      type="button"
      data-testid={testId}
      className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1 rounded-full ps-2.5 pe-2 text-[0.78125rem] font-semibold whitespace-nowrap text-text"
    >
      <span>{label}</span>
      <CaretDownIcon size={12} aria-hidden className="text-muted" />
    </button>
  )
}

export function StickySettings({
  note,
  onChange,
  run,
}: {
  note: BoardNote
  onChange: (patch: NotePatch) => void
  run: (action: BoardAction) => void
}) {
  const s = useMessages().board.settings
  const [open, setOpen] = useState<'size' | 'font' | 'more' | null>(null)
  const size = note.size ?? 'medium'
  const fontStyle = note.fontStyle ?? 'simple'
  const authorShown = note.authorHidden !== true
  const opener = (menu: 'size' | 'font' | 'more') => (next: boolean) => setOpen(next ? menu : null)
  const place = { side: 'bottom', align: 'start', sideOffset: 8 } as const
  return (
    <>
      <BarColours value={note.colour ?? 'yellow'} names={s.colours} onPick={(colour) => onChange({ colour })} />
      <BarDivider />
      <Menu
        open={open === 'size'}
        onOpenChange={opener('size')}
        label={s.size}
        place={place}
        trigger={dropTrigger(s.sizes[size], 'sticky-size')}
      >
        {NOTE_SIZES.map((next) => (
          <MenuItem key={next} label={s.sizes[next]} onSelect={() => onChange({ size: next })} />
        ))}
      </Menu>
      <Menu
        open={open === 'font'}
        onOpenChange={opener('font')}
        label={s.fontStyle}
        place={place}
        trigger={dropTrigger(s.fontStyles[fontStyle], 'sticky-font-style')}
      >
        {FONT_STYLES.map((next) => (
          <MenuItem key={next} label={s.fontStyles[next]} onSelect={() => onChange({ fontStyle: next })} />
        ))}
      </Menu>
      {note.author && (
        <>
          <BarDivider />
          <BarButton
            iconOnly
            icon={<UserIcon size={14} aria-hidden />}
            label={authorShown ? s.hideAuthor : s.showAuthor}
            pressed={authorShown}
            testId="sticky-author"
            onClick={() => onChange({ authorHidden: authorShown ? true : undefined })}
          />
        </>
      )}
      <Menu
        open={open === 'more'}
        onOpenChange={opener('more')}
        label={s.more}
        place={{ side: 'bottom', align: 'end', sideOffset: 8 }}
        trigger={
          <button
            type="button"
            aria-label={s.more}
            data-testid="sticky-more"
            className="grid size-8 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
          >
            <DotsThreeIcon size={16} />
          </button>
        }
      >
        <MenuItem label={note.locked ? s.unlock : s.lock} onSelect={() => run('lock')}>
          <span className="flex items-center gap-2">
            <LockSimpleIcon size={14} aria-hidden className="text-muted" />
            <span>{note.locked ? s.unlock : s.lock}</span>
          </span>
        </MenuItem>
        <MenuItem label={s.delete} danger onSelect={() => run('delete')}>
          <span className="flex items-center gap-2">
            <TrashIcon size={14} aria-hidden />
            <span>{s.delete}</span>
          </span>
        </MenuItem>
      </Menu>
    </>
  )
}
