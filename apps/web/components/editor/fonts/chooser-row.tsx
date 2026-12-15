'use client'

import { memo } from 'react'

import { weightName } from '@/components/brand-kit/font-catalog.ts'
import { FontPreview } from '@/components/brand-kit/font-preview.tsx'
import { PANEL_HEADING } from '@/components/editor/styles.ts'
import { CheckIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import type { FontRow } from './font-rows.ts'

/** One drawn row, placed down the list: a group's heading, a family, or a weight of the chosen family. */
export const ChooserRow = memo(function ChooserRow({
  id,
  row,
  top,
  heading,
  workspaceId,
  brandId,
  currentFamily,
  currentWeight,
  active,
  viewOnly,
  onHover,
  onPick,
}: {
  id: string
  row: FontRow
  top: number
  heading: string
  workspaceId: string
  brandId: string
  currentFamily: string | null
  currentWeight: number | null
  active: boolean
  viewOnly: boolean
  onHover: (key: string) => void
  onPick: (row: FontRow) => void
}) {
  const t = useMessages()
  if (row.kind === 'heading')
    return (
      <div
        role="presentation"
        style={{ top }}
        className={cn(PANEL_HEADING, 'absolute inset-x-0 flex h-7 items-end px-2 pb-1')}
      >
        {heading}
      </div>
    )
  const chosen = row.family.family === currentFamily && (row.kind === 'family' || row.weight === currentWeight)
  const label = row.kind === 'family' ? row.family.family : weightName(t.editor.fonts.weights, row.weight)
  return (
    <div
      id={id}
      role="option"
      aria-label={label}
      aria-selected={chosen}
      data-family={row.family.family}
      data-weight={row.kind === 'weight' ? row.weight : undefined}
      data-active={active ? '' : undefined}
      style={{ top }}
      onPointerEnter={() => onHover(row.key)}
      // A click leaves the focus in the search, where the arrow keys move through the list.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => !viewOnly && onPick(row)}
      className={cn(
        'absolute inset-x-1 flex items-center justify-between gap-2 rounded-[0.625rem] px-2.5 data-[active]:not-aria-selected:bg-hover aria-selected:bg-surface',
        row.kind === 'family' ? 'h-9' : 'h-7 ps-6 text-label text-muted',
        !viewOnly && 'cursor-pointer',
      )}
    >
      <span className="min-w-0 flex-1 truncate">
        {row.kind === 'family' ? (
          <FontPreview workspaceId={workspaceId} brandId={brandId} family={row.family} />
        ) : (
          label
        )}
      </span>
      {chosen && <CheckIcon size={14} aria-hidden className="shrink-0 text-text" />}
    </div>
  )
})
