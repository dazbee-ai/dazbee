'use client'

// The Image tab of the floating colour picker: image preview with Replace pill, Fit segmented
// control, optional Tile scale, seven filter thumbnails, and five centered adjustment sliders.
import { useRef } from 'react'

import type { Editor } from '@dazbee/editor'
import { ImageFit, type ImagePaint } from '@dazbee/schema'

import { Segments } from '@/components/editor/edit-panel/fields.tsx'
import type { P } from '@/components/editor/edit-panel/target.ts'
import { ImagePickerButton } from '@/components/editor/image-picker.tsx'
import { ImageSquareIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { ImageAdjustments } from './image-adjustments.tsx'
import { TileScaleField } from './tile-scale-field.tsx'

export function ImageFillEditor({
  paint,
  workspaceId,
  brandId,
  editor,
  p,
  forText,
  onSet,
}: {
  paint: ImagePaint | null
  workspaceId: string
  brandId: string
  editor: Editor
  p: P
  forText: boolean
  onSet: (to: (now: ImagePaint | null) => ImagePaint) => void
}) {
  const c = useMessages().editor.bar.colourPanel
  const rootRef = useRef<HTMLDivElement>(null)
  const picture = paint ? brandPath(workspaceId, brandId, 'assets', paint.assetId, 'thumbnail') : null
  const fits = ImageFit.options.filter((fit) => !forText || fit !== 'crop')

  return (
    <div ref={rootRef} tabIndex={-1} className="outline-none">
      {!paint || !picture ? (
        <div className="flex flex-col items-center gap-3 py-6" data-testid="image-fill-empty">
          <ImagePickerButton
            workspaceId={workspaceId}
            brandId={brandId}
            title={c.chooseImage}
            testId="paint-image"
            className={cn(
              'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-line bg-bg px-4 text-small font-medium text-text hover:bg-hover',
              FOCUS_RING,
            )}
            onPick={(asset) => {
              onSet(() => ({ type: 'image', assetId: asset.id, fit: 'fill', opacity: 1 }))
              requestAnimationFrame(() => rootRef.current?.focus({ preventScroll: true }))
            }}
          >
            <ImageSquareIcon size={15} aria-hidden />
            <span>{c.chooseImage}</span>
          </ImagePickerButton>
        </div>
      ) : (
        <div className="flex flex-col gap-3" data-testid="image-fill-editor">
          {/* Image preview with floating Replace pill */}
          <div className="relative h-33 w-full overflow-hidden rounded-xl border border-line bg-surface">
            <img src={picture} alt="" draggable={false} className="size-full object-cover" />
            <ImagePickerButton
              workspaceId={workspaceId}
              brandId={brandId}
              title={p.replaceImageTitle}
              testId="paint-replace-image"
              className={cn(
                'absolute end-2.5 bottom-2.5 inline-flex h-8 cursor-pointer items-center rounded-full border border-line bg-bg px-3.5 text-small font-semibold text-text shadow-sm hover:bg-hover',
                FOCUS_RING,
              )}
              onPick={(asset) => onSet((now) => ({ ...(now ?? paint), assetId: asset.id }))}
            >
              <span>{p.replaceImage}</span>
            </ImagePickerButton>
          </div>

          {/* Fit */}
          <div className="flex flex-col gap-1.5">
            <span className="text-small font-semibold text-text">{p.fit}</span>
            <Segments
              name={p.fit}
              value={paint.fit}
              options={fits}
              labels={p.fits}
              onSet={(fit) => onSet((now) => ({ ...(now ?? paint), fit }))}
            />
            {paint.fit === 'tile' && (
              <TileScaleField
                value={paint.tileScale}
                editor={editor}
                onScale={(to) =>
                  onSet((now) => {
                    const cur = now ?? paint
                    return { ...cur, tileScale: to(cur.tileScale ?? 1) }
                  })
                }
              />
            )}
          </div>

          {/* Filters + Adjust sliders */}
          <ImageAdjustments
            picture={picture}
            editor={editor}
            p={p}
            paint={paint}
            showOpacity={!forText}
            onChange={(change) =>
              onSet((now) => {
                const cur = now ?? paint
                return { ...cur, ...change(cur) }
              })
            }
          />
        </div>
      )}
    </div>
  )
}
