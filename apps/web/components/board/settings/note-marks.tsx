'use client'

// The marks a note or text item's bar sets on its whole words: bold, italic, strike, list, and its
// alignment, which steps from start to centre to end.
import type { NotePatch } from '@dazbee/editor/board'
import type { BoardNote } from '@dazbee/schema'

import {
  ListBulletsIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextBIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
} from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BarButton } from './settings-bar.tsx'

/** A mark the bar turns on and off. */
type Mark = 'bold' | 'italic' | 'strike' | 'list'

/** The alignment after each, as the align button steps. */
const NEXT_ALIGN = { start: 'center', center: 'end', end: undefined } as const

export function NoteMarks({
  note,
  marks,
  aligns,
  onChange,
}: {
  note: BoardNote
  /** The marks shown, in order. */
  marks: readonly Mark[]
  /** Whether the align button shows. */
  aligns?: boolean
  onChange: (patch: NotePatch) => void
}) {
  const s = useMessages().board.settings
  const icons = {
    bold: <TextBIcon size={14} aria-hidden />,
    italic: <TextItalicIcon size={14} aria-hidden />,
    strike: <TextStrikethroughIcon size={14} aria-hidden />,
    list: <ListBulletsIcon size={14} aria-hidden className="rtl:-scale-x-100" />,
  }
  const align = note.align ?? 'start'
  const alignIcon = {
    start: <TextAlignLeftIcon size={14} aria-hidden className="rtl:-scale-x-100" />,
    center: <TextAlignCenterIcon size={14} aria-hidden />,
    end: <TextAlignRightIcon size={14} aria-hidden className="rtl:-scale-x-100" />,
  }[align]
  return (
    <>
      {marks.map((mark) => (
        <BarButton
          key={mark}
          iconOnly
          icon={icons[mark]}
          label={s[mark]}
          pressed={note[mark] === true}
          testId={`note-${mark}`}
          onClick={() => onChange({ [mark]: note[mark] === true ? undefined : true })}
        />
      ))}
      {aligns && (
        <BarButton
          iconOnly
          icon={alignIcon}
          label={s.alignText[align]}
          testId="note-align"
          onClick={() => onChange({ align: NEXT_ALIGN[align] })}
        />
      )}
    </>
  )
}
