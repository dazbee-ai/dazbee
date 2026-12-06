'use client'

// Right Versions card inside the Board Refine overlay (`mocks/05-refine`): shows `vNext`
// placeholder (or live generating state), full stack of versions newest-first with `Showing`/`Show`
// switcher, and `+ Make vN a new take` button.
import type { BoardPicture } from '@dazbee/schema'

import { ClockIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

export function RefineVersions({
  workspaceId,
  brandId,
  take,
  generating,
  onSelectVersion,
  onMakeNewTake,
  onClose,
}: {
  workspaceId: string
  brandId: string
  take: BoardPicture
  generating: boolean
  onSelectVersion: (assetId: string) => void
  onMakeNewTake: (assetId: string, versionNumber: number) => void
  onClose: () => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const r = t.board.refine
  const a = t.board.ai

  const rawVersions = take.ai?.versions ?? []
  const versions =
    rawVersions.length > 0
      ? rawVersions
      : take.assetId
        ? [{ assetId: take.assetId, createdAt: new Date().toISOString() }]
        : []

  const activeIdx = versions.findIndex((v) => v.assetId === take.assetId)
  const shownIdx = activeIdx >= 0 ? activeIdx : Math.max(0, versions.length - 1)
  const shownVersion = versions[shownIdx]
  const shownNumber = shownIdx + 1
  const nextNumber = versions.length + 1

  return (
    <aside
      aria-label={r.versionsTitle}
      data-testid="refine-versions-card"
      className="flex max-h-[min(38rem,calc(100dvh-6rem))] w-[min(400px,100%)] shrink-0 flex-col rounded-[1.25rem] border border-line-strong bg-bg p-4"
    >
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2">
          <ClockIcon size={15} aria-hidden className="text-muted" />
          <h3 className="text-small font-semibold text-text">{r.versionsTitle}</h3>
          <span className="font-mono text-caption text-subtle tabular-nums">{versions.length}</span>
        </div>
        <button
          type="button"
          aria-label={r.close}
          onClick={onClose}
          className="grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
        >
          <XIcon size={14} />
        </button>
      </div>

      {/* Next version placeholder */}
      <div className="mb-2 flex items-center gap-3 rounded-[0.75rem] border border-dashed border-line-strong bg-surface/50 p-2.5">
        <div
          className={cn(
            'size-12 shrink-0 rounded-[0.5rem] bg-raised',
            generating && 'animate-pulse border border-accent bg-accent-soft/60',
          )}
        />
        <div className="min-w-0">
          <span className="block font-mono text-small font-semibold text-text">
            {format(a.versionLabel, { n: nextNumber })}
          </span>
          <span className="block text-caption text-muted">{generating ? r.generating : r.nextPlaceholder}</span>
        </div>
      </div>

      {/* Version stack newest-first */}
      <ul className="flex flex-1 flex-col gap-1.5 overflow-y-auto py-1">
        {[...versions].reverse().map((ver, revIdx) => {
          const num = versions.length - revIdx
          const isShowing = ver.assetId === take.assetId || (versions.length === 1 && revIdx === 0)
          return (
            <li
              key={`${ver.assetId}-${num}`}
              className={cn(
                'flex items-center gap-2.5 rounded-[0.75rem] border p-2 transition-colors',
                isShowing ? 'border-line-strong bg-surface' : 'border-transparent hover:bg-hover',
              )}
            >
              <span
                className={cn(
                  'size-12 shrink-0 overflow-hidden rounded-[0.5rem] border bg-raised',
                  isShowing ? 'border-accent' : 'border-line',
                )}
              >
                <img
                  src={brandPath(workspaceId, brandId, 'assets', ver.assetId, 'thumbnail')}
                  alt=""
                  className="size-full object-cover"
                />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-1 text-caption">
                  <span className="font-mono font-semibold text-text">{format(a.versionLabel, { n: num })}</span>
                  <span aria-hidden className="text-subtle">
                    ·
                  </span>
                  <span className="truncate font-medium text-text">{ver.message || r.firstTake}</span>
                </div>
                <span className="block font-mono text-[0.625rem] text-muted">
                  {formatRelativeTime(locale, ver.createdAt)}
                </span>
              </div>

              {isShowing ? (
                <span className="shrink-0 text-caption font-semibold text-accent-text">{r.showing}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectVersion(ver.assetId)}
                  className="h-7 shrink-0 cursor-pointer rounded-full border border-line-strong bg-bg px-2.5 text-caption font-medium text-text transition-colors hover:border-text hover:bg-hover"
                >
                  {r.show}
                </button>
              )}
            </li>
          )
        })}
      </ul>

      <div className="mt-3 border-t border-line pt-3">
        <p className="text-caption leading-relaxed text-muted">{r.stackNote}</p>
        {shownVersion && (
          <button
            type="button"
            data-testid="refine-make-new-take"
            onClick={() => onMakeNewTake(shownVersion.assetId, shownNumber)}
            className="studio-ghost mt-3 inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-line bg-transparent ps-3.5 pe-3 text-[0.8125rem] font-medium text-text"
          >
            <PlusIcon size={13} aria-hidden />
            <span>{format(r.makeNewTake, { n: shownNumber })}</span>
          </button>
        )}
      </div>
    </aside>
  )
}
