'use client'

// One layer's timeline row split into fixed left label (`TrackRowLabel`) and right-side scrollable
// lane (`TrackRowLane`) with active-span trim/drag and expandable clip sub-lanes.
import { memo, type RefObject } from 'react'

import { adjustMotionForTrim } from '@dazbee/doc'
import type { Editor } from '@dazbee/editor'
import { type Design, MAX_TIMELINE_DURATION, type Paint } from '@dazbee/schema'

import { pickSwitcherTab } from '@/components/editor/edit-store.ts'
import { iconOf, isLocked } from '@/components/editor/layer-looks.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import type { Row } from '@/lib/editor/layer-tree.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { shownLayerName } from '@/lib/layer-name.ts'

import { TIMELINE_PAD_START } from './time-ruler.tsx'
import { formatShortSeconds, roundTime } from './timeline-snap.ts'
import { TrackSubLaneBars, TrackSubLaneLabels } from './track-sub-lanes.tsx'
import { useTrackDrag } from './use-track-drag.ts'
import { VideoFilmstripOverlay, VideoMuteButton, visibleVideoFillOf } from './video-span.tsx'

interface TrackRowLabelProps {
  row: Row
  frameId: string
  selected: boolean
  selectedClipId: string | null
  expanded: boolean
  onToggleExpand: (id: string) => void
  editor: Editor
}

interface TrackRowLaneProps {
  row: Row
  design: Design
  designVersion: number
  allLayerIds: readonly string[]
  frameId: string
  duration: number
  pxPerSec: number
  selected: boolean
  selectedClipId: string | null
  expanded: boolean
  onSnapGuide: (at: number | null) => void
  onDragReach: (endSec: number | null, pinUntilNextVersion?: boolean) => void
  onDragActive: (active: boolean) => void
  scrollerRef: RefObject<HTMLDivElement | null>
  editor: Editor
}

const MIN_SPAN = 0.1

function sameLabelProps(a: TrackRowLabelProps, b: TrackRowLabelProps): boolean {
  return (
    a.frameId === b.frameId &&
    a.selected === b.selected &&
    a.expanded === b.expanded &&
    (!a.expanded || a.selectedClipId === b.selectedClipId) &&
    a.onToggleExpand === b.onToggleExpand &&
    a.editor === b.editor &&
    a.row.id === b.row.id &&
    a.row.node === b.row.node &&
    a.row.depth === b.row.depth
  )
}

function sameLaneProps(a: TrackRowLaneProps, b: TrackRowLaneProps): boolean {
  return (
    a.design === b.design &&
    a.designVersion === b.designVersion &&
    a.allLayerIds === b.allLayerIds &&
    a.frameId === b.frameId &&
    a.duration === b.duration &&
    a.pxPerSec === b.pxPerSec &&
    a.selected === b.selected &&
    a.expanded === b.expanded &&
    (!a.expanded || a.selectedClipId === b.selectedClipId) &&
    a.onSnapGuide === b.onSnapGuide &&
    a.onDragReach === b.onDragReach &&
    a.onDragActive === b.onDragActive &&
    a.scrollerRef === b.scrollerRef &&
    a.editor === b.editor &&
    a.row.id === b.row.id &&
    a.row.node === b.row.node
  )
}

export const TrackRowLabel = memo(function TrackRowLabel({
  row,
  frameId,
  selected,
  selectedClipId,
  expanded,
  onToggleExpand,
  editor,
}: TrackRowLabelProps) {
  const t = useMessages().editor
  const a = t.animate
  const viewOnly = useViewOnly()
  const { id, node, depth } = row
  const readOnly = viewOnly || isLocked(node)
  const motion = node.props.motion
  const clips = motion?.clips ?? []
  const hasPath = motion?.path !== undefined
  const hasSubLanes = clips.length > 0 || hasPath
  const LayerIcon = iconOf(node, t.layouts)
  const name = shownLayerName(node)
  const videoFill = visibleVideoFillOf(node)
  const nodeFills = (node.props as { fills?: readonly Paint[] }).fills ?? []

  const selectLayer = () => {
    editor.select([id])
    editor.playback.focusLayer(frameId, id)
  }

  const openSubClip = (clipId: string) => {
    editor.select([id])
    editor.playback.setSelectedClip(clipId)
    pickSwitcherTab('animate')
  }

  return (
    <div className="flex flex-col border-b border-line/60" data-timeline-layer={id}>
      <div
        className={cn('flex h-11 items-center gap-1 px-2', selected ? 'bg-sel' : 'bg-side')}
        style={{ paddingInlineStart: 8 + Math.min(depth, 4) * 12 }}
      >
        {hasSubLanes ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={format(expanded ? a.timeline.collapseLayer : a.timeline.expandLayer, { name })}
            onClick={() => onToggleExpand(id)}
            className={cn(
              'grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            <CaretRightIcon
              size={11}
              aria-hidden
              className={cn('transition-transform duration-150', expanded && 'rotate-90')}
            />
          </button>
        ) : (
          <span aria-hidden className="size-5 shrink-0" />
        )}

        <button
          type="button"
          onClick={selectLayer}
          onDoubleClick={() => {
            selectLayer()
            pickSwitcherTab('animate')
          }}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-start text-tiny font-medium transition-colors',
            selected ? 'text-text' : 'text-muted hover:text-text',
            FOCUS_RING,
          )}
        >
          <LayerIcon size={13} aria-hidden className="shrink-0 opacity-75" />
          <span className="truncate">{name}</span>
        </button>

        {videoFill && (
          <VideoMuteButton
            editor={editor}
            nodeId={id}
            fills={nodeFills}
            fillIndex={videoFill.index}
            muted={videoFill.paint.muted === true}
            viewOnly={readOnly}
          />
        )}
      </div>

      {expanded && hasSubLanes && (
        <TrackSubLaneLabels
          layerId={id}
          depth={depth}
          clips={clips}
          hasPath={hasPath}
          selected={selected}
          selectedClipId={selectedClipId}
          viewOnly={readOnly}
          editor={editor}
          onOpenClip={openSubClip}
        />
      )}
    </div>
  )
}, sameLabelProps)

export const TrackRowLane = memo(function TrackRowLane({
  row,
  design,
  designVersion,
  allLayerIds,
  frameId,
  duration,
  pxPerSec,
  selected,
  selectedClipId,
  expanded,
  onSnapGuide,
  onDragReach,
  onDragActive,
  scrollerRef,
  editor,
}: TrackRowLaneProps) {
  const a = useMessages().editor.animate
  const viewOnly = useViewOnly()
  const { id, node } = row
  const readOnly = viewOnly || isLocked(node)
  const motion = node.props.motion
  const clips = motion?.clips ?? []
  const path = motion?.path
  const hasSubLanes = clips.length > 0 || path !== undefined
  const name = shownLayerName(node)
  const videoFill = visibleVideoFillOf(node)

  const selectLayer = () => {
    editor.select([id])
    editor.playback.focusLayer(frameId, id)
  }

  const openSubClip = (clipId: string) => {
    editor.select([id])
    editor.playback.setSelectedClip(clipId)
    pickSwitcherTab('animate')
  }

  const { spanDraft, clipDraft, startSpanDrag, startClipDrag, stepTrimKey } = useTrackDrag({
    id,
    design,
    designVersion,
    allLayerIds,
    duration,
    pxPerSec,
    viewOnly: readOnly,
    videoFill,
    editor,
    scrollerRef,
    onSnapGuide,
    onDragReach,
    onDragActive,
    onSelectLayer: selectLayer,
    onOpenSubClip: openSubClip,
  })

  const oldStart = motion?.trimStart ?? 0
  const oldEnd = motion?.trimEnd ?? duration
  const preview = spanDraft
    ? adjustMotionForTrim(
        clips,
        path,
        oldStart,
        oldEnd,
        spanDraft.trimStart,
        spanDraft.trimEnd,
        Math.max(duration, spanDraft.trimEnd),
      )
    : null
  const shownClips = preview?.clips ?? clips
  const shownPath = preview ? preview.path : path

  const rawTrimStart = spanDraft?.trimStart ?? oldStart
  const rawTrimEnd = spanDraft?.trimEnd ?? oldEnd
  const trimStart = clipDraft ? Math.min(rawTrimStart, clipDraft.start) : rawTrimStart
  const trimEnd = clipDraft ? Math.max(rawTrimEnd, clipDraft.start + clipDraft.duration) : rawTrimEnd
  const spanLeft = TIMELINE_PAD_START + trimStart * pxPerSec
  const spanWidth = Math.max(16, (trimEnd - trimStart) * pxPerSec)
  const canSlideSpan = !readOnly && trimEnd - trimStart < duration - 0.01
  const endX = TIMELINE_PAD_START + duration * pxPerSec

  return (
    <div className="flex flex-col border-b border-line/60">
      <div className={cn('relative h-11', selected && 'bg-sel/55')}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 end-0 border-s border-dashed border-line"
          style={{ left: endX }}
        />
        <div
          data-timeline-span={id}
          title={name}
          onPointerDown={startSpanDrag('move')}
          className={cn(
            'group/span absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded-lg border transition-colors select-none',
            canSlideSpan ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
            selected
              ? 'border-accent bg-accent-soft text-accent-text shadow-[inset_0_0_0_1px_var(--accent)]'
              : 'border-span-line bg-span-bg text-text hover:bg-span-bg-hover',
          )}
          style={{ left: spanLeft, width: spanWidth }}
        >
          {videoFill && <VideoFilmstripOverlay editor={editor} assetId={videoFill.paint.assetId} />}
          {!readOnly && (
            <div
              role="slider"
              tabIndex={0}
              aria-label={a.timeline.trimStart}
              aria-valuemin={0}
              aria-valuemax={roundTime(trimEnd - MIN_SPAN)}
              aria-valuenow={roundTime(trimStart)}
              onPointerDown={startSpanDrag('start')}
              onKeyDown={stepTrimKey('start')}
              className="group/handle relative z-10 flex h-full w-3.5 shrink-0 cursor-ew-resize items-center justify-center rounded-s-lg transition-colors outline-none hover:bg-accent/20 focus-visible:bg-accent/25"
            >
              <span
                className={cn(
                  'h-4 w-[4px] rounded-full transition-[opacity,background-color]',
                  selected
                    ? 'bg-accent opacity-85 group-hover/handle:opacity-100 group-focus-visible/handle:opacity-100'
                    : 'bg-span-handle opacity-75 group-hover/handle:bg-accent group-hover/span:opacity-100 group-focus-visible/handle:bg-accent group-focus-visible/handle:opacity-100',
                )}
              />
            </div>
          )}
          <div className="flex min-w-0 flex-1 items-center justify-center px-1">
            {!videoFill && spanWidth >= 56 && (
              <span
                dir="ltr"
                className={cn(
                  'truncate text-center font-mono text-micro font-medium tabular-nums',
                  selected ? 'text-accent-text' : 'text-text/75',
                )}
              >
                {formatShortSeconds(trimEnd - trimStart)}
              </span>
            )}
          </div>
          {!readOnly && (
            <div
              role="slider"
              tabIndex={0}
              aria-label={a.timeline.trimEnd}
              aria-valuemin={roundTime(trimStart + MIN_SPAN)}
              aria-valuemax={MAX_TIMELINE_DURATION}
              aria-valuenow={roundTime(trimEnd)}
              onPointerDown={startSpanDrag('end')}
              onKeyDown={stepTrimKey('end')}
              className="group/handle relative z-10 flex h-full w-3.5 shrink-0 cursor-ew-resize items-center justify-center rounded-e-lg transition-colors outline-none hover:bg-accent/20 focus-visible:bg-accent/25"
            >
              <span
                className={cn(
                  'h-4 w-[4px] rounded-full transition-[opacity,background-color]',
                  selected
                    ? 'bg-accent opacity-85 group-hover/handle:opacity-100 group-focus-visible/handle:opacity-100'
                    : 'bg-span-handle opacity-75 group-hover/handle:bg-accent group-hover/span:opacity-100 group-focus-visible/handle:bg-accent group-focus-visible/handle:opacity-100',
                )}
              />
            </div>
          )}
        </div>
      </div>

      {expanded && hasSubLanes && (
        <TrackSubLaneBars
          layerId={id}
          clips={shownClips}
          path={shownPath}
          clipDraft={clipDraft}
          pxPerSec={pxPerSec}
          selected={selected}
          selectedClipId={selectedClipId}
          viewOnly={readOnly}
          editor={editor}
          onStartClipDrag={startClipDrag}
          onCommitPath={(s, d) => {
            const cur = node.props.motion ?? { clips: [] }
            if (!cur.path) return
            editor.session.run('node.setMotion', {
              ids: [id],
              motion: { ...cur, path: { ...cur.path, start: s, duration: d } },
            })
          }}
        />
      )}
    </div>
  )
}, sameLaneProps)
