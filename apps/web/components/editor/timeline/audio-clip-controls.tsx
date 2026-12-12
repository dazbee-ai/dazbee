'use client'

// Audio clip waveform SVG renderer and compact Studio settings popover (Volume, Fades, Speed, Loop).
import * as Popover from '@radix-ui/react-popover'
import { memo, useEffect, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import type { AudioClip } from '@dazbee/schema'

import { Segments, SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { MusicNoteIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { roundTime } from './timeline-snap.ts'

const AUDIO_SPEEDS = ['0.5', '1', '1.5', '2'] as const
const AUDIO_SPEED_LABELS: Record<(typeof AUDIO_SPEEDS)[number], string> = {
  '0.5': '0.5×',
  '1': '1×',
  '1.5': '1.5×',
  '2': '2×',
}

/** SVG bar waveform renderer subscribed to the editor's decoded Web Audio peaks. */
export const AudioWaveformSvg = memo(function AudioWaveformSvg({
  editor,
  assetId,
  width,
}: {
  editor: Editor
  assetId: string
  width: number
}) {
  const [peaks, setPeaks] = useState(() => editor.media?.waveform(assetId) ?? null)

  useEffect(() => {
    setPeaks(editor.media?.waveform(assetId) ?? null)
    editor.media?.ensureWaveform(assetId)
    const off = editor.media?.onWaveform((id) => {
      if (id === assetId) setPeaks(editor.media?.waveform(assetId) ?? null)
    })
    return () => off?.()
  }, [editor, assetId])

  if (!peaks || peaks.length === 0) {
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-current opacity-25"
      />
    )
  }

  const barCount = Math.max(8, Math.min(120, Math.floor(width / 3)))
  const bars: number[] = []
  for (let i = 0; i < barCount; i += 1) {
    const idx = Math.min(peaks.length - 1, Math.floor((i / barCount) * peaks.length))
    bars.push(Math.max(0.08, peaks[idx] ?? 0.1))
  }

  return (
    <svg
      aria-hidden
      width="100%"
      height="100%"
      viewBox={`0 0 ${barCount * 3} 32`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 opacity-55"
    >
      {bars.map((amp, i) => {
        const h = Math.max(2, amp * 26)
        return <rect key={i} x={i * 3 + 0.5} y={(32 - h) / 2} width={1.75} height={h} rx={0.85} fill="currentColor" />
      })}
    </svg>
  )
})

/** Audio clip header button + compact Studio popover for Volume, Fades, Speed, and Loop. */
export function AudioClipPopover({
  editor,
  clip,
  viewOnly,
  onChange,
}: {
  editor: Editor
  clip: AudioClip
  viewOnly: boolean
  onChange: (next: AudioClip) => void
}) {
  const t = useMessages().editor.animate
  const tl = t.timeline
  const rateKey = String(clip.playbackRate ?? 1) as (typeof AUDIO_SPEEDS)[number]
  const activeSpeed = AUDIO_SPEEDS.includes(rateKey) ? rateKey : '1'
  const maxFade = Math.min(15, clip.duration / 2)

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={tl.audioSettings}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-start text-tiny font-medium text-muted transition-colors hover:bg-hover hover:text-text data-[state=open]:bg-hover data-[state=open]:text-text',
            FOCUS_RING,
          )}
        >
          <MusicNoteIcon size={13} aria-hidden className="shrink-0 text-clip-audio-fg" />
          <span className="truncate">{clip.name}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          className={cn(POPOVER, 'z-50 flex w-64 flex-col gap-3 p-3.5')}
        >
          <div className="flex items-center gap-1.5 border-b border-line pb-2 text-caption font-semibold text-text">
            <MusicNoteIcon size={13} aria-hidden className="text-clip-audio-fg" />
            <span className="truncate">{clip.name}</span>
          </div>

          <ViewOnlyFieldset off={viewOnly}>
            <div className="flex flex-col gap-3">
              <SliderField
                label={tl.audioVolume}
                name="audio-volume"
                editor={editor}
                value={Math.round(clip.volume * 100)}
                min={0}
                max={200}
                step={5}
                unit="%"
                onSet={(v) => onChange({ ...clip, volume: tidy(clamp(v / 100, 0, 2)) })}
                onEach={(fn) => onChange({ ...clip, volume: tidy(clamp(fn(clip.volume * 100) / 100, 0, 2)) })}
              />

              <div className="grid grid-cols-2 gap-2">
                <NumberField
                  label={tl.fadeIn}
                  name="audio-fade-in"
                  editor={editor}
                  value={tidy(clip.fadeIn)}
                  unit={t.seconds}
                  min={0}
                  max={maxFade}
                  step={0.1}
                  showFill={false}
                  onSet={(v) => onChange({ ...clip, fadeIn: roundTime(clamp(v, 0, maxFade)) })}
                  onEach={(fn) => onChange({ ...clip, fadeIn: roundTime(clamp(fn(clip.fadeIn), 0, maxFade)) })}
                />
                <NumberField
                  label={tl.fadeOut}
                  name="audio-fade-out"
                  editor={editor}
                  value={tidy(clip.fadeOut)}
                  unit={t.seconds}
                  min={0}
                  max={maxFade}
                  step={0.1}
                  showFill={false}
                  onSet={(v) => onChange({ ...clip, fadeOut: roundTime(clamp(v, 0, maxFade)) })}
                  onEach={(fn) => onChange({ ...clip, fadeOut: roundTime(clamp(fn(clip.fadeOut), 0, maxFade)) })}
                />
              </div>

              <Segments
                name={tl.speed}
                value={activeSpeed}
                options={AUDIO_SPEEDS}
                labels={AUDIO_SPEED_LABELS}
                onSet={(next) => onChange({ ...clip, playbackRate: Number(next) })}
              />

              <SwitchRow name={tl.loopAudio} on={clip.loop === true} onSet={(on) => onChange({ ...clip, loop: on })} />
            </div>
          </ViewOnlyFieldset>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
