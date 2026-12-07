'use client'

// The unified Image section for one or several photos: compact thumbnail + name/dimensions +
// Replace button, Fit segmented control (with Crop and Tile scale), and a collapsible
// "Filters & Adjust" drawer (with active-count badge when a filter or adjustment is applied), plus
// extra fills when present.
import { withImage } from '@dazbee/editor'
import { type Paint } from '@dazbee/schema'

import { FillsCard } from '@/components/editor/edit-panel/colour-panel.tsx'
import { CollapsibleGroup, PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, imageFillOf, num, set, setImage, type Target } from '@/components/editor/edit-panel/target.ts'
import { ImagePickerButton } from '@/components/editor/image-picker.tsx'
import { ImageAdjustments } from '@/components/editor/paint/image-adjustments.tsx'
import { assetThumbnail } from '@/components/editor/paint/paint-stack.tsx'
import { SizeText } from '@/components/editor/size-text.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { FitTiles } from './fit-tiles.tsx'

const REPLACE_BUTTON = cn(
  'inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-bg px-3 text-caption font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover active:bg-pressed',
  FOCUS_RING,
)

function startCropping(target: Target) {
  target.editor.perform('editPoints')
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/** Counts active filter + non-zero adjustments so the drawer shows a subtle tonal badge. */
function activeAdjustCount(paint: {
  filter?: string | undefined
  adjust?: Record<string, number | undefined> | undefined
}): number {
  let count = paint.filter && paint.filter !== 'none' ? 1 : 0
  if (paint.adjust) {
    for (const value of Object.values(paint.adjust)) {
      if (typeof value === 'number' && value !== 0) count += 1
    }
  }
  return count
}

/** Unified Image section: compact header, Fit bar, and collapsible Filters & Adjust drawer. */
export function ImageSection({ target, design, workspaceId, brandId, controls }: SectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const locked = factsOf(target, design).locked.length > 0
  const why = locked ? t.editor.bar.lockedRow : null
  const photo = imageFillOf(target)
  const thumb = photo ? assetThumbnail(workspaceId, brandId, photo.paint.assetId) : null
  const name = target.names[0] || p.image
  const width = Math.round(num(target.props[0], 'width') ?? 0)
  const height = Math.round(num(target.props[0], 'height') ?? 0)
  const fills = (target.props[0]?.fills ?? []) as Paint[]
  const adjustCount = photo ? activeAdjustCount(photo.paint) : 0

  const replace = why ? (
    <GreyedButton why={why} data-testid="image-replace" className={cn(REPLACE_BUTTON, 'opacity-40')}>
      <span>{p.replaceImage}</span>
    </GreyedButton>
  ) : (
    <ImagePickerButton
      workspaceId={workspaceId}
      brandId={brandId}
      title={p.replaceImageTitle}
      testId="image-replace"
      className={REPLACE_BUTTON}
      onPick={(asset) => set(target, (now) => ({ fills: withImage((now.fills ?? []) as Paint[], asset.id) }))}
    >
      <span aria-hidden>{p.replaceImage}</span>
    </ImagePickerButton>
  )

  return (
    <PanelPart id="image-section" title={p.image}>
      <div className="flex flex-col gap-3" data-testid="photo-section">
        <div className="flex items-center gap-3">
          {thumb && (
            <img
              src={thumb}
              alt=""
              draggable={false}
              className="size-12 shrink-0 rounded-lg border border-line bg-surface object-cover"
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
        {photo && (
          <ViewOnlyFieldset off={locked}>
            <div className={cn('flex flex-col gap-3', locked && 'opacity-40')}>
              {controls.includes('fit') && (
                <FitTiles
                  target={target}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  photo={photo}
                  onCrop={
                    controls.includes('crop') && target.ids.length === 1 ? () => startCropping(target) : undefined
                  }
                />
              )}
              {controls.includes('edit') && (
                <CollapsibleGroup
                  testId="image-adjustments"
                  defaultOpen
                  label={t.editor.editPanel.filtersAdjust}
                  activeCount={adjustCount}
                >
                  <ImageAdjustments
                    picture={assetThumbnail(workspaceId, brandId, photo.paint.assetId)}
                    editor={target.editor}
                    p={p}
                    paint={photo.paint}
                    showOpacity={false}
                    onChange={(to) => setImage(target, photo.index, to)}
                  />
                </CollapsibleGroup>
              )}
              {fills.length > 1 && (
                <FillsCard target={target} workspaceId={workspaceId} brandId={brandId} p={p} b={t.editor.bar} />
              )}
            </div>
          </ViewOnlyFieldset>
        )}
      </div>
    </PanelPart>
  )
}
