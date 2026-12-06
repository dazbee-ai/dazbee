'use client'

// The pill at the top of the stage while hidden layers are shown: an open eye icon, "Hidden layers
// shown", and a soft "Hide them" pill button.
import { useLayoutEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { EyeIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { sheetTopIn, useSheetTop } from '@/components/ui/sheet-top.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'

import { useEditState } from './edit-store.ts'
import { useHiddenShown } from './editor-hooks.ts'
import type { ChromeInsets } from './stage-insets.ts'

const PILL_ROOM = 56

export function HiddenShownPill({ editor, insets }: { editor: Editor; insets: ChromeInsets | null }) {
  const t = useMessages().editor.view
  const rtl = dirOf(useLocale()) === 'rtl'
  const shown = useHiddenShown(editor)
  const { flyoutEnd } = useEditState()
  const row = useRef<HTMLDivElement>(null)
  const sheetTop = useSheetTop()
  const [underSheet, setUnderSheet] = useState(false)
  useLayoutEffect(() => {
    const sheet = shown && row.current ? sheetTopIn(row.current) : null
    setUnderSheet(sheet !== null && sheet < PILL_ROOM)
  }, [shown, sheetTop, insets])
  if (!shown) return null
  const end = (rtl ? insets?.left : insets?.right) ?? 0
  return (
    <div
      ref={row}
      className="pointer-events-none absolute z-[5] flex justify-center px-3"
      style={{
        top: insets?.top ?? 0,
        insetInlineStart: flyoutEnd ?? 0,
        insetInlineEnd: end,
        visibility: underSheet ? 'hidden' : undefined,
      }}
    >
      <div
        role="status"
        data-testid="hidden-shown"
        className="pop-in pointer-events-auto flex h-9.5 items-center gap-2.5 rounded-full border border-line bg-bg ps-3.5 pe-1.5 text-small text-text shadow-panel"
      >
        <EyeIcon size={15} aria-hidden className="shrink-0 text-text" />
        <span className="whitespace-nowrap">{t.hiddenShown}</span>
        <button
          type="button"
          onClick={() => editor.setHiddenShown(false)}
          className={cn(
            'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full bg-surface px-3 text-caption font-medium text-text hover:bg-hover',
            TOUCH_FIELD,
            FOCUS_RING,
          )}
        >
          {t.hideHidden}
        </button>
      </div>
    </div>
  )
}
