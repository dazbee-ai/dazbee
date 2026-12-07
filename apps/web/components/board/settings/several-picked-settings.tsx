'use client'

// The several-picked bar (`mood-multi-picked`): how many are picked, Make editable when they are all
// ready AI pictures, Align, Tidy up, Group in section, lock, delete and Clear.
import { useState } from 'react'

import type { BoardAction } from '@dazbee/editor/board'

import {
  AlignBottomIcon,
  AlignCenterHorizontalIcon,
  AlignCenterVerticalIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignTopIcon,
  ArrowsHorizontalIcon,
  ArrowsVerticalIcon,
  CaretDownIcon,
  FrameCornersIcon,
  type Icon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  SquaresFourIcon,
  StackIcon,
  TrashIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { BarButton, BarDivider } from './settings-bar.tsx'

const ALIGN_ROWS: { action: BoardAction; icon: Icon }[] = [
  { action: 'alignLeft', icon: AlignLeftIcon },
  { action: 'alignCentre', icon: AlignCenterHorizontalIcon },
  { action: 'alignRight', icon: AlignRightIcon },
  { action: 'alignTop', icon: AlignTopIcon },
  { action: 'alignMiddle', icon: AlignCenterVerticalIcon },
  { action: 'alignBottom', icon: AlignBottomIcon },
]
const DISTRIBUTE_ROWS: { action: BoardAction; icon: Icon }[] = [
  { action: 'distributeHorizontal', icon: ArrowsHorizontalIcon },
  { action: 'distributeVertical', icon: ArrowsVerticalIcon },
]

export function SeveralPickedSettings({
  count,
  allLocked,
  canGroup,
  onGroupInSection,
  onClear,
  onMakeEditable,
  makeEditableBusy,
  run,
}: {
  count: number
  allLocked: boolean
  /** Whether any picked item is a picture, note or section, which a section can hold. */
  canGroup: boolean
  onGroupInSection: () => void
  onClear: () => void
  /** Given when every picked item is a ready AI picture. */
  onMakeEditable?: (() => void) | undefined
  makeEditableBusy: boolean
  run: (action: BoardAction) => void
}) {
  const t = useMessages()
  const s = t.board.settings
  const [alignOpen, setAlignOpen] = useState(false)
  const row = ({ action, icon: Glyph }: { action: BoardAction; icon: Icon }) => {
    const name = t.editor.actions[action as keyof typeof t.editor.actions]
    return (
      <MenuItem key={action} label={name} onSelect={() => run(action)}>
        <span className="flex items-center gap-2">
          <Glyph size={14} aria-hidden className="text-muted" />
          <span>{name}</span>
        </span>
      </MenuItem>
    )
  }
  return (
    <>
      <span className="inline-flex h-8 items-center px-2.5 text-[0.78125rem] font-semibold whitespace-nowrap text-text tabular-nums">
        {format(s.picked, { n: count })}
      </span>
      <BarDivider />
      {onMakeEditable && (
        <BarButton
          icon={<StackIcon size={14} aria-hidden />}
          label={t.board.ai.makeEditable}
          disabled={makeEditableBusy}
          testId="selection-make-editable"
          onClick={onMakeEditable}
        />
      )}
      <Menu
        open={alignOpen}
        onOpenChange={setAlignOpen}
        label={s.align}
        place={{ side: 'bottom', align: 'start', sideOffset: 8 }}
        trigger={
          <button
            type="button"
            data-testid="several-align"
            className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full ps-2.5 pe-2 text-[0.78125rem] font-medium whitespace-nowrap text-text"
          >
            <AlignLeftIcon size={14} aria-hidden />
            <span>{s.align}</span>
            <CaretDownIcon size={12} aria-hidden className="text-muted" />
          </button>
        }
      >
        {ALIGN_ROWS.map(row)}
        <MenuDivider />
        {DISTRIBUTE_ROWS.map(row)}
      </Menu>
      <BarButton
        icon={<SquaresFourIcon size={14} aria-hidden />}
        label={s.tidyUp}
        testId="several-tidy-up"
        onClick={() => run('tidyUp')}
      />
      {canGroup && (
        <BarButton
          icon={<FrameCornersIcon size={14} aria-hidden />}
          label={s.groupInSection}
          testId="several-group"
          onClick={onGroupInSection}
        />
      )}
      <BarDivider />
      <BarButton
        iconOnly
        icon={allLocked ? <LockSimpleIcon size={14} aria-hidden /> : <LockSimpleOpenIcon size={14} aria-hidden />}
        label={allLocked ? s.unlock : s.lock}
        pressed={allLocked}
        testId="several-lock"
        onClick={() => run('lock')}
      />
      <BarButton
        iconOnly
        danger
        icon={<TrashIcon size={14} aria-hidden />}
        label={s.delete}
        testId="several-delete"
        onClick={() => run('delete')}
      />
      <BarDivider />
      <BarButton icon={<XIcon size={13} aria-hidden />} label={s.clear} testId="several-clear" onClick={onClear} />
    </>
  )
}
