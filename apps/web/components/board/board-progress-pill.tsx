'use client'

// The dark progress pill at the top of the Board (`mocks/02-home/home-sent`): what the running AI job
// is making ("Sent from Home. Making 4 takes" right after a round was sent from Home), how many are
// ready, and Stop, wired to `POST /w/[ws]/brands/[brand]/ai/jobs/[jobId]/cancel`.
import { useState } from 'react'

import { FOCUS_RING } from '@/components/ui/looks.ts'
import type { ActiveBoardJob } from '@/lib/board/board-ai-poll.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function BoardProgressPill({
  jobs,
  canEdit,
  fromHome = false,
  onStop,
}: {
  jobs: readonly ActiveBoardJob[]
  canEdit: boolean
  /** Whether the board was opened by sending a round from Home, which that round's words say. */
  fromHome?: boolean
  onStop: (jobId: string) => Promise<void>
}) {
  const t = useMessages()
  const a = t.board.ai
  const [stoppingId, setStoppingId] = useState<string | null>(null)
  // The job the round sent from Home runs as: the first one the board shows, when it was opened so.
  const [homeJobId, setHomeJobId] = useState<string | null | undefined>(undefined)

  const current = jobs[0]
  if (homeJobId === undefined && current) setHomeJobId(fromHome ? current.jobId : null)
  if (!current) return null

  const title =
    current.kind === 'resize'
      ? format(a.progressSizes, { total: current.total })
      : current.kind === 'refine'
        ? a.progressRefine
        : format(current.jobId === homeJobId ? a.progressFromHome : a.progressTakes, {
            total: current.total,
          })

  const handleStop = async () => {
    if (stoppingId === current.jobId) return
    setStoppingId(current.jobId)
    try {
      await onStop(current.jobId)
    } finally {
      setStoppingId(null)
    }
  }

  return (
    <div
      role="status"
      data-testid="board-progress-pill"
      className={cn(
        'pop-in pointer-events-auto absolute inset-x-0 top-4.5 z-30 md:top-5.5 mx-auto flex h-10 w-fit items-center gap-2.5 rounded-full bg-text ps-4 text-ctl-sm whitespace-nowrap text-bg',
        canEdit ? 'pe-1.5' : 'pe-4',
      )}
    >
      <span aria-hidden className="flex items-center gap-0.75">
        <span className="studio-shim size-1.25 rounded-full bg-bg" />
        <span className="studio-shim size-1.25 rounded-full bg-bg [animation-delay:0.2s]" />
        <span className="studio-shim size-1.25 rounded-full bg-bg [animation-delay:0.4s]" />
      </span>

      <span>{title}</span>

      {current.total > 1 && (
        <span className="font-mono text-micro tabular-nums opacity-70">
          {format(a.progressReady, { ready: current.ready, total: current.total })}
        </span>
      )}

      {canEdit && (
        <button
          type="button"
          disabled={stoppingId === current.jobId}
          data-testid="board-stop-job"
          onClick={() => void handleStop()}
          className={cn(
            'h-7.5 cursor-pointer rounded-full px-3 font-semibold transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)] hovered:bg-bg/15 disabled:opacity-60',
            FOCUS_RING,
          )}
        >
          {stoppingId === current.jobId ? a.stopping : a.stop}
        </button>
      )}
    </div>
  )
}
