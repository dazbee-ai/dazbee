'use client'

// The picked frame's Arrange section: W and H (with preset size picker), X and Y, and Lock ratio.
// Every value is whole pixels; resizing uses `editor.resizeFrame` (one undo step).
import { useState } from 'react'

import { SIZE_PRESETS } from '@dazbee/schema'

import { PanelTitle, Switch } from '@/components/editor/edit-panel/fields.tsx'
import { NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { KNOB_SWITCH, KNOBS, PANEL_PART } from '@/components/editor/styles.ts'
import { Select } from '@/components/ui/select.tsx'
import { sizeTo } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import type { FrameSectionProps } from './types.ts'

type Side = 'width' | 'height'
type Spot = 'x' | 'y'
type Box = Record<Side, number>

export function FramePositionSection({ editor, design, frameId }: FrameSectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const b = t.editor.bar
  const [ratio, setRatio] = useState<Box | null>(null)
  const frame = design.frames[frameId]
  if (!frame) return null

  const resize = (side: Side, to: (now: number) => number) => {
    const now = editor.design().frames[frameId]
    if (!now) return
    const size = { width: now.width, height: now.height }
    const asked = to(now[side])
    const sized = sizeTo(ratio ?? size, side, asked, ratio !== null, { whole: true })
    editor.resizeFrame(frameId, { ...size, ...sized })
  }
  const move = (spot: Spot, to: (now: number) => number) => {
    const now = editor.design().frames[frameId]
    if (now) editor.session.run('frame.update', { frameId, [spot]: Math.round(to(now[spot])) })
  }

  const matchedPreset = SIZE_PRESETS.find((pr) => pr.width === frame.width && pr.height === frame.height)
  const presetOptions = SIZE_PRESETS.map((pr) => ({
    value: pr.id,
    label: t.editor.sizes.preset[pr.id],
  }))

  const sides = [
    { key: 'width', label: p.width, name: p.widthName },
    { key: 'height', label: p.height, name: p.heightName },
  ] as const
  const spots = [
    { key: 'x', label: p.x, name: p.xName },
    { key: 'y', label: p.y, name: p.yName },
  ] as const

  return (
    <section aria-labelledby="frame-size-title" className={PANEL_PART} data-testid="frame-position-card">
      <PanelTitle id="frame-size-title">{b.frameSize}</PanelTitle>
      <div className="flex flex-col gap-2">
        <div className={KNOBS}>
          {sides.map((f) => (
            <NumberField
              key={f.key}
              label={f.label}
              name={f.name}
              value={frame[f.key]}
              line={false}
              showFill={false}
              className="h-9 bg-bg"
              editor={editor}
              testId={`frame-${f.key}`}
              onSet={(v) => resize(f.key, () => v)}
              onEach={(change) => resize(f.key, change)}
            />
          ))}
        </div>
        <Select
          name="frame-preset"
          label={b.framePreset}
          value={matchedPreset?.id ?? ''}
          placeholder={b.customSize}
          options={presetOptions}
          onChange={(id) => {
            const preset = SIZE_PRESETS.find((pr) => pr.id === id)
            if (preset) editor.resizeFrame(frameId, { width: preset.width, height: preset.height })
          }}
          className="h-9 w-full rounded-[0.625rem] border border-line bg-bg px-3 text-small text-text"
        />
        <div className={KNOBS}>
          {spots.map((f) => (
            <NumberField
              key={f.key}
              label={f.label}
              name={f.name}
              value={frame[f.key]}
              line={false}
              showFill={false}
              className="h-9 bg-bg"
              editor={editor}
              testId={`frame-${f.key}`}
              onSet={(v) => move(f.key, () => v)}
              onEach={(change) => move(f.key, change)}
            />
          ))}
        </div>
        <Switch
          on={ratio !== null}
          onSet={(on) => setRatio(on ? { width: frame.width, height: frame.height } : null)}
          testId="frame-lock-ratio"
          className={KNOB_SWITCH}
        >
          {b.placing.lockRatio}
        </Switch>
      </div>
    </section>
  )
}
