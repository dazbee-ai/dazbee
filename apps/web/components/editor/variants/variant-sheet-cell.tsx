'use client'

// One cell of the Variant Sheet (Mock 04): clean inline editors for Text, Image, Color, and Toggle,
// subtle 3-tier provenance indicators (Feed muted, Design blue, Frame amber), and a cell override
// context menu (Replace image, Apply to all frames, Reset to design value, Reset to brand feed).
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import type { FeedVariable, VariantCellValue, VariantTier } from '@dazbee/schema'

import { ImagePickerButton } from '@/components/editor/image-picker.tsx'
import { type StudioCellState, StudioTextCell } from '@/components/ui/data-grid/studio-text-cell.tsx'
import { ArrowsClockwiseIcon, DotsThreeIcon, ImageSquareIcon, StackIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { VariantColor } from '@/components/ui/variant-color.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export interface VariantSheetCellProps {
  workspaceId: string
  brandId: string
  variable: FeedVariable
  value: VariantCellValue | undefined
  tier: VariantTier
  frameName: string | null
  hasSource: boolean
  readOnly: boolean
  cellState: StudioCellState
  onChange: (next: VariantCellValue) => void
  onApplyToAllFrames: () => void
  onResetFrame: () => void
  onResetToFeed: () => void
}

export function VariantSheetCell({
  workspaceId,
  brandId,
  variable,
  value,
  tier,
  frameName,
  hasSource,
  readOnly,
  cellState,
  onChange,
  onApplyToAllFrames,
  onResetFrame,
  onResetToFeed,
}: VariantSheetCellProps) {
  const v = useMessages().editor.variantsUi
  const [menuOpen, setMenuOpen] = useState(false)
  const isFrame = tier === 'frame'
  const isDesign = tier === 'design'
  const tierLabel = isFrame ? (frameName ?? v.frameOverride) : isDesign ? v.designOverride : null

  const openContextMenu = (e: React.MouseEvent) => {
    if (readOnly || (!isDesign && !isFrame && variable.type !== 'image')) return
    e.preventDefault()
    setMenuOpen(true)
  }

  return (
    <div onContextMenu={openContextMenu} className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        {variable.type === 'boolean' ? (
          <button
            type="button"
            role="switch"
            aria-checked={value === true}
            aria-label={`${variable.name}: ${value === true ? v.showValue : v.hideValue}`}
            disabled={readOnly}
            onClick={() => onChange(!(value === true))}
            className={cn(
              'inline-flex cursor-pointer items-center gap-2.5 disabled:opacity-50',
              FOCUS_RING,
              'rounded-full',
            )}
          >
            <span
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150',
                value === true ? 'border-accent bg-accent' : 'border-line-strong bg-field',
              )}
            >
              <span
                className={cn(
                  'size-3.5 rounded-full bg-white transition-transform duration-150',
                  value === true ? 'translate-x-4.5 rtl:-translate-x-4.5' : 'translate-x-0.5 rtl:-translate-x-0.5',
                )}
              />
            </span>
            <span className={cn('text-label', value === true ? 'font-medium text-text' : 'text-muted')}>
              {value === true ? v.showValue : v.hideValue}
            </span>
          </button>
        ) : variable.type === 'color' ? (
          <VariantColor
            name={variable.id}
            label={variable.name}
            value={value}
            disabled={readOnly}
            onChange={onChange}
          />
        ) : variable.type === 'image' ? (
          <div className="flex items-center gap-2.5">
            {typeof value === 'string' && value.length > 0 ? (
              <img
                src={brandPath(workspaceId, brandId, 'assets', value, 'thumbnail')}
                alt=""
                draggable={false}
                className="size-10 shrink-0 rounded-md border border-line object-cover"
              />
            ) : (
              <span className="grid size-10 shrink-0 place-items-center rounded-md border border-dashed border-line text-muted">
                <ImageSquareIcon size={15} aria-hidden />
              </span>
            )}
            <div className="flex min-w-0 flex-1 flex-col leading-tight">
              {readOnly ? (
                <span className="truncate text-tiny text-muted">
                  {typeof value === 'string' && value ? v.changeImage : v.noImage}
                </span>
              ) : (
                <ImagePickerButton
                  workspaceId={workspaceId}
                  brandId={brandId}
                  title={`Pick image for ${variable.name}`}
                  testId={`sheet-image-${variable.id}`}
                  onPick={(asset) => onChange(asset.id)}
                  className={cn(
                    'max-w-full cursor-pointer truncate text-start text-tiny text-text hover:text-accent-text',
                    FOCUS_RING,
                    'rounded',
                  )}
                >
                  <span className="truncate">{typeof value === 'string' && value ? v.changeImage : v.chooseImage}</span>
                </ImagePickerButton>
              )}
              {tierLabel && (
                <span className={cn('text-micro font-medium', isFrame ? 'text-warning' : 'text-accent-text')}>
                  {tierLabel}
                </span>
              )}
            </div>
          </div>
        ) : (
          <StudioTextCell
            name={`cell-text-${variable.id}`}
            ariaLabel={variable.name}
            value={typeof value === 'string' ? value : ''}
            placeholder={v.dash}
            readOnly={readOnly}
            cellState={cellState}
            onCommit={onChange}
            subtitle={isFrame || isDesign ? tierLabel : null}
            subtitleClassName={isFrame ? 'text-warning' : 'text-accent-text'}
          />
        )}
      </div>

      {/* Accessible cell menu trigger (visible on hover/focus or when overridden) */}
      {!readOnly && (isFrame || isDesign || variable.type === 'image') && (
        <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={`${variable.name} override actions`}
              className={cn(
                'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted transition-opacity hover:bg-hover hover:text-text',
                menuOpen || isFrame
                  ? 'opacity-100'
                  : 'opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100',
                FOCUS_RING,
              )}
            >
              <DotsThreeIcon size={14} aria-hidden />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={6}
              className={cn(POPOVER, 'z-50 flex w-52 flex-col gap-0.5 p-1.5 text-label text-text')}
            >
              {variable.type === 'image' && (
                <ImagePickerButton
                  workspaceId={workspaceId}
                  brandId={brandId}
                  title={`Replace ${variable.name}`}
                  testId={`sheet-replace-image-${variable.id}`}
                  onPick={(asset) => {
                    onChange(asset.id)
                    setMenuOpen(false)
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start hover:bg-hover"
                >
                  <ImageSquareIcon size={14} className="text-muted" aria-hidden />
                  <span>{v.replaceImage}</span>
                </ImagePickerButton>
              )}
              {isFrame && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyToAllFrames()
                      setMenuOpen(false)
                    }}
                    className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start hover:bg-hover"
                  >
                    <StackIcon size={14} className="text-muted" aria-hidden />
                    <span>{v.applyToAllFrames}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetFrame()
                      setMenuOpen(false)
                    }}
                    className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start text-warning hover:bg-warning/10"
                  >
                    <ArrowsClockwiseIcon size={14} aria-hidden />
                    <span>{v.resetToDesignValue}</span>
                  </button>
                </>
              )}
              {(isFrame || isDesign) && (
                <button
                  type="button"
                  onClick={() => {
                    onResetToFeed()
                    setMenuOpen(false)
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start text-muted hover:bg-hover hover:text-text"
                >
                  <ArrowsClockwiseIcon size={14} aria-hidden />
                  <span>{hasSource ? v.resetToBrandFeed : v.resetLocal}</span>
                </button>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  )
}
