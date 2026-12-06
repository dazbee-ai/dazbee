'use client'

// A button of Arrange's that runs an editor action, as a row with its name or as a knob among the
// fields, greyed with the reason while it has nothing to do.
import { type StageAction } from '@dazbee/editor'

import { type Target } from '@/components/editor/edit-panel/target.ts'
import { PANEL_ACTION } from '@/components/editor/styles.ts'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { type Icon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { keyOf } from '@/lib/editor/shortcut-keys.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/**
 * One of Arrange's buttons that runs an editor action: its icon and `name`, its shortcut in a
 * tooltip; greyed while `why` says it has nothing to do, saying so instead. 44 px tall on a phone.
 * With `knob`, it is drawn as a knob among the fields, its icon alone and its name for a screen reader.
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
    ? 'inline-flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-lg text-text transition-colors duration-[var(--chrome-fast)] hover:bg-bg/80 active:bg-bg disabled:cursor-default disabled:opacity-40 max-sm:h-[44px]'
    : tile
      ? 'flex h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-line bg-bg text-caption font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover active:bg-pressed disabled:cursor-default disabled:opacity-45'
      : cn(PANEL_ACTION, 'max-sm:h-[44px]', knob && 'h-8 justify-center border border-field-line bg-field')
  const face = (
    <>
      <Shown size={tile ? 18 : 16} aria-hidden className="shrink-0" />
      <span className={iconOnly ? 'sr-only' : undefined}>{name}</span>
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
