'use client'

// A picked text item's settings (`mood-text-picked`): its text style, font style, colour, bold,
// italic, strike, list and alignment, and More with lock and Delete.
import { useState } from 'react'

import type { BoardAction, NotePatch } from '@dazbee/editor/board'
import { type BoardNote, FONT_STYLES, TEXT_STYLES } from '@dazbee/schema'

import { DotsThreeIcon, LockSimpleIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { NoteMarks } from './note-marks.tsx'
import { BarDivider, dropTrigger } from './settings-bar.tsx'

/** The colours a text item's words take, as `#RRGGBB`; the theme's text colour is none of them. */
const TEXT_INKS = {
  ink: '#1F2A44',
  red: '#C8553D',
  orange: '#E07A1F',
  green: '#2E7D4F',
  blue: '#2F5BD3',
  purple: '#6B4BC8',
} as const

type Open = 'style' | 'font' | 'ink' | 'more' | null

export function TextSettings({
  note,
  onChange,
  run,
}: {
  note: BoardNote
  onChange: (patch: NotePatch) => void
  run: (action: BoardAction) => void
}) {
  const s = useMessages().board.settings
  const [open, setOpen] = useState<Open>(null)
  const textStyle = note.textStyle ?? 'body'
  const fontStyle = note.fontStyle ?? 'simple'
  const opener = (menu: Exclude<Open, null>) => (next: boolean) => setOpen(next ? menu : null)
  const place = { side: 'bottom', align: 'start', sideOffset: 8 } as const
  const dot = (colour: string) => (
    <span aria-hidden className="size-4 shrink-0 rounded-full border border-line" style={{ background: colour }} />
  )
  return (
    <>
      <Menu
        open={open === 'style'}
        onOpenChange={opener('style')}
        label={s.textStyle}
        place={place}
        trigger={dropTrigger(s.textStyles[textStyle], 'text-style')}
      >
        {TEXT_STYLES.map((next) => (
          <MenuItem
            key={next}
            label={s.textStyles[next]}
            onSelect={() => onChange({ textStyle: next === 'body' ? undefined : next })}
          />
        ))}
      </Menu>
      <Menu
        open={open === 'font'}
        onOpenChange={opener('font')}
        label={s.fontStyle}
        place={place}
        trigger={dropTrigger(s.fontStyles[fontStyle], 'text-font-style')}
      >
        {FONT_STYLES.map((next) => (
          <MenuItem
            key={next}
            label={s.fontStyles[next]}
            onSelect={() => onChange({ fontStyle: next === 'simple' ? undefined : next })}
          />
        ))}
      </Menu>
      <Menu
        open={open === 'ink'}
        onOpenChange={opener('ink')}
        label={s.ink}
        place={place}
        trigger={
          <button
            type="button"
            aria-label={s.ink}
            data-testid="text-ink"
            className="grid size-8 cursor-pointer place-items-center rounded-full transition-colors hover:bg-hover"
          >
            {dot(note.ink ?? 'var(--text)')}
          </button>
        }
      >
        <MenuItem label={s.inks.theme} onSelect={() => onChange({ ink: undefined })}>
          <span className="flex items-center gap-2">
            {dot('var(--text)')}
            <span>{s.inks.theme}</span>
          </span>
        </MenuItem>
        {(Object.keys(TEXT_INKS) as (keyof typeof TEXT_INKS)[]).map((key) => (
          <MenuItem key={key} label={s.inks[key]} onSelect={() => onChange({ ink: TEXT_INKS[key] })}>
            <span className="flex items-center gap-2">
              {dot(TEXT_INKS[key])}
              <span>{s.inks[key]}</span>
            </span>
          </MenuItem>
        ))}
      </Menu>
      <BarDivider />
      <NoteMarks note={note} marks={['bold', 'italic', 'strike', 'list']} aligns onChange={onChange} />
      <Menu
        open={open === 'more'}
        onOpenChange={opener('more')}
        label={s.more}
        place={{ side: 'bottom', align: 'end', sideOffset: 8 }}
        trigger={
          <button
            type="button"
            aria-label={s.more}
            data-testid="text-more"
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
