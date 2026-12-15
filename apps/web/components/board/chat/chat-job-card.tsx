'use client'

// Live Board AI job card inside Board chat (pen.dev C2, C3 & C4): tracks per-take progress
// against live `BoardAi` polling, shows inline failures + `Try again`, and collapses to a
// single `✓ N takes · <title> · done` bar once finished.
import { useEffect, useRef, useState } from 'react'

import type { BoardAi, BoardChatJobRef, BoardContent } from '@dazbee/schema'

import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretUpIcon,
  CheckIcon,
  CircleNotchIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

interface TakeRow {
  takeId: string
  label: string
  state: 'ready' | 'failed' | 'drawing'
}

export function ChatJobCard({
  job,
  boardAi,
  content,
  retryingTakeId,
  highlighted = false,
  onTryAgain,
  onStopJob,
  onFocusSection,
  onHoverSection,
}: {
  job: BoardChatJobRef
  boardAi: BoardAi | null
  content: BoardContent
  retryingTakeId: string | null
  highlighted?: boolean | undefined
  onTryAgain: (takeId: string) => void
  onStopJob: (jobId: string) => void
  onFocusSection?: ((sectionId: string) => void) | undefined
  onHoverSection?: ((sectionId: string | null) => void) | undefined
}) {
  const t = useMessages()
  const c = t.board.chat
  const [expandedDone, setExpandedDone] = useState(false)
  const cardRef = useRef<HTMLElement | null>(null)

  // Scroll the matching job card into view when the user hovers its section/take on the board (#493).
  useEffect(() => {
    if (!highlighted) return
    const el = cardRef.current
    if (!el) return
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [highlighted])

  const liveJob = boardAi?.jobs.find((j) => j.id === job.jobId)
  const rows = resolveTakeRows(job, boardAi, content)
  const total = Math.max(1, rows.length)
  const doneCount = rows.filter((r) => r.state === 'ready').length
  const failedRows = rows.filter((r) => r.state === 'failed')
  const running =
    liveJob?.state === 'waiting' || liveJob?.state === 'running' || rows.some((r) => r.state === 'drawing')
  const allDone = !running && failedRows.length === 0 && doneCount === total

  if (allDone && !expandedDone) {
    return (
      <button
        ref={(node) => {
          cardRef.current = node
        }}
        type="button"
        data-testid={`chat-job-done-${job.jobId}`}
        data-highlighted={highlighted ? 'true' : undefined}
        onClick={() => {
          setExpandedDone(true)
          if (job.sectionId) onFocusSection?.(job.sectionId)
        }}
        onMouseEnter={() => job.sectionId && onHoverSection?.(job.sectionId)}
        onMouseLeave={() => onHoverSection?.(null)}
        className={cn(
          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[0.75rem] border px-3 py-2 text-start text-caption transition-colors',
          highlighted
            ? 'border-accent bg-accent-soft/20 text-text'
            : 'border-line bg-surface/65 text-muted hover:border-line-strong hover:text-text',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <CheckIcon size={13} aria-hidden className="shrink-0 text-ok" />
          <span className="truncate">{format(c.doneSummary, { total, title: job.title })}</span>
        </span>
        <CaretDownIcon size={13} aria-hidden className="shrink-0" />
      </button>
    )
  }

  const percent = Math.round((doneCount / total) * 100)

  return (
    <div
      ref={(node) => {
        cardRef.current = node
      }}
      data-testid={`chat-job-card-${job.jobId}`}
      data-highlighted={highlighted ? 'true' : undefined}
      onMouseEnter={() => job.sectionId && onHoverSection?.(job.sectionId)}
      onMouseLeave={() => onHoverSection?.(null)}
      className={cn(
        'flex flex-col gap-3 rounded-[0.875rem] border p-3.5 transition-colors',
        highlighted ? 'border-accent bg-accent-soft/15' : 'border-line bg-surface/75',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => job.sectionId && onFocusSection?.(job.sectionId)}
          className="min-w-0 truncate text-start text-caption font-semibold text-text hover:underline"
        >
          {format(c.makingJob, { title: job.title })}
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-caption text-muted tabular-nums">
            {format(c.progressCount, { done: doneCount, total })}
          </span>
          {allDone && (
            <button
              type="button"
              aria-label={c.collapseChat}
              onClick={() => setExpandedDone(false)}
              className="grid size-5 cursor-pointer place-items-center rounded text-muted hover:text-text"
            >
              <CaretUpIcon size={12} aria-hidden />
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 w-full overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-accent-solid transition-[width] duration-300 ease-out"
          style={{ width: `${Math.max(running ? 10 : 0, percent)}%` }}
        />
      </div>

      {/* Per-take status rows */}
      <ul className="flex flex-col gap-1.5 text-caption">
        {rows.map((row) => (
          <li key={row.takeId} className="flex items-center justify-between gap-2">
            <span className="truncate text-text">{row.label}</span>
            {row.state === 'ready' ? (
              <span className="inline-flex items-center gap-1 font-medium text-ok">
                <CheckIcon size={12} aria-hidden />
                <span>{c.statusDone}</span>
              </span>
            ) : row.state === 'failed' ? (
              <span className="inline-flex items-center gap-1 font-medium text-danger">
                <XIcon size={12} aria-hidden />
                <span>{c.statusFailed}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-accent-text">
                <CircleNotchIcon size={12} aria-hidden className="animate-spin" />
                <span>{c.statusDrawing}</span>
              </span>
            )}
          </li>
        ))}
      </ul>

      {/* Compact inline failure box with one Try again button (pen.dev C2) */}
      {failedRows.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[0.625rem] border border-danger/25 bg-danger/10 p-2.5 text-caption">
          <p className="text-text">
            {failedRows.length === 1
              ? format(c.failedHint, { name: failedRows[0]?.label ?? '' })
              : format(c.failedManyHint, { names: failedRows.map((r) => r.label).join(', ') })}
          </p>
          <button
            type="button"
            disabled={retryingTakeId !== null}
            data-testid={`chat-try-again-${failedRows[0]?.takeId ?? job.jobId}`}
            onClick={() => {
              const first = failedRows[0]
              if (first) onTryAgain(first.takeId)
            }}
            className="inline-flex h-7 w-fit cursor-pointer items-center gap-1.5 rounded-[0.5rem] border border-line-strong bg-bg px-2.5 text-caption font-medium text-text hover:bg-hover active:scale-[0.97] disabled:opacity-50"
          >
            <ArrowsClockwiseIcon size={12} aria-hidden />
            <span>{retryingTakeId !== null ? t.board.ai.retrying : t.board.ai.tryAgain}</span>
          </button>
        </div>
      )}

      {running && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onStopJob(job.jobId)}
            className="cursor-pointer text-caption text-muted hover:text-text"
          >
            {t.board.ai.stop}
          </button>
        </div>
      )}
    </div>
  )
}

function resolveTakeRows(job: BoardChatJobRef, boardAi: BoardAi | null, content: BoardContent): TakeRow[] {
  if (job.kind === 'refine' && job.takeId) {
    const pic = content.pictures[job.takeId]
    const liveJob = boardAi?.jobs.find((j) => j.id === job.jobId)
    const state =
      liveJob?.state === 'done'
        ? 'ready'
        : liveJob?.state === 'failed' || liveJob?.state === 'cancelled'
          ? 'failed'
          : 'drawing'
    return [{ takeId: job.takeId, label: pic?.name || 'Take', state }]
  }

  const ids =
    job.takeIds && job.takeIds.length > 0
      ? job.takeIds
      : (boardAi?.takes.filter((t) => t.jobId === job.jobId).map((t) => t.takeId) ?? [])

  if (ids.length === 0) {
    const liveJob = boardAi?.jobs.find((j) => j.id === job.jobId)
    const state = liveJob?.state === 'done' ? 'ready' : liveJob?.state === 'failed' ? 'failed' : 'drawing'
    return [{ takeId: job.jobId, label: job.title, state }]
  }

  const liveJob = boardAi?.jobs.find((j) => j.id === job.jobId)
  const jobFailed = liveJob?.state === 'failed' || liveJob?.state === 'cancelled'
  return ids.map((takeId, index) => {
    const pic = content.pictures[takeId]
    const aiTake = boardAi?.takes.find((t) => t.takeId === takeId)
    const rawState = aiTake?.state ?? pic?.ai?.state
    const state: TakeRow['state'] =
      rawState === 'ready' || rawState === 'arrived' || rawState === 'editable' || Boolean(pic?.assetId)
        ? 'ready'
        : rawState === 'failed' || jobFailed
          ? 'failed'
          : 'drawing'
    return { takeId, label: pic?.name || `Take ${index + 1}`, state }
  })
}
