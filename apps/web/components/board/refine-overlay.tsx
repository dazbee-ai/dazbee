'use client'

// Canvas-only Refine overlay (pen.dev C3, Spec B #491): lets the person paint directly on the
// take with the compact floating brush toolbar below it while typing their words in the docked
// Board chat panel beside the canvas. No words input box sits on the canvas.
import { useEffect } from 'react'

import type { BoardPicture } from '@dazbee/schema'

import { XIcon } from '@/components/ui/icons.tsx'
import type { RefineStroke } from '@/lib/board/refine-marks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { RefineCanvas } from './refine-canvas.tsx'
import { RefineVersions } from './refine-versions.tsx'

export function RefineOverlay({
  workspaceId,
  brandId,
  take,
  strokes,
  generating,
  onStrokesChange,
  onSelectVersion,
  onMakeNewTake,
  onClose,
}: {
  workspaceId: string
  brandId: string
  take: BoardPicture
  strokes: RefineStroke[]
  generating: boolean
  onStrokesChange: (next: RefineStroke[]) => void
  onSelectVersion: (assetId: string) => void
  onMakeNewTake: (assetId: string, versionNumber: number) => void
  onClose: () => void
}) {
  const r = useMessages().board.refine

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  if (!take.assetId) return null

  const versions = take.ai?.versions ?? []
  const versionCount = Math.max(1, versions.length)
  const activeIdx = versions.findIndex((v) => v.assetId === take.assetId)
  const shownVersionNumber = activeIdx >= 0 ? activeIdx + 1 : versionCount

  return (
    <div
      role="region"
      aria-label={r.title}
      data-testid="board-refine-overlay"
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto absolute inset-0 z-25 flex flex-col justify-between bg-bg/85 p-6 backdrop-blur-[3px]"
    >
      {/* Top bar with Refine heading + close button */}
      <div className="flex items-center justify-between gap-2 ps-2 pt-1">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-lead font-semibold tracking-tight text-text">{r.title}</h2>
          <span className="truncate text-small text-muted">{take.name}</span>
        </div>

        <button
          type="button"
          aria-label={r.close}
          data-testid="refine-close"
          onClick={onClose}
          className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-caption text-muted hover:text-text"
        >
          <XIcon size={14} aria-hidden />
          <span>{r.close}</span>
        </button>
      </div>

      {/* Main painting surface + optional Versions card */}
      <div className="flex min-h-0 flex-1 flex-wrap items-center justify-center gap-8 py-4 lg:flex-nowrap">
        <RefineCanvas
          imageUrl={brandPath(workspaceId, brandId, 'assets', take.assetId)}
          width={take.width}
          height={take.height}
          versionNumber={shownVersionNumber}
          strokes={strokes}
          onStrokesChange={onStrokesChange}
        />

        {versions.length > 1 && (
          <RefineVersions
            workspaceId={workspaceId}
            brandId={brandId}
            take={take}
            generating={generating}
            onSelectVersion={onSelectVersion}
            onMakeNewTake={onMakeNewTake}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  )
}
