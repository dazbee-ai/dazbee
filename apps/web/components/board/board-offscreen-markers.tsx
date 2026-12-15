'use client'

// Clickable directional off-screen edge markers (Spec B, #493): shown when an AI section lands
// while the user moved/zoomed within the last 3s (so we never hijack their camera). Clicking
// smoothly glides the camera to the section; panning it into view dismisses the marker cleanly.
import { useEffect } from 'react'

import { itemsOnPage, sectionBoxes } from '@dazbee/editor/board'
import type { BoardContent, BoardPageId } from '@dazbee/schema'

import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { type BoardCameraStore, useBoardCamera } from './use-board-camera.ts'

export function BoardOffscreenMarkers({
  content,
  pageId,
  cameraStore,
  viewport,
  sectionIds,
  onFocusSection,
  onDismiss,
}: {
  content: BoardContent
  pageId: BoardPageId
  cameraStore: BoardCameraStore
  viewport: { width: number; height: number }
  sectionIds: readonly string[]
  onFocusSection: (sectionId: string) => void
  onDismiss: (sectionId: string) => void
}) {
  const c = useMessages().board.chat
  const camera = useBoardCamera(cameraStore)

  const page = itemsOnPage(content, pageId)
  const boxes = sectionBoxes(page)

  const visibleNow: string[] = []
  const markers: {
    id: string
    x: number
    y: number
    angleDeg: number
    label: string
    done: boolean
  }[] = []

  const w = Math.max(1, viewport.width)
  const h = Math.max(1, viewport.height)

  for (const id of sectionIds) {
    const sec = boxes.find((b) => b.id === id)
    if (!sec) {
      visibleNow.push(id)
      continue
    }
    const x0 = sec.rect.x * camera.zoom + camera.x
    const y0 = sec.rect.y * camera.zoom + camera.y
    const x1 = x0 + sec.rect.width * camera.zoom
    const y1 = y0 + sec.rect.height * camera.zoom

    // Dismiss automatically once the section is inside the viewport (prototype index.html:358).
    if (x0 > 0 && y0 > 0 && x1 < w && y1 < h) {
      visibleNow.push(id)
      continue
    }

    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const vx = cx - w / 2
    const vy = cy - h / 2
    const padX = Math.min(110, w / 2 - 20)
    const padY = Math.min(72, h / 2 - 20)
    const k = Math.min(Math.abs((w / 2 - padX) / (vx || 1e-6)), Math.abs((h / 2 - padY) / (vy || 1e-6)), 1)
    const mx = w / 2 + vx * k
    const my = h / 2 + vy * k
    const angleDeg = (Math.atan2(vy, vx) * 180) / Math.PI

    const secTakes = page.pictures.filter(([, pic]) => pic.sectionId === id && pic.ai)
    const n = Math.max(1, secTakes.length)
    const isSizes = sec.section.title.toLowerCase().includes('size')
    const done =
      secTakes.length > 0 && secTakes.every(([, pic]) => pic.ai?.state === 'ready' || pic.ai?.state === 'failed')
    const template = isSizes
      ? done
        ? c.sizesReadyEdge
        : c.makingSizesEdge
      : done
        ? c.takesReadyEdge
        : c.makingTakesEdge

    markers.push({ id, x: mx, y: my, angleDeg, label: format(template, { n }), done })
  }

  const visibleKey = visibleNow.join(',')
  useEffect(() => {
    if (!visibleKey) return
    for (const id of visibleKey.split(',')) onDismiss(id)
  }, [visibleKey, onDismiss])

  if (markers.length === 0) return null

  return (
    <div className="pointer-events-none absolute inset-0 z-25 overflow-hidden">
      {markers.map((marker) => (
        <button
          key={marker.id}
          type="button"
          data-testid={`board-offscreen-marker-${marker.id}`}
          onClick={() => onFocusSection(marker.id)}
          style={{
            transform: `translate(${Math.round(marker.x)}px, ${Math.round(marker.y)}px) translate(-50%, -50%)`,
          }}
          className={cn(
            'pointer-events-auto absolute start-0 top-0 inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-caption font-semibold shadow-panel transition-colors duration-150 active:scale-[0.97]',
            marker.done
              ? 'border-accent bg-accent-solid text-on-accent hover:bg-accent-solid-hover'
              : 'border-line-strong bg-surface text-text hover:bg-hover',
          )}
        >
          <span>{marker.label}</span>
          <span
            aria-hidden
            style={{ transform: `rotate(${marker.angleDeg.toFixed(1)}deg)` }}
            className="inline-block size-0 border-y-[4.5px] border-s-[7px] border-y-transparent border-s-current"
          />
        </button>
      ))}
    </div>
  )
}
