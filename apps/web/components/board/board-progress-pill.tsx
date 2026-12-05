'use client'

// Top centered dark floating progress pill on the Board (`mocks/06-resize/resize-fill-light.png`):
// displays live progress for running AI jobs (`Making 4 takes · 1 of 4 ready`) and a working Stop
// button wired to `POST /w/[ws]/brands/[brand]/ai/jobs/[jobId]/cancel`.
import { useState } from 'react'

import type { ActiveBoardJob } from '@/lib/board/board-ai-poll.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function BoardProgressPill({
  jobs,
  canEdit,
  onStop,
}: {
  jobs: readonly ActiveBoardJob[]
  canEdit: boolean
  onStop: (jobId: string) => Promise<void>
}) {
  const t = useMessages()
  const a = t.board.ai
  const [stoppingId, setStoppingId] = useState<string | null>(null)

  const current = jobs[0]
  if (!current) return null

  const title =
    current.kind === 'resize'
      ? format(a.progressSizes, { total: current.total })
      : current.kind === 'refine'
        ? a.progressRefine
        : format(a.progressTakes, { total: current.total })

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
      className="pointer-events-auto absolute inset-x-0 top-4 z-30 mx-auto flex h-9 w-fit items-center gap-3 rounded-full bg-text px-4 text-small text-bg shadow-popover"
    >
      <span aria-hidden className="flex items-center gap-1">
        <span className="size-1.5 animate-pulse rounded-full bg-bg/80" />
        <span className="size-1.5 animate-pulse rounded-full bg-bg/60 [animation-delay:150ms]" />
        <span className="size-1.5 animate-pulse rounded-full bg-bg/40 [animation-delay:300ms]" />
      </span>

      <span className="font-semibold">{title}</span>

      {current.total > 1 && (
        <span className="font-mono text-caption opacity-75 tabular-nums">
          {format(a.progressReady, { ready: current.ready, total: current.total })}
        </span>
      )}

      {canEdit && (
        <button
          type="button"
          disabled={stoppingId === current.jobId}
          data-testid="board-stop-job"
          onClick={() => void handleStop()}
          className="ms-1 cursor-pointer rounded-full border border-bg/25 px-2.5 py-0.5 text-caption font-semibold transition-colors hover:bg-bg/15 disabled:opacity-60"
        >
          {stoppingId === current.jobId ? a.stopping : a.stop}
        </button>
      )}
    </div>
  )
}
