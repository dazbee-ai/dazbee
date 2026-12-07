'use client'

// The text's Bold, Italic, Underline and Strikethrough, as four tonal toggles in one compact well,
// matching the h-9 control rhythm.
import type { StyleToggle } from '@dazbee/editor'

import { type Target } from '@/components/editor/edit-panel/target.ts'
import { useFontArrivals } from '@/components/editor/editor-hooks.ts'
import { TextBIcon, TextItalicIcon, TextStrikethroughIcon, TextUnderlineIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

interface TextStyleToggle {
  id: StyleToggle
  on: boolean | 'mixed'
  disabled: boolean
  onToggle: () => void
}

const ICONS = {
  bold: TextBIcon,
  italic: TextItalicIcon,
  underline: TextUnderlineIcon,
  strikethrough: TextStrikethroughIcon,
}

/** The four toggles in one flat tonal segmented well, matching h-9 control rhythm. */
export function TextStyles({ target }: { target: Target }) {
  useFontArrivals(target.editor)
  const state = target.editor.textStyles()
  const toggles: TextStyleToggle[] = (Object.keys(ICONS) as StyleToggle[]).map((id) => ({
    id,
    on: state?.[id].on ?? false,
    disabled: state?.[id].disabled ?? true,
    onToggle: () => target.editor.perform(id),
  }))
  const t = useMessages()
  return (
    <div
      role="group"
      aria-label={t.editor.bar.textStyle}
      className="grid h-9 min-w-0 flex-1 grid-cols-4 gap-0.5 rounded-lg bg-surface p-0.5 max-sm:h-[44px]"
    >
      {toggles.map(({ id, on: pressed, disabled, onToggle }) => {
        const Icon = ICONS[id]
        return (
          <button
            key={id}
            type="button"
            aria-label={t.editor.actions[id]}
            title={t.editor.actions[id]}
            aria-pressed={pressed}
            disabled={disabled}
            onClick={onToggle}
            data-testid={`text-${id}`}
            className={cn(
              'grid h-full min-w-0 cursor-pointer place-items-center rounded-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed aria-pressed:bg-accent-soft aria-pressed:text-accent-text hover:aria-pressed:bg-accent-soft disabled:cursor-default disabled:opacity-35',
              FOCUS_RING,
            )}
          >
            <Icon size={15} weight="bold" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
