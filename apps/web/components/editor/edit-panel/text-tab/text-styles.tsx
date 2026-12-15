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

/** The text style toggles in one compact borderless surface well, matching h-8 FigCraft rhythm. */
export function TextStyles({ target, excludeBold = false }: { target: Target; excludeBold?: boolean }) {
  useFontArrivals(target.editor)
  const state = target.editor.textStyles()
  const ids = (Object.keys(ICONS) as StyleToggle[]).filter((id) => !excludeBold || id !== 'bold')
  const toggles: TextStyleToggle[] = ids.map((id) => ({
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
      className={cn('grid h-8 min-w-0 gap-0.5 rounded-md bg-field p-0.5', excludeBold ? 'grid-cols-3' : 'grid-cols-4')}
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
              'grid h-full min-w-0 cursor-pointer place-items-center rounded-[0.3125rem] text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:scale-[0.97] active:bg-pressed aria-pressed:bg-accent-soft aria-pressed:text-accent-text hover:aria-pressed:bg-accent-soft disabled:cursor-default disabled:opacity-35',
              FOCUS_RING,
            )}
          >
            <Icon size={14} weight="bold" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
