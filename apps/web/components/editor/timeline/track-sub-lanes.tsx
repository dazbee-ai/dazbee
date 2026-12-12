'use client'

// Expanded clip & motion-path sub-lanes split into fixed left labels and right-side draggable pill bars.
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

import type { Editor } from '@dazbee/editor'
import { MAX_TIMELINE_DURATION, type MotionClip, type MotionPath } from '@dazbee/schema'

import { CLIP_TONE, ClipKindGlyph } from '@/components/editor/edit-panel/animate-tab/motion-glyphs.tsx'
import { EyeIcon, EyeSlashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { TIMELINE_PAD_START } from './time-ruler.tsx'
import { formatShortSeconds, roundTime } from './timeline-snap.ts'

export type ClipDraft = { id: string; start: number; duration: number }

const MIN_CLIP = 0.05

function stepRangeKey(
  start: number,
  duration: number,
  edge: 'start' | 'end',
  commit: (nextStart: number, nextDur: number) => void,
) {
  return (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    const step = (event.shiftKey ? 0.5 : 0.1) * (event.key === 'ArrowRight' ? 1 : -1)
    if (edge === 'start') {
      const endAt = start + duration
      const nextStart = roundTime(Math.max(0, Math.min(endAt - MIN_CLIP, start + step)))
      if (Math.abs(nextStart - start) > 1e-4) commit(nextStart, roundTime(endAt - nextStart))
    } else {
      const nextDur = roundTime(Math.max(MIN_CLIP, Math.min(MAX_TIMELINE_DURATION - start, duration + step)))
      if (Math.abs(nextDur - duration) > 1e-4) commit(start, nextDur)
    }
  }
}

function clipTitle(clip: MotionClip, a: ReturnType<typeof useMessages>['editor']['animate']): string {
  if (clip.kind === 'enter') return a.enterStyles[clip.style]
  if (clip.kind === 'loop') return a.loopStyles[clip.style]
  if (clip.kind === 'exit') return a.exitStyles[clip.style]
  return a.transform
}

export function TrackSubLaneLabels({
  layerId,
  depth,
  clips,
  hasPath,
  selected,
  selectedClipId,
  viewOnly,
  editor,
  onOpenClip,
}: {
  layerId: string
  depth: number
  clips: readonly MotionClip[]
  hasPath: boolean
  selected: boolean
  selectedClipId: string | null
  viewOnly: boolean
  editor: Editor
  onOpenClip: (clipId: string) => void
}) {
  const a = useMessages().editor.animate
  const indent = 28 + Math.min(depth, 4) * 12

  return (
    <div className="flex flex-col bg-bg/45">
      {clips.map((clip) => {
        const tone = CLIP_TONE[clip.kind]
        const isPicked = selected && selectedClipId === clip.id
        const title = clipTitle(clip, a)
        const muted = clip.disabled === true
        return (
          <div
            key={clip.id}
            className={cn('group/sub flex h-9 items-center gap-1 bg-side pe-1.5', isPicked && 'bg-sel/75')}
            style={{ paddingInlineStart: indent }}
          >
            <button
              type="button"
              onClick={() => onOpenClip(clip.id)}
              className={cn(
                'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-start text-micro font-medium transition-colors',
                isPicked ? 'text-text' : 'text-muted hover:text-text',
                muted && 'opacity-50',
                FOCUS_RING,
              )}
            >
              <ClipKindGlyph kind={clip.kind} className={tone.icon} />
              <span className="truncate">{title}</span>
            </button>
            {!viewOnly && (
              <button
                type="button"
                aria-label={muted ? a.unmuteClip : a.muteClip}
                aria-pressed={muted}
                onClick={() =>
                  editor.session.run('node.upsertClip', {
                    id: layerId,
                    clip: muted ? { ...clip, disabled: undefined } : { ...clip, disabled: true },
                  })
                }
                className={cn(
                  'grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted transition-opacity hover:bg-hover hover:text-text',
                  muted ? 'opacity-90' : 'opacity-0 group-hover/sub:opacity-100 focus-visible:opacity-100',
                  FOCUS_RING,
                )}
              >
                {muted ? <EyeSlashIcon size={11} aria-hidden /> : <EyeIcon size={11} aria-hidden />}
              </button>
            )}
          </div>
        )
      })}

      {hasPath && (
        <div
          className={cn('flex h-9 items-center bg-side pe-2', selected && selectedClipId === '__path__' && 'bg-sel/75')}
          style={{ paddingInlineStart: indent }}
        >
          <button
            type="button"
            onClick={() => onOpenClip('__path__')}
            className={cn(
              'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-start text-micro font-medium transition-colors',
              selected && selectedClipId === '__path__' ? 'text-text' : 'text-muted hover:text-text',
              FOCUS_RING,
            )}
          >
            <ClipKindGlyph kind="path" className={CLIP_TONE.path.icon} />
            <span className="truncate">{a.path.title}</span>
          </button>
        </div>
      )}
    </div>
  )
}

export function TrackSubLaneBars({
  layerId,
  clips,
  path,
  clipDraft,
  pxPerSec,
  selected,
  selectedClipId,
  viewOnly,
  editor,
  onStartClipDrag,
  onCommitPath,
}: {
  layerId: string
  clips: readonly MotionClip[]
  path: MotionPath | undefined
  clipDraft: ClipDraft | null
  pxPerSec: number
  selected: boolean
  selectedClipId: string | null
  viewOnly: boolean
  editor: Editor
  onStartClipDrag: (
    clipId: string,
    initStart: number,
    initDur: number,
    mode: 'move' | 'start' | 'end',
    commit: (nextStart: number, nextDur: number) => void,
  ) => (event: ReactPointerEvent<HTMLElement>) => void
  onCommitPath: (nextStart: number, nextDur: number) => void
}) {
  const a = useMessages().editor.animate

  return (
    <div className="flex flex-col bg-bg/45">
      {clips.map((clip) => {
        const draft = clipDraft?.id === clip.id ? clipDraft : null
        const start = draft?.start ?? clip.start
        const dur = draft?.duration ?? clip.duration
        const pillLeft = TIMELINE_PAD_START + start * pxPerSec
        const pillWidth = Math.max(24, dur * pxPerSec)
        const tone = CLIP_TONE[clip.kind]
        const isPicked = selected && selectedClipId === clip.id
        const title = clipTitle(clip, a)
        const muted = clip.disabled === true
        return (
          <div key={clip.id} className="relative h-9">
            <div
              data-timeline-clip={clip.id}
              title={title}
              onPointerDown={onStartClipDrag(clip.id, clip.start, clip.duration, 'move', (s, d) =>
                editor.session.run('node.upsertClip', { id: layerId, clip: { ...clip, start: s, duration: d } }),
              )}
              className={cn(
                'group/pill absolute top-1 bottom-1 flex cursor-grab items-center rounded-lg border text-tiny font-medium select-none active:cursor-grabbing',
                tone.pill,
                isPicked && 'ring-2 ring-accent',
                muted && 'opacity-45',
              )}
              style={{ left: pillLeft, width: pillWidth }}
            >
              {!viewOnly && (
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={a.timeline.trimStart}
                  aria-valuemin={0}
                  aria-valuemax={roundTime(start + dur - MIN_CLIP)}
                  aria-valuenow={roundTime(start)}
                  onPointerDown={onStartClipDrag(clip.id, clip.start, clip.duration, 'start', (s, d) =>
                    editor.session.run('node.upsertClip', { id: layerId, clip: { ...clip, start: s, duration: d } }),
                  )}
                  onKeyDown={stepRangeKey(clip.start, clip.duration, 'start', (s, d) =>
                    editor.session.run('node.upsertClip', { id: layerId, clip: { ...clip, start: s, duration: d } }),
                  )}
                  className={cn('flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center', FOCUS_RING)}
                >
                  <span className="h-3 w-[3px] rounded-full bg-current opacity-40 transition-opacity group-hover/pill:opacity-85" />
                </div>
              )}
              <span className="flex min-w-0 flex-1 items-center justify-center overflow-hidden">
                {pillWidth >= 52 && (
                  <span dir="ltr" className="truncate font-mono text-micro font-medium tabular-nums">
                    {formatShortSeconds(dur)}
                  </span>
                )}
              </span>
              {!viewOnly && (
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={a.timeline.trimEnd}
                  aria-valuemin={roundTime(start + MIN_CLIP)}
                  aria-valuemax={MAX_TIMELINE_DURATION}
                  aria-valuenow={roundTime(start + dur)}
                  onPointerDown={onStartClipDrag(clip.id, clip.start, clip.duration, 'end', (s, d) =>
                    editor.session.run('node.upsertClip', { id: layerId, clip: { ...clip, start: s, duration: d } }),
                  )}
                  onKeyDown={stepRangeKey(clip.start, clip.duration, 'end', (s, d) =>
                    editor.session.run('node.upsertClip', { id: layerId, clip: { ...clip, start: s, duration: d } }),
                  )}
                  className={cn('flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center', FOCUS_RING)}
                >
                  <span className="h-3 w-[3px] rounded-full bg-current opacity-40 transition-opacity group-hover/pill:opacity-85" />
                </div>
              )}
            </div>
          </div>
        )
      })}

      {path && (
        <MotionPathSubLaneBar
          path={path}
          draft={clipDraft?.id === '__path__' ? clipDraft : null}
          pxPerSec={pxPerSec}
          picked={selected && selectedClipId === '__path__'}
          viewOnly={viewOnly}
          label={a.path.title}
          trimStartLabel={a.timeline.trimStart}
          trimEndLabel={a.timeline.trimEnd}
          onDrag={(mode) => onStartClipDrag('__path__', path.start, path.duration, mode, onCommitPath)}
          onCommit={onCommitPath}
        />
      )}
    </div>
  )
}

function MotionPathSubLaneBar({
  path,
  draft,
  pxPerSec,
  picked,
  viewOnly,
  label,
  trimStartLabel,
  trimEndLabel,
  onDrag,
  onCommit,
}: {
  path: MotionPath
  draft: ClipDraft | null
  pxPerSec: number
  picked: boolean
  viewOnly: boolean
  label: string
  trimStartLabel: string
  trimEndLabel: string
  onDrag: (mode: 'move' | 'start' | 'end') => (event: ReactPointerEvent<HTMLElement>) => void
  onCommit: (nextStart: number, nextDur: number) => void
}) {
  const start = draft?.start ?? path.start
  const dur = draft?.duration ?? path.duration
  const pillLeft = TIMELINE_PAD_START + start * pxPerSec
  const pillWidth = Math.max(24, dur * pxPerSec)
  return (
    <div className="relative h-9">
      <div
        data-timeline-path
        title={label}
        onPointerDown={onDrag('move')}
        className={cn(
          'group/pill absolute top-1 bottom-1 flex cursor-grab items-center rounded-lg border text-tiny font-medium select-none active:cursor-grabbing',
          CLIP_TONE.path.pill,
          picked && 'ring-2 ring-accent',
        )}
        style={{ left: pillLeft, width: pillWidth }}
      >
        {!viewOnly && (
          <div
            role="slider"
            tabIndex={0}
            aria-label={trimStartLabel}
            aria-valuemin={0}
            aria-valuemax={roundTime(start + dur - MIN_CLIP)}
            aria-valuenow={roundTime(start)}
            onPointerDown={onDrag('start')}
            onKeyDown={stepRangeKey(path.start, path.duration, 'start', onCommit)}
            className={cn('flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center', FOCUS_RING)}
          >
            <span className="h-3 w-[3px] rounded-full bg-current opacity-40 transition-opacity group-hover/pill:opacity-85" />
          </div>
        )}
        <span className="flex min-w-0 flex-1 items-center justify-center overflow-hidden">
          {pillWidth >= 52 && (
            <span dir="ltr" className="truncate font-mono text-micro font-medium tabular-nums">
              {formatShortSeconds(dur)}
            </span>
          )}
        </span>
        {!viewOnly && (
          <div
            role="slider"
            tabIndex={0}
            aria-label={trimEndLabel}
            aria-valuemin={roundTime(start + MIN_CLIP)}
            aria-valuemax={MAX_TIMELINE_DURATION}
            aria-valuenow={roundTime(start + dur)}
            onPointerDown={onDrag('end')}
            onKeyDown={stepRangeKey(path.start, path.duration, 'end', onCommit)}
            className={cn('flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center', FOCUS_RING)}
          >
            <span className="h-3 w-[3px] rounded-full bg-current opacity-40 transition-opacity group-hover/pill:opacity-85" />
          </div>
        )}
      </div>
    </div>
  )
}
