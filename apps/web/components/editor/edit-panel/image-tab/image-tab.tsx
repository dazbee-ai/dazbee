'use client'

// The unified Image section for one or several photos: compact media preview row on bg-field
// (thumbnail + name/dimensions + Replace), borderless Fit segmented bar, compact 2-col Crop /
// Adjust action buttons with collapsible Filters & Adjust panel, plus extra fills when present.
import { useState } from 'react'

import { withImage } from '@dazbee/editor'
import { frameIdOf, isVariantRef, type Paint, type VariableRef } from '@dazbee/schema'

import { FillsCard } from '@/components/editor/edit-panel/colour-panel.tsx'
import { PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, imageFillOf, num, set, setImage, shared, type Target } from '@/components/editor/edit-panel/target.ts'
import { ImagePickerButton } from '@/components/editor/image-picker.tsx'
import { ImageAdjustments } from '@/components/editor/paint/image-adjustments.tsx'
import { assetThumbnail } from '@/components/editor/paint/paint-stack.tsx'
import { SizeText } from '@/components/editor/size-text.tsx'
import { ICON_BUTTON, PANEL_BUTTON } from '@/components/editor/styles.ts'
import {
  runNodeBind,
  useBoundVariableInfo,
  VariableBindButton,
} from '@/components/editor/variants/variable-binding.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { ArrowsClockwiseIcon, FrameCornersIcon, MagicWandIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { FitTiles } from './fit-tiles.tsx'

const REPLACE_BUTTON = cn(
  'inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-raised px-2 text-tiny font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover active:scale-[0.97] active:bg-pressed',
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
  const [adjustOpen, setAdjustOpen] = useState(adjustCount > 0)
  const canCrop = controls.includes('crop') && target.ids.length === 1
  const canEdit = controls.includes('edit')
  const firstId = target.ids[0]
  const frameId = firstId ? frameIdOf(design, firstId) : undefined
  const imgRefShared = shared(target.ids.map((id) => design.nodes[id]?.bindings?.image))
  const imgRef = imgRefShared && imgRefShared !== 'mixed' ? (imgRefShared as VariableRef) : undefined
  const boundInfo = useBoundVariableInfo({ workspaceId, brandId, design, ref: imgRef, frameId })
  const resolvedAssetId =
    boundInfo && typeof boundInfo.resolvedValue === 'string' && boundInfo.resolvedValue.length > 0
      ? boundInfo.resolvedValue
      : photo?.paint.assetId
  const shownThumb = resolvedAssetId ? assetThumbnail(workspaceId, brandId, resolvedAssetId) : thumb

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
      onPick={(asset) => {
        // Mock 05: replacing a var:*-bound image creates a quiet Frame override without breaking the binding.
        if (imgRef && isVariantRef(imgRef) && boundInfo?.variantId && boundInfo.variableId && frameId) {
          target.editor.session.run('variants.setOverride', {
            variantId: boundInfo.variantId,
            frameId,
            variableId: boundInfo.variableId,
            value: asset.id,
          })
          return
        }
        set(target, (now) => ({ fills: withImage((now.fills ?? []) as Paint[], asset.id) }))
      }}
    >
      <span aria-hidden>{p.replaceImage}</span>
    </ImagePickerButton>
  )

  return (
    <PanelPart
      id="image-section"
      title={p.image}
      action={
        !locked ? (
          <div className="flex items-center gap-0.5">
            {boundInfo?.isFrameOverride && boundInfo.variantId && boundInfo.variableId && frameId && (
              <Tooltip label={t.editor.variantsUi.resetToDesignValue}>
                <button
                  type="button"
                  aria-label={t.editor.variantsUi.resetToDesignValue}
                  onClick={() =>
                    target.editor.session.run('variants.resetOverride', {
                      variantId: boundInfo.variantId as string,
                      frameId,
                      variableId: boundInfo.variableId as string,
                    })
                  }
                  className={cn(ICON_BUTTON, 'text-warning hover:bg-warning/15 hover:text-warning')}
                >
                  <ArrowsClockwiseIcon size={13} aria-hidden />
                </button>
              </Tooltip>
            )}
            <VariableBindButton
              design={design}
              workspaceId={workspaceId}
              brandId={brandId}
              type="image"
              currentRef={imgRef}
              label={t.editor.variantsUi.bindImage}
              onSelect={(ref, val) =>
                runNodeBind(target.editor, target.ids, 'image', ref, typeof val === 'string' ? val : undefined)
              }
            />
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-2" data-testid="photo-section">
        <div
          className={cn(
            'flex items-center gap-2 rounded-md border p-1.5 transition-colors duration-150',
            boundInfo?.isFrameOverride
              ? 'border-warning/50 bg-warning/8'
              : imgRef
                ? 'border-accent/40 bg-accent/10'
                : 'border-transparent bg-field',
          )}
        >
          {shownThumb && (
            <img
              src={shownThumb}
              alt=""
              draggable={false}
              className="size-9 shrink-0 rounded border border-line/60 bg-bg object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-caption font-medium text-text">{boundInfo ? boundInfo.name : name}</div>
            {boundInfo?.isFrameOverride ? (
              <div className="truncate font-mono text-micro text-warning">{t.editor.variantsUi.frameOverride}</div>
            ) : width > 0 && height > 0 ? (
              <SizeText size={{ width, height }} className="font-mono text-micro text-muted tabular-nums" />
            ) : null}
          </div>
          {controls.includes('replace') && replace}
          {imgRef && !locked && (
            <Tooltip label={`Unbind ${boundInfo?.name ?? 'variable'}`}>
              <button
                type="button"
                aria-label={`Unbind ${boundInfo?.name ?? 'variable'}`}
                onClick={() => runNodeBind(target.editor, target.ids, 'image', null)}
                className={cn(
                  'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text',
                  FOCUS_RING,
                )}
              >
                <XIcon size={12} aria-hidden />
              </button>
            </Tooltip>
          )}
        </div>
        {photo && (
          <ViewOnlyFieldset off={locked}>
            <div className={cn('flex flex-col gap-2', locked && 'opacity-40')}>
              {controls.includes('fit') && (
                <FitTiles
                  target={target}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  photo={photo}
                  onCrop={canCrop ? () => startCropping(target) : undefined}
                />
              )}
              {(canCrop || canEdit) && (
                <div className="flex flex-col gap-2" data-testid={canEdit ? 'image-adjustments' : undefined}>
                  <div className={cn('grid gap-1.5', canCrop && canEdit ? 'grid-cols-2' : 'grid-cols-1')}>
                    {canCrop && (
                      <button
                        type="button"
                        data-testid="image-edit-crop"
                        onClick={() => startCropping(target)}
                        className={cn(PANEL_BUTTON, 'justify-center active:scale-[0.97]')}
                      >
                        <FrameCornersIcon size={13} aria-hidden className="shrink-0 text-muted" />
                        <span>{t.editor.bar.crop}</span>
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        aria-expanded={adjustOpen}
                        aria-pressed={adjustOpen}
                        data-testid="image-adjust-toggle"
                        onClick={() => setAdjustOpen((was) => !was)}
                        className={cn(
                          PANEL_BUTTON,
                          'justify-center active:scale-[0.97]',
                          adjustOpen && 'bg-accent-soft text-accent-text hover:bg-accent-soft',
                        )}
                      >
                        <MagicWandIcon
                          size={13}
                          aria-hidden
                          className={cn('shrink-0', adjustOpen ? 'text-accent-text' : 'text-muted')}
                        />
                        <span>{p.adjustTitle}</span>
                        {!adjustOpen && adjustCount > 0 && (
                          <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-accent-soft px-1 font-mono text-micro font-medium text-accent-text tabular-nums">
                            {adjustCount}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                  {canEdit && adjustOpen && (
                    <div className="flex flex-col gap-2.5 rounded-lg bg-field p-2.5">
                      <ImageAdjustments
                        picture={assetThumbnail(workspaceId, brandId, photo.paint.assetId)}
                        editor={target.editor}
                        p={p}
                        paint={photo.paint}
                        showOpacity={false}
                        onChange={(to) => setImage(target, photo.index, to)}
                      />
                    </div>
                  )}
                </div>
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
