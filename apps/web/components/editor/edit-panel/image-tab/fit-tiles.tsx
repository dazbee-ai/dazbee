'use client'

// A photo's Fit segmented bar: Fill, Fit inside, Crop (for one photo), and Tile, with Tile scale
// shown underneath when Tile is chosen.
import type { ReactNode } from 'react'

import type { ImageFill } from '@dazbee/editor'
import { ImageFit } from '@dazbee/schema'

import { PanelPart, Segments } from '@/components/editor/edit-panel/fields.tsx'
import { setImage, type Target } from '@/components/editor/edit-panel/target.ts'
import { TileScaleField } from '@/components/editor/paint/tile-scale-field.tsx'
import { PANEL_PART } from '@/components/editor/styles.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function FitTiles({
  target,
  photo,
  onCrop,
  headed,
}: {
  target: Target
  workspaceId: string
  brandId: string
  photo: { index: number; paint: ImageFill }
  onCrop?: (() => void) | undefined
  headed: boolean
}) {
  const p = useMessages().editor.props
  const fits = ImageFit.options.filter((fit) => fit !== 'crop' || onCrop)
  const pick = (fit: ImageFit) => {
    if (fit === 'crop') onCrop?.()
    else if (fit !== photo.paint.fit) setImage(target, photo.index, () => ({ fit }))
  }
  return (
    <Titled id="fit-card" title={p.fit} headed={headed}>
      <Segments name={p.fit} value={photo.paint.fit} options={fits} labels={p.fits} onSet={pick} />
      {photo.paint.fit === 'tile' && (
        <div className="mt-2">
          <TileScaleField
            value={photo.paint.tileScale}
            editor={target.editor}
            onScale={(to) => setImage(target, photo.index, (now) => ({ tileScale: to(now.tileScale ?? 1) }))}
          />
        </div>
      )}
    </Titled>
  )
}

function Titled({ id, title, headed, children }: { id: string; title: string; headed: boolean; children: ReactNode }) {
  if (headed)
    return (
      <PanelPart id={id} title={title}>
        {children}
      </PanelPart>
    )
  return (
    <section aria-label={title} data-testid={id} className={PANEL_PART}>
      {children}
    </section>
  )
}
