'use client'

// A photo's Fit segmented bar: Fill, Fit inside, Crop (for one photo), and Tile, with Tile scale
// shown underneath when Tile is chosen.
import type { ImageFill } from '@dazbee/editor'
import { ImageFit } from '@dazbee/schema'

import { Segments } from '@/components/editor/edit-panel/fields.tsx'
import { setImage, type Target } from '@/components/editor/edit-panel/target.ts'
import { TileScaleField } from '@/components/editor/paint/tile-scale-field.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

export function FitTiles({
  target,
  photo,
  onCrop,
}: {
  target: Target
  workspaceId: string
  brandId: string
  photo: { index: number; paint: ImageFill }
  onCrop?: (() => void) | undefined
}) {
  const p = useMessages().editor.props
  const fits = ImageFit.options.filter((fit) => fit !== 'crop' || onCrop)
  const pick = (fit: ImageFit) => {
    if (fit === 'crop') onCrop?.()
    else if (fit !== photo.paint.fit) setImage(target, photo.index, () => ({ fit }))
  }
  return (
    <div className="flex flex-col gap-2" data-testid="fit-card">
      <Segments name={p.fit} value={photo.paint.fit} options={fits} labels={p.fits} onSet={pick} />
      {photo.paint.fit === 'tile' && (
        <TileScaleField
          value={photo.paint.tileScale}
          editor={target.editor}
          onScale={(to) => setImage(target, photo.index, (now) => ({ tileScale: to(now.tileScale ?? 1) }))}
        />
      )}
    </div>
  )
}
