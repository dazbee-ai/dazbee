'use client'

// Compact molded top-right controls tab fused onto the expanded TimelineDrawer's top border:
// Frame/All scope (multi-frame), Loop, Speed, and Zoom/Fit, plus an optional Return-to-edit chip.
import type { Editor, PlaybackSpeed, PlayScope } from '@dazbee/editor'
import { resolveFrameTimeline } from '@dazbee/schema'

import { useShownFrames } from '@/components/editor/editor-hooks.ts'
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { ArrowArcLeftIcon, RepeatIcon, ZoomInIcon, ZoomOutIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, SEGMENT, SEGMENTS } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { MAX_PX_PER_SEC, MIN_PX_PER_SEC } from './timeline-snap.ts'
import { usePlayback } from './use-playback.ts'

const SPEEDS: readonly PlaybackSpeed[] = [0.25, 0.5, 1, 2]
const SPEED_LABELS: Record<PlaybackSpeed, string> = { 0.25: '0.25×', 0.5: '0.5×', 1: '1×', 2: '2×' }
const SCOPES: readonly PlayScope[] = ['frame', 'all']

export function ReturnToEditChip({ editor, expanded }: { editor: Editor; expanded: boolean }) {
  const t = useMessages().editor.animate.timeline
  const pausedLive = usePlayback(editor, (p) => p.mode === 'pausedLive')
  if (!pausedLive) return null
  return (
    <div className={cn('ms-3 mb-2 shrink-0', expanded ? 'pointer-events-auto' : 'pointer-events-none')}>
      <Tooltip label={t.pausedPreview}>
        <button
          type="button"
          data-testid="timeline-return-edit"
          onClick={() => editor.playback.returnToEdit()}
          className={cn(
            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-accent/35 bg-side px-2.5 text-micro font-semibold text-accent-text shadow-panel transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-hover active:scale-95',
            FOCUS_RING,
          )}
        >
          <ArrowArcLeftIcon size={11} aria-hidden />
          <span>{t.returnToEdit}</span>
        </button>
      </Tooltip>
    </div>
  )
}

export function TimelineControlsTab({
  editor,
  pxPerSec,
  expanded,
  onZoom,
  onFit,
}: {
  editor: Editor
  pxPerSec: number
  expanded: boolean
  onZoom: (nextPxPerSec: number) => void
  onFit: () => void
}) {
  const t = useMessages().editor.animate.timeline
  const viewOnly = useViewOnly()
  const { design } = useLiveDesign(editor, 'held places')
  const frames = useShownFrames(editor)
  const playback = usePlayback(editor)

  const frameId = playback.activeFrameId ?? frames[0]?.id ?? null
  const activeFrame = frameId ? design.frames[frameId] : undefined
  const { loop } = resolveFrameTimeline(activeFrame?.timeline)

  const toggleLoop = () => {
    if (!frameId) return
    const frame = design.frames[frameId]
    const resolved = resolveFrameTimeline(frame?.timeline)
    editor.session.run('frame.setTimeline', {
      frameId,
      duration: resolved.duration,
      fps: resolved.fps,
      loop: !resolved.loop,
    })
  }

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(playback.speed)
    const next = SPEEDS[(idx + 1) % SPEEDS.length] ?? 1
    editor.playback.setSpeed(next)
  }

  return (
    <div
      data-timeline-chrome={expanded ? '' : undefined}
      data-testid="timeline-controls-tab"
      className={cn(
        'relative flex h-9 shrink-0 items-center gap-0.5 rounded-ss-[18px] @max-[49rem]/timeline:rounded-card @max-[49rem]/timeline:border border-t border-s border-side-edge bg-side px-2',
        expanded ? 'pointer-events-auto' : 'pointer-events-none',
      )}
    >
      {/* Bottom seam cover: erases the drawer's 1px top border directly underneath this molded tab */}
      <span
        aria-hidden
        style={{ bottom: -1, height: 2 }}
        className="pointer-events-none absolute inset-x-0 z-10 bg-side @max-[49rem]/timeline:hidden"
      />

      {/* Start-side concave quarter-circle shoulder fillet matching ToolDock */}
      <div
        aria-hidden
        style={{ width: 20, height: 19, bottom: -1, insetInlineStart: -19 }}
        className="pointer-events-none absolute z-10 @max-[49rem]/timeline:hidden"
      >
        <svg width="20" height="19" viewBox="0 0 20 19" fill="none" className="block rtl:-scale-x-100">
          <path d="M 20,0 L 20,19 L 0,19 C 10.5,19 18.5,10.5 18.5,0 Z" fill="var(--side)" />
          <path d="M 0,18.5 C 10.5,18.5 18.5,10.5 18.5,0" stroke="var(--side-edge)" strokeWidth={1} />
        </svg>
      </div>

      {frames.length > 1 && (
        <RadioGroup
          label={`${t.scopeFrame} / ${t.scopeAll}`}
          options={SCOPES}
          value={playback.playScope}
          onPick={(scope) => editor.playback.setPlayScope(scope)}
          className={cn(SEGMENTS, 'me-0.5 hidden rounded-lg p-[2px] xl:grid')}
        >
          <Radio value="frame" className={cn(SEGMENT, 'h-6 rounded-md px-2 text-micro')}>
            {t.scopeFrame}
          </Radio>
          <Radio value="all" className={cn(SEGMENT, 'h-6 rounded-md px-2 text-micro')}>
            {t.scopeAll}
          </Radio>
        </RadioGroup>
      )}

      <Tooltip label={loop ? t.loopOn : t.loopOff}>
        <button
          type="button"
          disabled={viewOnly || !frameId}
          aria-label={loop ? t.loopOn : t.loopOff}
          aria-pressed={loop}
          onClick={toggleLoop}
          className={cn(ICON_BUTTON, 'active:scale-95', loop && 'bg-accent-soft text-accent-text')}
        >
          <RepeatIcon size={14} aria-hidden />
        </button>
      </Tooltip>

      <Tooltip label={t.speed}>
        <button
          type="button"
          dir="ltr"
          data-testid="timeline-speed"
          aria-label={t.speed}
          onClick={cycleSpeed}
          className={cn(
            'h-6.5 min-w-[2.25rem] shrink-0 cursor-pointer rounded-row border border-line bg-bg px-1.5 font-mono text-micro font-medium text-text tabular-nums transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-line-strong hover:bg-hover active:scale-95',
            playback.speed !== 1 && 'border-accent/50 bg-accent-soft text-accent-text',
            FOCUS_RING,
          )}
        >
          {SPEED_LABELS[playback.speed]}
        </button>
      </Tooltip>

      <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />

      <Tooltip label={t.zoomOut}>
        <button
          type="button"
          aria-label={t.zoomOut}
          disabled={pxPerSec <= MIN_PX_PER_SEC}
          onClick={() => onZoom(Math.max(MIN_PX_PER_SEC, Math.round(pxPerSec / 1.35)))}
          className={cn(ICON_BUTTON, 'active:scale-95')}
        >
          <ZoomOutIcon size={14} aria-hidden />
        </button>
      </Tooltip>

      <Tooltip label={t.fit}>
        <button
          type="button"
          aria-label={t.fit}
          onClick={onFit}
          className={cn(
            'h-7 shrink-0 cursor-pointer rounded-row px-1.5 text-micro font-medium text-muted transition-[color,background-color,transform] duration-150 hover:bg-hover hover:text-text active:scale-95',
            FOCUS_RING,
          )}
        >
          {t.fitShort}
        </button>
      </Tooltip>

      <Tooltip label={t.zoomIn}>
        <button
          type="button"
          aria-label={t.zoomIn}
          disabled={pxPerSec >= MAX_PX_PER_SEC}
          onClick={() => onZoom(Math.min(MAX_PX_PER_SEC, Math.round(pxPerSec * 1.35)))}
          className={cn(ICON_BUTTON, 'active:scale-95')}
        >
          <ZoomInIcon size={14} aria-hidden />
        </button>
      </Tooltip>
    </div>
  )
}
