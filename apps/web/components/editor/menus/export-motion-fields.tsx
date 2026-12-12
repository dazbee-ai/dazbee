'use client'

// Video & animated-snapshot option rows inside the Export popover (`export-menu.tsx`).
import type { SupportedVideoFormats } from '@dazbee/editor'
import { TIMELINE_FPS, type TimelineFps } from '@dazbee/schema'

import { NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export type ExportKind = 'still' | 'video'
export type StillExportType = 'png' | 'jpg' | 'webp' | 'pdf' | 'svg'
export type VideoExportType = 'mp4' | 'webm' | 'gif'

export const STILL_TYPES: readonly StillExportType[] = ['png', 'jpg', 'webp', 'pdf', 'svg']
export const VIDEO_TYPES: readonly VideoExportType[] = ['mp4', 'webm', 'gif']
const FPS_OPTIONS = TIMELINE_FPS.map(String) as readonly `${TimelineFps}`[]
const KINDS: readonly ExportKind[] = ['still', 'video']
const MOMENTS = ['edit', 'live'] as const
const LOOPS = ['forever', 'once'] as const

const VIDEO_LABELS: Record<VideoExportType, string> = { mp4: 'MP4', webm: 'WebM', gif: 'GIF' }

export function ExportKindRow({
  kind,
  onPick,
  rowLabel,
  groupClass,
  itemClass,
}: {
  kind: ExportKind
  onPick: (next: ExportKind) => void
  rowLabel: string
  groupClass: string
  itemClass: string
}) {
  const words = useMessages().editor.exports
  return (
    <div className="flex items-center gap-2">
      <span className={rowLabel}>{words.kind}</span>
      <RadioGroup label={words.kind} options={KINDS} value={kind} onPick={onPick} className={groupClass}>
        <Radio value="still" data-export-kind="still" className={itemClass}>
          {words.kindStill}
        </Radio>
        <Radio value="video" data-export-kind="video" className={itemClass}>
          {words.kindVideo}
        </Radio>
      </RadioGroup>
    </div>
  )
}

export function VideoTypeRow({
  type,
  formats,
  onPick,
  rowLabel,
  groupClass,
  itemClass,
}: {
  type: VideoExportType
  formats: SupportedVideoFormats | null
  onPick: (next: VideoExportType) => void
  rowLabel: string
  groupClass: string
  itemClass: string
}) {
  const words = useMessages().editor.exports
  const supported = (v: VideoExportType) =>
    v === 'gif' || formats === null || (v === 'mp4' ? formats.mp4 !== null : formats.webm !== null)

  return (
    <div className="flex items-center gap-2">
      <span className={rowLabel}>{words.type}</span>
      <RadioGroup
        label={words.type}
        options={VIDEO_TYPES}
        value={type}
        onPick={(next) => {
          if (supported(next)) onPick(next)
        }}
        className={groupClass}
      >
        {VIDEO_TYPES.map((value) => {
          const ok = supported(value)
          const radio = (
            <Radio
              key={value}
              value={value}
              data-type={value}
              disabled={!ok}
              className={cn(itemClass, !ok && 'cursor-not-allowed opacity-40')}
            >
              {VIDEO_LABELS[value]}
            </Radio>
          )
          return ok ? (
            radio
          ) : (
            <Tooltip key={value} label={format(words.codecUnsupported, { type: VIDEO_LABELS[value] })}>
              <span className="grid min-w-0">{radio}</span>
            </Tooltip>
          )
        })}
      </RadioGroup>
    </div>
  )
}

export function VideoSettingsRows({
  type,
  fps,
  loop,
  onFps,
  onLoop,
  rowLabel,
  groupClass,
  itemClass,
}: {
  type: VideoExportType
  fps: TimelineFps
  loop: boolean
  onFps: (fps: TimelineFps) => void
  onLoop: (loop: boolean) => void
  rowLabel: string
  groupClass: string
  itemClass: string
}) {
  const words = useMessages().editor.exports
  return (
    <>
      <div className="flex items-center gap-2">
        <span className={rowLabel}>{words.fps}</span>
        <RadioGroup
          label={words.fps}
          options={FPS_OPTIONS}
          value={`${fps}`}
          onPick={(v) => onFps(Number(v) as TimelineFps)}
          className={groupClass}
        >
          {FPS_OPTIONS.map((value) => (
            <Radio key={value} value={value} data-fps={value} className={itemClass}>
              {value}
            </Radio>
          ))}
        </RadioGroup>
      </div>
      {type === 'gif' && (
        <div className="flex items-center gap-2">
          <span className={rowLabel}>{words.loop}</span>
          <RadioGroup
            label={words.loop}
            options={LOOPS}
            value={loop ? 'forever' : 'once'}
            onPick={(v) => onLoop(v === 'forever')}
            className={groupClass}
          >
            <Radio value="forever" className={itemClass}>
              {words.loopForever}
            </Radio>
            <Radio value="once" className={itemClass}>
              {words.loopOnce}
            </Radio>
          </RadioGroup>
        </div>
      )}
    </>
  )
}

export function StillMomentRow({
  mode,
  at,
  maxDuration,
  onMode,
  onAt,
  rowLabel,
  groupClass,
  itemClass,
}: {
  mode: 'edit' | 'live'
  at: number
  maxDuration: number
  onMode: (mode: 'edit' | 'live') => void
  onAt: (at: number) => void
  rowLabel: string
  groupClass: string
  itemClass: string
}) {
  const t = useMessages().editor
  const words = t.exports
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className={rowLabel}>{words.moment}</span>
        <RadioGroup label={words.moment} options={MOMENTS} value={mode} onPick={onMode} className={groupClass}>
          <Radio value="edit" data-moment="edit" className={itemClass}>
            {words.momentFinal}
          </Radio>
          <Radio value="live" data-moment="live" className={itemClass}>
            {format(words.momentAt, { time: `${at.toFixed(1)}s` })}
          </Radio>
        </RadioGroup>
      </div>
      {mode === 'live' && (
        <div className="flex items-center gap-2">
          <span className={rowLabel}>{words.momentTimeLabel}</span>
          <div className="min-w-0 flex-1">
            <NumberField
              label=""
              name={words.momentTime}
              value={at}
              min={0}
              max={maxDuration}
              step={0.1}
              unit={t.animate.seconds}
              showFill={false}
              testId="export-moment-time"
              onSet={(v) => onAt(Number(Math.max(0, Math.min(maxDuration, v)).toFixed(2)))}
              onEach={(fn) => onAt(Number(Math.max(0, Math.min(maxDuration, fn(at))).toFixed(2)))}
            />
          </div>
        </div>
      )}
    </div>
  )
}
