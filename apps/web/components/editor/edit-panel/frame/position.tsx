'use client'

// The picked frame's Position & Size section: compact Frame preset selector, 2-col W & H with
// inline Lock ratio button, and 2-col X & Y. Every value is whole pixels; resizing uses
// `editor.resizeFrame` (one undo step).
import { useState } from 'react'

import { SIZE_PRESETS } from '@dazbee/schema'

import { PanelTitle } from '@/components/editor/edit-panel/fields.tsx'
import { NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { INSPECTOR_SECTION, KNOBS, SELECT } from '@/components/editor/styles.ts'
import { LinkIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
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

  const sides = [
    { key: 'width', label: p.width, name: p.widthName },
    { key: 'height', label: p.height, name: p.heightName },
  ] as const
  const spots = [
    { key: 'x', label: p.x, name: p.xName },
    { key: 'y', label: p.y, name: p.yName },
  ] as const

  const matchedPreset = SIZE_PRESETS.find((preset) => preset.width === frame.width && preset.height === frame.height)
  const presetOptions = SIZE_PRESETS.map((preset) => ({
    value: preset.id,
    label: `${t.editor.sizes.preset[preset.id]} · ${preset.width} × ${preset.height}`,
  }))

  return (
    <section aria-labelledby="frame-size-title" className={INSPECTOR_SECTION} data-testid="frame-position-card">
      <PanelTitle id="frame-size-title">{b.frameSize}</PanelTitle>
      <div className="flex flex-col gap-1.5">
        <Select
          name="frame-preset"
          label={b.frameSize}
          testId="frame-preset"
          value={matchedPreset?.id ?? ''}
          placeholder={t.editor.addFrame.ownSize}
          options={presetOptions}
          onChange={(id) => {
            const picked = SIZE_PRESETS.find((preset) => preset.id === id)
            if (picked) editor.resizeFrame(frameId, { width: picked.width, height: picked.height })
          }}
          className={SELECT}
        />
        <div className="flex items-center gap-1.5">
          <div className={cn(KNOBS, 'min-w-0 flex-1')}>
            {sides.map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                name={f.name}
                value={frame[f.key]}
                line={false}
                showFill={false}
                editor={editor}
                testId={`frame-${f.key}`}
                onSet={(v) => resize(f.key, () => v)}
                onEach={(change) => resize(f.key, change)}
              />
            ))}
          </div>
          <Tooltip label={b.placing.lockRatio}>
            <button
              type="button"
              aria-label={b.placing.lockRatio}
              aria-pressed={ratio !== null}
              data-testid="frame-lock-ratio"
              onClick={() => setRatio((now) => (now ? null : { width: frame.width, height: frame.height }))}
              className={cn(
                'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md border border-transparent bg-field text-muted transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:text-text active:scale-[0.97] aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:text-accent-text',
                FOCUS_RING,
              )}
            >
              <LinkIcon size={14} aria-hidden />
            </button>
          </Tooltip>
        </div>
        <div className={KNOBS}>
          {spots.map((f) => (
            <NumberField
              key={f.key}
              label={f.label}
              name={f.name}
              value={frame[f.key]}
              line={false}
              showFill={false}
              editor={editor}
              testId={`frame-${f.key}`}
              onSet={(v) => move(f.key, () => v)}
              onEach={(change) => move(f.key, change)}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
