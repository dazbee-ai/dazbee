'use client'

// What the parts of the admin page's AI section share: the look of their tables and fields, amounts drawn in
// the person's locale, a section's heading, and running a change with what came of it shown under it.
import { type ReactNode, useState, useTransition } from 'react'

import { Note } from '@/components/settings/note.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { TOUCH_FIELD } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'

/** What a change came to: done, or refused, with why. */
export interface ChangeNote {
  text: string
  refused: boolean
}

/** A table's header cell and body cell. */
export const HEAD = 'px-2.5 py-2 text-start align-bottom text-caption font-medium whitespace-nowrap text-muted'
export const CELL = 'px-2.5 py-2.5 text-start align-middle whitespace-nowrap'

/** A text or number field in a table or a small form. */
export const FIELD = `h-9.5 ${TOUCH_FIELD} min-w-0 rounded-[0.625rem] border border-line bg-card px-3 text-body outline-none hover:border-line-strong focus:border-accent`

/** A row's small button, and the same in the danger colour. */
export const ROW_BUTTON = cn(
  buttonStyles({ variant: 'ghost', size: 'sm' }),
  `h-8 ${TOUCH_FIELD} px-2 text-caption font-semibold`,
)
export const SAVE_BUTTON = cn(
  buttonStyles({ variant: 'secondary', size: 'sm' }),
  `h-8 ${TOUCH_FIELD} px-3 text-caption font-semibold`,
)

/** A section's main button. */
export const MAIN_BUTTON = cn(buttonStyles({ variant: 'primary', size: 'md' }), `h-9 ${TOUCH_FIELD} px-4 font-semibold`)

/** The words for sellers, units, AI features and AI functions, each by its name; a name the catalog lacks is shown as it is. */
export function useAiNames() {
  const t = useMessages().pilotAi
  const named = (words: Record<string, string>, name: string) => (Object.hasOwn(words, name) ? words[name] : name)
  return {
    seller: (seller: string) => named(t.sellers, seller) ?? seller,
    unit: (unit: string) => named(t.units, unit) ?? unit,
    fn: (fn: string) => named(t.functions, fn) ?? fn,
    feature: (feature: string) => named(t.features, feature) ?? feature,
  }
}

/** Draws an amount with at most `digits` decimals, in the person's locale. */
export function useAmount() {
  const locale = useLocale()
  return (amount: number, digits = 2) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(amount)
}

/** Draws a time in IST, the day the spending stop and gifts count in, with its offset; or only its day. */
export function useWhen() {
  const locale = useLocale()
  return (iso: string, { day = false } = {}) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      ...(day ? {} : { timeStyle: 'short' }),
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
}

/**
 * Runs a change that gives why it was refused, or null, while `busy`, from the row or form `at` names; that
 * row's `noteAt` then says it was done (with `done`, or Saved) or why it was refused, until the next change
 * starts, so the note shows beside the button that ran it. `onDone` runs once it is done; `show` puts a note
 * of the page's own at a row.
 */
export function useChange() {
  const saved = useMessages().pilotAi.saved
  const [busy, startTransition] = useTransition()
  const [note, setNote] = useState<{ at: string; note: ChangeNote } | null>(null)
  function run(at: string, change: () => Promise<string | null>, done = saved, onDone?: () => void) {
    setNote(null)
    startTransition(async () => {
      const refusal = await change()
      setNote({ at, note: refusal ? { text: refusal, refused: true } : { text: done, refused: false } })
      if (!refusal) onDone?.()
    })
  }
  const noteAt = (at: string) => (note?.at === at ? note.note : null)
  const show = (at: string, shown: ChangeNote) => setNote({ at, note: shown })
  return { run, busy, noteAt, show }
}

/** A section's heading, with a line under it saying what it shows. */
export function AiHeading({ id, title, hint }: { id: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h2 id={id} className="text-[1.0625rem] font-semibold">
        {title}
      </h2>
      {hint && <p className="text-caption text-muted">{hint}</p>}
    </div>
  )
}

/**
 * A dense table, a hairline under each row, that scrolls inside its card when it is wider than the card or
 * taller than about 20 rows, its header kept in sight.
 */
export function AiTable({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="-mx-2.5 max-h-[34rem] overflow-auto [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[1] [&_thead]:bg-card">
      <table
        aria-label={label}
        className="w-full border-collapse text-small tabular-nums [&_tbody_tr]:border-b [&_tbody_tr]:border-line [&_tbody_tr:last-child]:border-b-0 [&_thead_tr]:border-b [&_thead_tr]:border-line"
      >
        {children}
      </table>
    </div>
  )
}

/** What the last change came to, when there was one. */
export function ChangeShown({ note }: { note: ChangeNote | null }) {
  return note && <Note text={note.text} refused={note.refused} />
}

/**
 * What the last change of a table's row came to, in a row of its own under it, `span` columns wide, at its
 * end, under the row's buttons.
 */
export function NoteRow({ note, span }: { note: ChangeNote | null; span: number }) {
  return (
    note && (
      <tr data-note>
        <td colSpan={span} className="px-2 pb-2 [&>p]:justify-end">
          <ChangeShown note={note} />
        </td>
      </tr>
    )
  )
}
