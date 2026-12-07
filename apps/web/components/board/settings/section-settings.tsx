'use client'

// A picked section's settings (`mood-section-picked`): its colour, Tidy up for what it holds, Resize
// to fit, lock, and More with Rename and Delete.
import { useState } from 'react'

import type { BoardAction } from '@dazbee/editor/board'
import type { BoardColour, BoardSection } from '@dazbee/schema'

import {
  CornersOutIcon,
  DotsThreeIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  PencilSimpleIcon,
  SquaresFourIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { BarButton, BarColours, BarDivider } from './settings-bar.tsx'

export function SectionSettings({
  section,
  heldCount,
  onColour,
  onFit,
  onRename,
  run,
}: {
  section: BoardSection
  /** How many pictures and notes the section holds. */
  heldCount: number
  onColour: (colour: BoardColour) => void
  onFit: () => void
  onRename: () => void
  run: (action: BoardAction) => void
}) {
  const s = useMessages().board.settings
  const [moreOpen, setMoreOpen] = useState(false)
  const locked = section.locked === true
  return (
    <>
      <BarColours value={section.colour} names={s.colours} onPick={onColour} />
      <BarDivider />
      <BarButton
        icon={<SquaresFourIcon size={14} aria-hidden />}
        label={s.tidyUp}
        disabled={heldCount < 2 || locked}
        testId="section-tidy-up"
        onClick={() => run('tidyUp')}
      />
      <BarButton
        icon={<CornersOutIcon size={14} aria-hidden />}
        label={s.resizeToFit}
        disabled={heldCount === 0 || locked}
        testId="section-resize-to-fit"
        onClick={onFit}
      />
      <BarDivider />
      <BarButton
        iconOnly
        icon={locked ? <LockSimpleIcon size={14} aria-hidden /> : <LockSimpleOpenIcon size={14} aria-hidden />}
        label={locked ? s.unlock : s.lock}
        pressed={locked}
        testId="section-lock"
        onClick={() => run('lock')}
      />
      <Menu
        open={moreOpen}
        onOpenChange={setMoreOpen}
        label={s.more}
        place={{ side: 'bottom', align: 'end', sideOffset: 8 }}
        trigger={
          <button
            type="button"
            aria-label={s.more}
            data-testid="section-more"
            className="grid size-8 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
          >
            <DotsThreeIcon size={16} />
          </button>
        }
      >
        <MenuItem label={s.rename} onSelect={onRename}>
          <span className="flex items-center gap-2">
            <PencilSimpleIcon size={14} aria-hidden className="text-muted" />
            <span>{s.rename}</span>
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
