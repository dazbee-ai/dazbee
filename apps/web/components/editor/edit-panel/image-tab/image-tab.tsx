'use client'

// The Image switcher tab's sections for one or several photos: thumbnail + name/dimensions +
// Replace pill; Fit segmented control (with Crop and Tile scale); Filter thumbnails + centered
// Adjust sliders (and extra fills when present). Each change is one undo step.
import type { ReactNode } from 'react'

import { withImage } from '@dazbee/editor'
import { type Design, type Paint } from '@dazbee/schema'

import { FillsCard } from '@/components/editor/edit-panel/colour-panel.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, imageFillOf, num, set, setImage, type Target } from '@/components/editor/edit-panel/target.ts'
import { ImagePickerButton } from '@/components/editor/image-picker.tsx'
import { ImageAdjustments } from '@/components/editor/paint/image-adjustments.tsx'
import { assetThumbnail } from '@/components/editor/paint/paint-stack.tsx'
import { SizeText } from '@/components/editor/size-text.tsx'
import { PANEL_PART } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { FitTiles } from './fit-tiles.tsx'

const REPLACE_PILL = cn(
  'inline-flex h-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-bg px-3.5 text-small font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover active:bg-pressed',
  FOCUS_RING,
)

function lockedWhy(target: Target, design: Design, locked: string) {
  return factsOf(target, design).locked.length > 0 ? locked : null
}

function startCropping(target: Target) {
  target.editor.perform('editPoints')
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/** Photo header row: 64px rounded thumbnail, layer name & dimensions, and Replace pill. */
export function PhotoSection({ target, design, workspaceId, brandId, controls }: SectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const why = lockedWhy(target, design, t.editor.bar.lockedRow)
  const photo = imageFillOf(target)
  const thumb = photo ? assetThumbnail(workspaceId, brandId, photo.paint.assetId) : null
  const name = target.names[0] || p.image
  const width = Math.round(num(target.props[0], 'width') ?? 0)
  const height = Math.round(num(target.props[0], 'height') ?? 0)

  const replace = why ? (
    <GreyedButton why={why} data-testid="image-replace" className={REPLACE_PILL}>
      <span>{p.replaceImage}</span>
    </GreyedButton>
  ) : (
    <ImagePickerButton
      workspaceId={workspaceId}
      brandId={brandId}
      title={p.replaceImageTitle}
      testId="image-replace"
      className={REPLACE_PILL}
      onPick={(asset) => set(target, (now) => ({ fills: withImage((now.fills ?? []) as Paint[], asset.id) }))}
    >
      <span aria-hidden>{p.replaceImage}</span>
    </ImagePickerButton>
  )

  return (
    <div data-testid="photo-section" className={PANEL_PART}>
      {why && <p className="text-caption font-medium text-muted">{why}</p>}
      <div className="flex items-center gap-3">
        {thumb && (
          <img
            src={thumb}
            alt=""
            draggable={false}
            className="size-16 shrink-0 rounded-[0.625rem] border border-line bg-surface object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-small font-medium text-text">{name}</div>
          {width > 0 && height > 0 && (
            <SizeText size={{ width, height }} className="font-mono text-caption text-muted tabular-nums" />
          )}
        </div>
        {controls.includes('replace') && replace}
      </div>
    </div>
  )
}

/** Fit segmented bar (Fill | Fit inside | Crop | Tile) with optional Tile scale. */
export function FitSection({ target, design, workspaceId, brandId, headed }: SectionProps) {
  const photo = imageFillOf(target)
  if (!photo) return null
  return (
    <Locked target={target} design={design}>
      <FitTiles
        target={target}
        workspaceId={workspaceId}
        brandId={brandId}
        photo={photo}
        onCrop={target.ids.length > 1 ? undefined : () => startCropping(target)}
        headed={headed}
      />
    </Locked>
  )
}

/** Filters + centered Adjust sliders, plus extra fills list when the photo has more than one fill. */
export function EditSection({ target, design, workspaceId, brandId }: SectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const imageFill = imageFillOf(target)
  if (!imageFill) return null
  const fills = (target.props[0]?.fills ?? []) as Paint[]
  return (
    <Locked target={target} design={design}>
      <ImageAdjustments
        picture={assetThumbnail(workspaceId, brandId, imageFill.paint.assetId)}
        editor={target.editor}
        p={p}
        paint={imageFill.paint}
        showOpacity={false}
        onChange={(to) => setImage(target, imageFill.index, to)}
      />
      {fills.length > 1 && (
        <FillsCard target={target} workspaceId={workspaceId} brandId={brandId} p={p} b={t.editor.bar} />
      )}
    </Locked>
  )
}

function Locked({ target, design, children }: { target: Target; design: Design; children: ReactNode }) {
  const off = factsOf(target, design).locked.length > 0
  return (
    <div className={cn(PANEL_PART, 'gap-3')}>
      <ViewOnlyFieldset off={off}>
        <div className={cn('flex flex-col gap-3', off && 'opacity-40')}>{children}</div>
      </ViewOnlyFieldset>
    </div>
  )
}
