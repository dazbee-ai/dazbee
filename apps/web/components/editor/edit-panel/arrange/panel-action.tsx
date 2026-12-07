'use client'

// A button of Arrange's that runs an editor action, as a row with its name, a compact bar icon,
// or a crisp horizontal action chip, greyed with the reason while it has nothing to do.
import { type StageAction } from '@dazbee/editor'

import { type Target } from '@/components/editor/edit-panel/target.ts'
import { PANEL_ACTION } from '@/components/editor/styles.ts'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { type Icon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

/**
 * One of Arrange's buttons that runs an editor action: its icon and `name`, its shortcut in a
 * tooltip; greyed while `why` says it has nothing to do, saying so instead. 44 px tall on a phone.
 */
export function PanelAction({
  target,
  action,
  name,
  icon: Shown,
  why,
  knob = false,
  bar = false,
  tile = false,
}: {
  target: Target
  action: StageAction
  name: string
  icon: Icon
  why: string | null
  knob?: boolean
  bar?: boolean
  tile?: boolean
}) {
  const t = useMessages()
  const iconOnly = knob || bar
  const look = bar
    ? cn(
        'inline-flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed disabled:cursor-default disabled:opacity-35 max-sm:h-[44px]',
        FOCUS_RING,
      )
    : tile
      ? cn(
          'inline-flex h-9 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-line bg-bg px-3 text-caption font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover active:bg-pressed disabled:cursor-default disabled:opacity-40',
          FOCUS_RING,
        )
      : cn(PANEL_ACTION, 'max-sm:h-[44px]', knob && 'h-9 justify-center border border-field-line bg-field')
  const face = (
    <>
      <Shown size={15} aria-hidden className="shrink-0" />
      <span className={iconOnly ? 'sr-only' : 'truncate'}>{name}</span>
    </>
  )
  if (why)
    return (
      <GreyedButton why={why} data-action={action} className={look}>
        {face}
      </GreyedButton>
    )
  return (
    <Tooltip label={format(t.editor.arrange.withKey, { label: name, key: keyOf(action) })}>
      <button type="button" data-action={action} onClick={() => target.editor.perform(action)} className={look}>
        {face}
      </button>
    </Tooltip>
  )
}
