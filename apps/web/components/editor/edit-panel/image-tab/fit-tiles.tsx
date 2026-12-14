'use client'

// A photo's borderless Fit segmented bar on bg-field: Fill, Fit inside, Crop (for one photo),
// and Tile, with Tile scale shown underneath when Tile is chosen.
import type { ImageFill } from '@dazbee/editor'
import { ImageFit } from '@dazbee/schema'

import { setImage, type Target } from '@/components/editor/edit-panel/target.ts'
import { TileScaleField } from '@/components/editor/paint/tile-scale-field.tsx'
import { FOCUS_RING, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { cn } from '@/lib/cn.ts'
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
    <div className="flex flex-col gap-1.5" data-testid="fit-card">
      <RadioGroup
        label={p.fit}
        options={fits}
        value={photo.paint.fit}
        onPick={pick}
        className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-field p-0.5"
      >
        {fits.map((fit) => (
          <Radio
            key={fit}
            value={fit}
            data-value={fit}
            className={cn(
              'h-6.5 min-w-0 cursor-pointer truncate rounded-[0.3125rem] px-1.5 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:text-text aria-checked:bg-raised aria-checked:text-text aria-checked:shadow-[0_1px_2px_rgb(0_0_0/0.14)]',
              TOUCH_FIELD,
              FOCUS_RING,
            )}
          >
            {p.fits[fit]}
          </Radio>
        ))}
      </RadioGroup>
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
