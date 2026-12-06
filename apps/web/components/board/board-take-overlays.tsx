'use client'

// What the Board's DOM overlay draws on and beside each take (`mocks/04-board`): its name and a line
// under it (when it came, Made editable, or its state), turning blue when picked; the size above it in
// a section of many sizes; the `vN` badge of a version stack; the waiting dots, the arriving line with
// its percentage, and the failed take's Try again; and the Open design chip of a take made editable.
import Link from 'next/link'

import { type Camera, toScreen } from '@dazbee/editor/camera'
import type { BoardAi, BoardTake } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import {
  ArrowsClockwiseIcon,
  ArrowUpRightIcon,
  StackIcon,
  StarIcon,
  WarningTriangleIcon,
} from '@/components/ui/icons.tsx'
import { takeArrivalPercent } from '@/lib/board/board-ai-poll.ts'
import { labelFits } from '@/lib/board/world-box.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

/** The smallest a take may be drawn on screen and still carry its badges and states inside it. */
const CHROME_MIN_WIDTH = 120
const CHROME_MIN_HEIGHT = 96

/** The sections whose takes are not all one size, whose takes show their size above them. */
function sectionsOfManySizes(takes: readonly [string, BoardTake][]): Set<string> {
  const sizeOf = new Map<string, string>()
  const many = new Set<string>()
  for (const [, take] of takes) {
    if (!take.sectionId) continue
    const size = `${take.width}x${take.height}`
    const seen = sizeOf.get(take.sectionId)
    if (seen === undefined) sizeOf.set(take.sectionId, size)
    else if (seen !== size) many.add(take.sectionId)
  }
  return many
}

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
  const locale = useLocale()
  const b = t.board
  const manySizes = sectionsOfManySizes(takes)
  const aiUpdatedAt = new Map(boardAi?.takes.map((view) => [view.takeId, view.updatedAt]) ?? [])

  return (
    <>
      {takes.map(([id, take]) => {
        // A take drawn too small for its name or its badges shows the picture alone, as the canvas draws it.
        if (!labelFits(camera, take.width)) return null
        const tl = toScreen(camera, { x: take.x, y: take.y })
        const sw = take.width * camera.zoom
        const sh = take.height * camera.zoom
        const roomy = sw >= CHROME_MIN_WIDTH && sh >= CHROME_MIN_HEIGHT
        const selected = selectedIds.includes(id)
        const versions = take.versions ?? []
        const versionIdx = versions.findIndex((v) => v.assetId === take.assetId)
        const shownVer = versionIdx >= 0 ? versionIdx + 1 : versions.length
        const arrivalPct = take.state === 'ready' ? null : takeArrivalPercent(boardAi, id)
        const arrivalText = `${arrivalPct ?? 0}%`
        const waiting = take.state === 'waiting' || take.state === 'running'
        const cameAt = versions.at(-1)?.createdAt ?? aiUpdatedAt.get(id)
        const line =
          take.state === 'failed'
            ? b.items.failed
            : waiting
              ? arrivalPct !== null
                ? b.items.arriving
                : b.items.waiting
              : take.designId
                ? b.items.madeEditable
                : cameAt
                  ? formatRelativeTime(locale, cameAt)
                  : null

        return (
          <div
            key={id}
            style={{
              transform: `translate3d(${Math.round(tl.x)}px, ${Math.round(tl.y)}px, 0)`,
              width: Math.round(sw),
            }}
            className="pointer-events-none absolute inset-s-0 top-0"
          >
            {take.sectionId && manySizes.has(take.sectionId) && (
              <span
                dir="auto"
                className={cn(
                  'absolute -top-5 inset-s-0 w-full truncate px-0.5 text-caption tabular-nums',
                  selected ? 'text-accent-text' : 'text-muted',
                )}
              >
                {format(b.items.takeSize, { w: take.width, h: take.height })}
              </span>
            )}

            <div style={{ height: Math.round(sh) }} className="relative overflow-hidden rounded-[0.75rem]">
              {roomy && versions.length > 1 && take.state === 'ready' && (
                <span className="absolute inset-e-2 top-2 rounded-full bg-text px-1.75 py-0.5 font-mono text-[0.625rem] text-bg">
                  {format(b.ai.versionLabel, { n: shownVer })}
                </span>
              )}

              {roomy && take.state === 'failed' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3">
                  <WarningTriangleIcon size={18} aria-hidden className="text-text" />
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
                      className={cn(
                        buttonStyles({ variant: 'outline', size: 'md' }),
                        'pointer-events-auto gap-1.5 ps-2.75',
                      )}
                    >
                      <ArrowsClockwiseIcon size={14} aria-hidden />
                      <span>{retryingTakeId === id ? b.ai.retrying : b.ai.tryAgain}</span>
                    </button>
                  )}
                </div>
              )}

              {roomy && waiting && arrivalPct !== null && (
                <>
                  {/* Covers the canvas's dashed waiting frame: an arriving take is a plain one. */}
                  <div aria-hidden className="absolute inset-0 bg-surface" />
                  <div
                    aria-hidden
                    className="absolute inset-x-0 top-0 border-b-[1.5px] border-accent bg-accent-soft transition-[height] duration-[var(--chrome)] ease-[var(--ease-out)]"
                    style={{ height: `${arrivalPct}%` }}
                  />
                  <span className="absolute bottom-2 inset-s-2 rounded-full bg-bg px-1.75 py-0.5 font-mono text-[0.625rem] text-text tabular-nums">
                    {arrivalText}
                  </span>
                </>
              )}

              {roomy && waiting && arrivalPct === null && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-caption text-muted">
                  <span aria-hidden className="flex gap-1">
                    <span className="size-1.5 animate-pulse rounded-full bg-muted" />
                    <span className="size-1.5 animate-pulse rounded-full bg-muted [animation-delay:0.2s]" />
                    <span className="size-1.5 animate-pulse rounded-full bg-muted [animation-delay:0.4s]" />
                  </span>
                  <span>{b.items.waiting}</span>
                </div>
              )}

              {roomy && take.designId && (
                <Link
                  href={brandPath(workspaceId, brandId, 'designs', take.designId)}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="pointer-events-auto absolute bottom-2 inset-s-2 inline-flex h-6.5 items-center gap-1.25 rounded-full bg-bg ps-1.75 pe-2.25 text-caption font-semibold text-text transition-colors duration-[var(--chrome-fast)] hover:bg-text hover:text-bg"
                >
                  <StackIcon size={12} aria-hidden />
                  <span>{b.items.openDesign}</span>
                  <ArrowUpRightIcon size={11} aria-hidden className="rtl:-scale-x-100" />
                </Link>
              )}
            </div>

            <div dir="auto" className="mt-1.5 flex flex-col px-0.5 leading-[1.3]">
              <span
                className={cn(
                  'flex items-center gap-1 truncate text-body font-medium',
                  selected ? 'text-accent-text' : 'text-text',
                )}
              >
                <span className="truncate">{take.name}</span>
                {take.starred && <StarIcon size={11} weight="fill" aria-hidden className="shrink-0 text-accent-text" />}
              </span>
              {line && <span className="truncate text-ctl-sm text-muted">{line}</span>}
            </div>
          </div>
        )
      })}
    </>
  )
}
