'use client'

// Curated ease & spring selector with truthful SVG curve preview (`sampleEaseCurve`),
// Apple-style Spring bounce controls, and interactive 2-handle cubic-bezier editor.
import * as Popover from '@radix-ui/react-popover'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type { Editor } from '@dazbee/editor'
import { sampleEaseCurve, springFromBounce } from '@dazbee/renderer'
import type { EaseSpec } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { CollapsibleGroup } from '@/components/editor/edit-panel/fields.tsx'
import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { FIELD_LABEL } from '@/components/editor/styles.ts'
import { useViewOnly, ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretDownIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

type EasePresetKey =
  'smoothOut' | 'snappy' | 'smooth' | 'linear' | 'easeIn' | 'backOut' | 'elasticOut' | 'bounceOut' | 'spring' | 'custom'

const EASE_PRESETS: { key: EasePresetKey; spec: EaseSpec }[] = [
  { key: 'smoothOut', spec: 'power3.out' },
  { key: 'snappy', spec: 'expo.out' },
  { key: 'smooth', spec: 'power2.inOut' },
  { key: 'linear', spec: 'none' },
  { key: 'easeIn', spec: 'power3.in' },
  { key: 'backOut', spec: 'back.out' },
  { key: 'elasticOut', spec: 'elastic.out' },
  { key: 'bounceOut', spec: 'bounce.out' },
  { key: 'spring', spec: { type: 'spring', mass: 1, stiffness: 280, damping: 18 } },
  { key: 'custom', spec: { type: 'cubic', p: [0.22, 1, 0.36, 1] } },
]

function presetKeyOf(ease: EaseSpec): EasePresetKey {
  if (typeof ease === 'string') {
    if (ease === 'power3.out' || ease === 'power2.out' || ease === 'power1.out' || ease === 'sine.out')
      return 'smoothOut'
    if (ease === 'expo.out' || ease === 'power4.out' || ease === 'circ.out') return 'snappy'
    if (ease.endsWith('.inOut') || ease === 'slow') return 'smooth'
    if (ease === 'none') return 'linear'
    if (ease.endsWith('.in')) return 'easeIn'
    if (ease.startsWith('back')) return 'backOut'
    if (ease.startsWith('elastic')) return 'elasticOut'
    if (ease.startsWith('bounce')) return 'bounceOut'
    return 'smoothOut'
  }
  return ease.type === 'spring' ? 'spring' : 'custom'
}

function curvePath(ease: EaseSpec, w: number, h: number, pad: number): string {
  const pts = sampleEaseCurve(ease, 40)
  const innerW = w - pad * 2
  const innerH = h - pad * 2
  return pts
    .map((p, i) => {
      const x = pad + p.x * innerW
      const y = pad + (1 - clamp(p.y, -0.35, 1.35)) * innerH
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
}

export function EasePicker({
  value,
  duration = 0.6,
  editor,
  onChange,
}: {
  value: EaseSpec
  duration?: number
  editor: Editor
  onChange: (next: EaseSpec) => void
}) {
  const t = useMessages().editor.animate
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  const activeKey = presetKeyOf(value)
  const previewD = useMemo(() => curvePath(value, 34, 20, 3), [value])

  return (
    <div className="flex flex-col gap-1.5">
      <span className={FIELD_LABEL}>{t.ease}</span>
      <Popover.Root onOpenChange={(open) => open && beside.measure(focus.button.current)}>
        <Popover.Trigger asChild>
          <button
            ref={focus.button}
            type="button"
            data-testid="animate-ease-trigger"
            className={cn(
              'flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-field px-2 text-caption font-medium text-text transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-line-strong hover:bg-hover active:scale-[0.98]',
              FOCUS_RING,
            )}
          >
            <svg width={34} height={20} viewBox="0 0 34 20" fill="none" aria-hidden className="shrink-0 text-accent">
              <path d="M3 17H31" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
              <path d={previewD} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="min-w-0 flex-1 truncate text-start">{t.eases[activeKey]}</span>
            <CaretDownIcon size={12} aria-hidden className="shrink-0 text-muted" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side={beside.side}
            align="start"
            sideOffset={beside.sideOffset}
            collisionPadding={12}
            aria-label={t.ease}
            {...focus.content}
            className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-card p-2.5 shadow-panel')}
          >
            {focus.back}
            <ViewOnlyFieldset>
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t.ease}>
                  {EASE_PRESETS.map((preset) => {
                    const selected = activeKey === preset.key
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-ease={preset.key}
                        onClick={() => onChange(preset.spec)}
                        className={cn(
                          'flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-tiny font-medium transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97]',
                          selected
                            ? 'border-accent bg-accent-soft text-accent-text'
                            : 'border-transparent bg-field text-muted hover:border-line-strong hover:bg-hover hover:text-text',
                          FOCUS_RING,
                        )}
                      >
                        <svg width={22} height={16} viewBox="0 0 24 16" fill="none" aria-hidden className="shrink-0">
                          <path
                            d={curvePath(preset.spec, 24, 16, 2)}
                            stroke="currentColor"
                            strokeWidth="1.45"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span className="truncate">{t.eases[preset.key]}</span>
                      </button>
                    )
                  })}
                </div>

                {typeof value === 'object' && value.type === 'spring' && (
                  <SpringControls spec={value} duration={duration} editor={editor} onChange={onChange} />
                )}

                {typeof value === 'object' && value.type === 'cubic' && (
                  <BezierCurveEditor
                    points={value.p}
                    editor={editor}
                    onChange={(p) => onChange({ type: 'cubic', p })}
                  />
                )}
              </div>
            </ViewOnlyFieldset>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}

function SpringControls({
  spec,
  duration,
  editor,
  onChange,
}: {
  spec: Extract<EaseSpec, { type: 'spring' }>
  duration: number
  editor: Editor
  onChange: (next: EaseSpec) => void
}) {
  const t = useMessages().editor.animate
  const stiffness = spec.stiffness ?? 280
  const damping = spec.damping ?? 18
  const mass = spec.mass ?? 1
  const zeta = damping / (2 * Math.sqrt(Math.max(1, stiffness * mass)))
  const bounce = tidy(clamp(1 - zeta, 0, 0.8))
  const setBounce = (nextBounce: number) => {
    const derived = springFromBounce(Math.max(0.05, duration), nextBounce)
    onChange({ type: 'spring', mass: derived.mass, stiffness: derived.stiffness, damping: derived.damping })
  }
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-2.5">
      <SliderField
        label={t.eases.bounce}
        name="spring-bounce"
        value={bounce}
        min={0}
        max={0.8}
        step={5}
        scale={100}
        unit="%"
        plainValue
        editor={editor}
        onSet={setBounce}
        onEach={(fn) => setBounce(clamp(fn(bounce), 0, 0.8))}
      />
      <CollapsibleGroup label={t.eases.advancedPhysics}>
        <div className="flex flex-col gap-2.5">
          <SliderField
            label={t.eases.stiffness}
            name="spring-stiffness"
            value={stiffness}
            min={50}
            max={900}
            step={10}
            plainValue
            editor={editor}
            onSet={(v) => onChange({ type: 'spring', mass, stiffness: Math.round(v), damping })}
            onEach={(fn) =>
              onChange({ type: 'spring', mass, stiffness: Math.round(clamp(fn(stiffness), 50, 900)), damping })
            }
          />
          <SliderField
            label={t.eases.damping}
            name="spring-damping"
            value={damping}
            min={4}
            max={80}
            step={1}
            plainValue
            editor={editor}
            onSet={(v) => onChange({ type: 'spring', mass, stiffness, damping: Math.round(v) })}
            onEach={(fn) =>
              onChange({ type: 'spring', mass, stiffness, damping: Math.round(clamp(fn(damping), 4, 80)) })
            }
          />
        </div>
      </CollapsibleGroup>
    </div>
  )
}

function BezierCurveEditor({
  points,
  editor,
  onChange,
}: {
  points: [number, number, number, number]
  editor: Editor
  onChange: (next: [number, number, number, number]) => void
}) {
  const t = useMessages().editor.animate
  const viewOnly = useViewOnly()
  const [x1, y1, x2, y2] = points
  const svgRef = useRef<SVGSVGElement>(null)
  const gesture = useRef<(() => void) | null>(null)
  const dragRect = useRef<DOMRect | null>(null)
  const pendingMove = useRef<{ raf: number; handle: 1 | 2; clientX: number; clientY: number } | null>(null)
  const [dragging, setDragging] = useState<1 | 2 | null>(null)
  const size = 188
  const pad = 26
  const inner = size - pad * 2
  const toSvg = (x: number, y: number) => ({ x: pad + x * inner, y: pad + (1 - y) * inner })
  const p0 = toSvg(0, 0)
  const p1 = toSvg(x1, y1)
  const p2 = toSvg(x2, y2)
  const p3 = toSvg(1, 1)

  const commitPoint = (handle: 1 | 2, clientX: number, clientY: number, rect = dragRect.current) => {
    if (!rect || rect.width <= 0) return
    const nx = tidy(clamp((((clientX - rect.left) / rect.width) * size - pad) / inner, 0, 1))
    const ny = tidy(clamp(1 - (((clientY - rect.top) / rect.height) * size - pad) / inner, -0.5, 1.5))
    onChange(handle === 1 ? [nx, ny, x2, y2] : [x1, y1, nx, ny])
  }
  const commitPointRef = useRef(commitPoint)
  commitPointRef.current = commitPoint

  const flushMove = () => {
    const pending = pendingMove.current
    if (!pending) return
    if (pending.raf) cancelAnimationFrame(pending.raf)
    pendingMove.current = null
    commitPointRef.current(pending.handle, pending.clientX, pending.clientY)
  }

  useEffect(
    () => () => {
      if (pendingMove.current?.raf) cancelAnimationFrame(pendingMove.current.raf)
      pendingMove.current = null
      gesture.current?.()
    },
    [],
  )

  const endDrag = () => {
    flushMove()
    dragRect.current = null
    setDragging(null)
    gesture.current?.()
    gesture.current = null
  }

  const startDrag = (handle: 1 | 2) => (event: ReactPointerEvent<SVGCircleElement>) => {
    if (viewOnly || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRect.current = svgRef.current?.getBoundingClientRect() ?? null
    gesture.current = editor.beginGesture()
    setDragging(handle)
    commitPoint(handle, event.clientX, event.clientY)
  }

  const onMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (viewOnly || !dragging) return
    const { clientX, clientY } = event
    const existing = pendingMove.current
    if (existing) {
      existing.handle = dragging
      existing.clientX = clientX
      existing.clientY = clientY
    } else {
      pendingMove.current = { raf: requestAnimationFrame(flushMove), handle: dragging, clientX, clientY }
    }
  }

  const stepHandle = (handle: 1 | 2) => (event: ReactKeyboardEvent<SVGCircleElement>) => {
    if (viewOnly) return
    const step = event.shiftKey ? 0.1 : 0.02
    let dx = 0
    let dy = 0
    if (event.key === 'ArrowRight') dx = step
    else if (event.key === 'ArrowLeft') dx = -step
    else if (event.key === 'ArrowUp') dy = step
    else if (event.key === 'ArrowDown') dy = -step
    else return
    event.preventDefault()
    event.stopPropagation()
    if (handle === 1) {
      onChange([tidy(clamp(x1 + dx, 0, 1)), tidy(clamp(y1 + dy, -0.5, 1.5)), x2, y2])
    } else {
      onChange([x1, y1, tidy(clamp(x2 + dx, 0, 1)), tidy(clamp(y2 + dy, -0.5, 1.5))])
    }
  }

  const coords = `cubic-bezier(${x1.toFixed(2)}, ${y1.toFixed(2)}, ${x2.toFixed(2)}, ${y2.toFixed(2)})`

  return (
    <div className="flex flex-col items-center gap-2 border-t border-line pt-2.5">
      <svg
        ref={svgRef}
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[196px] touch-none rounded-lg border border-transparent bg-field transition-colors hover:border-line-strong"
        onPointerMove={onMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <rect
          x={pad}
          y={pad}
          width={inner}
          height={inner}
          fill="none"
          stroke="var(--line-strong)"
          strokeDasharray="2 3"
        />
        <line x1={p0.x} y1={p0.y} x2={p3.x} y2={p3.y} stroke="var(--line)" strokeWidth="1" />
        <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="var(--accent)" strokeOpacity="0.65" strokeWidth="1.4" />
        <line x1={p3.x} y1={p3.y} x2={p2.x} y2={p2.y} stroke="var(--accent)" strokeOpacity="0.65" strokeWidth="1.4" />
        <path
          d={`M${p0.x} ${p0.y} C${p1.x} ${p1.y} ${p2.x} ${p2.y} ${p3.x} ${p3.y}`}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.25"
          strokeLinecap="round"
        />
        <circle cx={p0.x} cy={p0.y} r={3} fill="var(--line-strong)" />
        <circle cx={p3.x} cy={p3.y} r={3} fill="var(--line-strong)" />

        {/* Handle 1: visible dot + generous 14px transparent hit target */}
        <circle cx={p1.x} cy={p1.y} r={6.5} fill="var(--bg)" stroke="var(--accent)" strokeWidth="2.2" />
        <circle
          cx={p1.x}
          cy={p1.y}
          r={14}
          fill="transparent"
          role="slider"
          tabIndex={viewOnly ? -1 : 0}
          aria-label={`${t.eases.custom} 1`}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={x1}
          aria-valuetext={`${x1.toFixed(2)}, ${y1.toFixed(2)}`}
          className={cn(
            viewOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
            'focus-visible:outline-2 focus-visible:outline-ring',
          )}
          onPointerDown={startDrag(1)}
          onKeyDown={stepHandle(1)}
        />

        {/* Handle 2: visible dot + generous 14px transparent hit target */}
        <circle cx={p2.x} cy={p2.y} r={6.5} fill="var(--bg)" stroke="var(--accent)" strokeWidth="2.2" />
        <circle
          cx={p2.x}
          cy={p2.y}
          r={14}
          fill="transparent"
          role="slider"
          tabIndex={viewOnly ? -1 : 0}
          aria-label={`${t.eases.custom} 2`}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={x2}
          aria-valuetext={`${x2.toFixed(2)}, ${y2.toFixed(2)}`}
          className={cn(
            viewOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
            'focus-visible:outline-2 focus-visible:outline-ring',
          )}
          onPointerDown={startDrag(2)}
          onKeyDown={stepHandle(2)}
        />
      </svg>
      <span className="font-mono text-micro text-muted tabular-nums">{coords}</span>
    </div>
  )
}
