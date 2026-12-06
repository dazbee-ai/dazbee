'use client'

// Take labels, version badges (`vN`), Waiting/Arriving/Failed AI status states (with `Try again`),
// and `"Open design ↗"` chips rendered in the Board DOM overlay.
import Link from 'next/link'

import { type Camera, toScreen } from '@dazbee/editor/camera'
import type { BoardAi, BoardTake } from '@dazbee/schema'

import { ArrowsClockwiseIcon, ArrowUpRightIcon, StarIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { takeArrivalPercent } from '@/lib/board/board-ai-poll.ts'
import { labelFits } from '@/lib/board/world-box.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** The smallest a take may be drawn on screen and still carry its badges and states inside it. */
const CHROME_MIN_WIDTH = 120
const CHROME_MIN_HEIGHT = 96

export function BoardTakeOverlays({
  workspaceId,
  brandId,
  takes,
  camera,
  selectedIds,
  boardAi,
  canEdit,
  retryingTakeId,
  onTryAgain,
}: {
  workspaceId: string
  brandId: string
  takes: readonly [string, BoardTake][]
  camera: Camera
  selectedIds: readonly string[]
  boardAi: BoardAi | null
  canEdit: boolean
  retryingTakeId: string | null
  onTryAgain: (takeId: string) => void
}) {
  const t = useMessages()
  const b = t.board

  return (
    <>
      {takes.map(([id, take]) => {
        const tl = toScreen(camera, { x: take.x, y: take.y })
        const sw = take.width * camera.zoom
        const sh = take.height * camera.zoom
        const selected = selectedIds.includes(id)
        const versions = take.versions ?? []
        const versionIdx = versions.findIndex((v) => v.assetId === take.assetId)
        const shownVer = versionIdx >= 0 ? versionIdx + 1 : versions.length
        const arrivalPct = takeArrivalPercent(boardAi, id)
        const arrivalText = arrivalPct !== null ? `${arrivalPct}%` : null

        // A take drawn too small for its name or its badges shows the picture alone, as the canvas draws it.
        if (!labelFits(camera, take.width)) return null
        const roomy = sw >= CHROME_MIN_WIDTH && sh >= CHROME_MIN_HEIGHT

        return (
          <div
            key={id}
            style={{
              transform: `translate3d(${Math.round(tl.x)}px, ${Math.round(tl.y)}px, 0)`,
              width: Math.round(sw),
            }}
            className="pointer-events-none absolute inset-s-0 top-0"
          >
            <div
              dir="auto"
              className={cn(
                'absolute -top-5 inset-s-0 flex w-full items-center justify-between gap-1 font-mono text-[0.6875rem]',
                selected ? 'text-accent-text' : 'text-muted',
              )}
            >
              <span className="truncate">{format(b.items.takeEyebrow, { w: take.width, h: take.height })}</span>
              {take.starred && <StarIcon size={11} weight="fill" aria-hidden className="shrink-0 text-accent-text" />}
            </div>

            {roomy && versions.length > 1 && take.state === 'ready' && (
              <span className="absolute inset-e-2 top-2 rounded-full bg-text/85 px-1.5 py-0.5 font-mono text-[0.625rem] font-semibold text-bg">
                {format(b.ai.versionLabel, { n: shownVer })}
              </span>
            )}

            {roomy && (take.state === 'waiting' || take.state === 'running' || take.state === 'failed') && (
              <div
                dir="auto"
                style={{ height: Math.round(sh) }}
                className="relative grid place-items-center overflow-hidden rounded-[0.625rem] px-3 text-center"
              >
                {take.state === 'failed' ? (
                  <div className="flex flex-col items-center gap-2 text-muted">
                    <WarningCircleIcon size={18} aria-hidden />
                    <span className="text-caption">{b.items.failed}</span>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={retryingTakeId === id}
                        data-testid={`take-try-again-${id}`}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation()
                          onTryAgain(id)
                        }}
                        className="pointer-events-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-line-strong bg-bg px-2.5 text-caption font-semibold text-text shadow-sm transition-colors hover:border-text hover:bg-hover disabled:opacity-50"
                      >
                        <ArrowsClockwiseIcon size={12} aria-hidden />
                        <span>{retryingTakeId === id ? b.ai.retrying : b.ai.tryAgain}</span>
                      </button>
                    )}
                  </div>
                ) : arrivalPct !== null && arrivalText ? (
                  <>
                    <div
                      aria-hidden
                      className="absolute inset-x-0 top-0 border-b border-accent bg-accent-soft/55 transition-[height] duration-300"
                      style={{ height: `${arrivalPct}%` }}
                    />
                    <span className="relative rounded-full bg-text/85 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-bg tabular-nums">
                      {arrivalText}
                    </span>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <span aria-hidden className="flex items-center gap-1">
                      <span className="size-1.5 animate-pulse rounded-full bg-subtle" />
                      <span className="size-1.5 animate-pulse rounded-full bg-subtle [animation-delay:150ms]" />
                      <span className="size-1.5 animate-pulse rounded-full bg-subtle [animation-delay:300ms]" />
                    </span>
                    <span className="font-mono text-caption text-muted">{b.items.waiting}</span>
                  </div>
                )}
              </div>
            )}

            {roomy && take.designId && (
              <Link
                href={brandPath(workspaceId, brandId, 'designs', take.designId)}
                onPointerDown={(event) => event.stopPropagation()}
                style={{ top: Math.round(sh - 34) }}
                className="pointer-events-auto absolute inset-s-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-bg/92 px-2.5 py-1 text-caption font-semibold text-text shadow-panel backdrop-blur-sm transition-colors hover:bg-text hover:text-bg"
              >
                <span>{b.items.openDesign}</span>
                <ArrowUpRightIcon size={11} aria-hidden />
              </Link>
            )}

            <div
              dir="auto"
              style={{ marginTop: Math.round(sh) + 6 }}
              className="truncate text-caption font-semibold text-text"
            >
              {take.name}
            </div>
          </div>
        )
      })}
    </>
  )
}
