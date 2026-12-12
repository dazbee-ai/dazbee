'use client'

// Categorized preset grid (equal 4-column In | Loop | Out | Move) with curated top-6 Enter
// presets + "More styles" progressive disclosure, intentional 80ms hover-to-preview, and clean cleanup.
import { useEffect, useRef, useState } from 'react'

import { ENTER_STYLES, EXIT_STYLES, LOOP_STYLES } from '@dazbee/renderer'
import type { EnterStyleId, ExitStyleId, LayerMotion, LoopStyleId, MotionClip, MotionPath } from '@dazbee/schema'

import { CaretDownIcon, CheckIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, SEGMENT, SEGMENTS } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { PresetGlyph } from './motion-glyphs.tsx'

export type PickerCategory = 'enter' | 'loop' | 'out' | 'move'
export type PathPresetId = 'arc' | 'scurve' | 'loop' | 'line'

const CATEGORIES: readonly PickerCategory[] = ['enter', 'loop', 'out', 'move']
const PATH_PRESETS: readonly PathPresetId[] = ['arc', 'scurve', 'loop', 'line']
const HOVER_INTENT_MS = 80

const FEATURED_ENTER: readonly EnterStyleId[] = ['fadeIn', 'slideIn', 'popIn', 'zoomIn', 'blurIn', 'springPop']
const FEATURED_ENTER_TEXT: readonly EnterStyleId[] = ['fadeIn', 'slideIn', 'popIn', 'zoomIn', 'wordRise', 'typewriter']

const EXTRA_ENTER_GROUPS: readonly { key: 'dynamic' | 'reveal' | 'text'; ids: readonly EnterStyleId[] }[] = [
  {
    key: 'dynamic',
    ids: ['blurIn', 'springPop', 'elasticPop', 'bounceIn', 'dropIn', 'flipIn', 'swingIn', 'skewSlide'],
  },
  { key: 'reveal', ids: ['wipeReveal', 'irisReveal', 'blindsReveal', 'strokeDraw'] },
  { key: 'text', ids: ['letterDrop', 'waveIn', 'glitchIn'] },
]

export function defaultClipFor(
  kind: 'enter' | 'loop' | 'exit' | 'transform',
  style: string,
  frameDuration: number,
  clipId: string,
): MotionClip {
  if (kind === 'enter') {
    const meta = ENTER_STYLES.find((s) => s.id === style)
    return {
      id: clipId,
      kind: 'enter',
      style: style as EnterStyleId,
      start: 0,
      duration: Math.min(frameDuration, meta?.defaultDuration ?? 0.6),
      ease: meta?.defaultEase ?? 'power3.out',
      holdBefore: true,
      ...(meta?.defaultDirection ? { direction: meta.defaultDirection } : {}),
      ...(meta?.defaultDistancePct !== undefined ? { distancePct: meta.defaultDistancePct } : {}),
      ...(meta?.defaultSplit
        ? { split: meta.defaultSplit, stagger: { each: 0.04, from: 'start' as const, seed: 1 } }
        : {}),
    }
  }
  if (kind === 'loop') {
    const meta = LOOP_STYLES.find((s) => s.id === style)
    return {
      id: clipId,
      kind: 'loop',
      style: style as LoopStyleId,
      start: 0,
      duration: meta?.defaultDuration ?? 2,
      ease: meta?.defaultEase ?? 'sine.inOut',
      intensity: 1,
    }
  }
  if (kind === 'exit') {
    const meta = EXIT_STYLES.find((s) => s.id === style)
    const dur = Math.min(frameDuration, meta?.defaultDuration ?? 0.5)
    return {
      id: clipId,
      kind: 'exit',
      style: style as ExitStyleId,
      start: Math.max(0, Number((frameDuration - dur).toFixed(2))),
      duration: dur,
      ease: meta?.defaultEase ?? 'power2.in',
      holdAfter: true,
      ...(meta?.defaultDirection ? { direction: meta.defaultDirection } : {}),
      ...(meta?.defaultDistancePct !== undefined ? { distancePct: meta.defaultDistancePct } : {}),
    }
  }
  return {
    id: clipId,
    kind: 'transform',
    start: 0,
    duration: Math.min(frameDuration, 0.8),
    ease: 'power3.out',
    dx: 80,
    dy: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    skewX: 0,
    skewY: 0,
    opacity: 1,
    blur: 0,
    holdAfter: true,
  }
}

export function buildMotionPathPreset(preset: PathPresetId, span: number, frameDuration: number): MotionPath {
  const s = Math.max(80, Math.round(span))
  const half = Math.round(s / 2)
  const duration = Math.min(frameDuration, 2)
  if (preset === 'arc') {
    return {
      points: [
        { x: 0, y: 0, inX: 0, inY: 0, outX: Math.round(s * 0.25), outY: -Math.round(s * 0.45) },
        { x: s, y: 0, inX: -Math.round(s * 0.25), inY: -Math.round(s * 0.45), outX: 0, outY: 0 },
      ],
      start: 0,
      duration,
      ease: 'power2.inOut',
      autoRotate: false,
      rotateOffset: 0,
      closed: false,
    }
  }
  if (preset === 'scurve') {
    return {
      points: [
        { x: 0, y: 0, inX: 0, inY: 0, outX: Math.round(s * 0.35), outY: -Math.round(s * 0.35) },
        {
          x: half,
          y: 0,
          inX: -Math.round(s * 0.18),
          inY: Math.round(s * 0.25),
          outX: Math.round(s * 0.18),
          outY: -Math.round(s * 0.25),
        },
        { x: s, y: 0, inX: -Math.round(s * 0.35), inY: Math.round(s * 0.35), outX: 0, outY: 0 },
      ],
      start: 0,
      duration,
      ease: 'power2.inOut',
      autoRotate: false,
      rotateOffset: 0,
      closed: false,
    }
  }
  if (preset === 'loop') {
    const r = Math.round(s * 0.32)
    const k = Math.round(r * 0.55)
    return {
      points: [
        { x: 0, y: 0, inX: -k, inY: 0, outX: k, outY: 0 },
        { x: r, y: -r, inX: 0, inY: k, outX: 0, outY: -k },
        { x: 0, y: -r * 2, inX: k, inY: 0, outX: -k, outY: 0 },
        { x: -r, y: -r, inX: 0, inY: -k, outX: 0, outY: k },
      ],
      start: 0,
      duration,
      ease: 'none',
      autoRotate: true,
      rotateOffset: 0,
      closed: true,
    }
  }
  return {
    points: [
      { x: 0, y: 0, inX: 0, inY: 0, outX: Math.round(s * 0.3), outY: 0 },
      { x: s, y: 0, inX: -Math.round(s * 0.3), inY: 0, outX: 0, outY: 0 },
    ],
    start: 0,
    duration,
    ease: 'power3.out',
    autoRotate: false,
    rotateOffset: 0,
    closed: false,
  }
}

export function ClipPicker({
  category,
  onCategoryChange,
  isText,
  viewOnly,
  motion,
  frameDuration,
  onAddStyle,
  onAddTransform,
  onAddPath,
  onHoverPreview,
  onHoverEnd,
}: {
  category: PickerCategory
  onCategoryChange: (next: PickerCategory) => void
  isText: boolean
  viewOnly: boolean
  motion: LayerMotion | undefined
  frameDuration: number
  onAddStyle: (kind: 'enter' | 'loop' | 'exit', style: string) => void
  onAddTransform: () => void
  onAddPath: (preset: PathPresetId) => void
  onHoverPreview: (clip: MotionClip) => void
  onHoverEnd: () => void
}) {
  const t = useMessages().editor.animate
  const intentTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestEnd = useRef(onHoverEnd)
  latestEnd.current = onHoverEnd

  const clearPreview = () => {
    if (intentTimer.current !== null) {
      clearTimeout(intentTimer.current)
      intentTimer.current = null
    }
    latestEnd.current()
  }

  const schedulePreview = (clip: MotionClip) => {
    if (viewOnly) return
    if (intentTimer.current !== null) clearTimeout(intentTimer.current)
    intentTimer.current = setTimeout(() => {
      intentTimer.current = null
      onHoverPreview(clip)
    }, HOVER_INTENT_MS)
  }

  // Always cancel hover preview when switching categories or unmounting ClipPicker.
  useEffect(() => () => clearPreview(), [category])

  const appliedEnter = new Set((motion?.clips ?? []).filter((c) => c.kind === 'enter').map((c) => c.style))
  const appliedLoop = new Set((motion?.clips ?? []).filter((c) => c.kind === 'loop').map((c) => c.style))
  const appliedExit = new Set((motion?.clips ?? []).filter((c) => c.kind === 'exit').map((c) => c.style))
  const enterMetaById = new Map(ENTER_STYLES.map((s) => [s.id, s]))

  const featuredEnter = isText ? FEATURED_ENTER_TEXT : FEATURED_ENTER
  const featuredSet = new Set<EnterStyleId>(featuredEnter)
  const hasNonFeaturedEnter = [...appliedEnter].some((id) => !featuredSet.has(id))
  const [moreOpen, setMoreOpen] = useState(hasNonFeaturedEnter)

  useEffect(() => {
    if (hasNonFeaturedEnter) setMoreOpen(true)
  }, [hasNonFeaturedEnter])

  return (
    <div className="flex flex-col gap-3" onPointerLeave={clearPreview}>
      <RadioGroup
        label={t.addMotion}
        options={CATEGORIES}
        value={category}
        onPick={(next) => {
          clearPreview()
          onCategoryChange(next)
        }}
        className={cn(SEGMENTS, 'grid-cols-4 rounded-xl p-[3px]')}
      >
        {CATEGORIES.map((id) => (
          <Radio
            key={id}
            value={id}
            data-animate-category={id}
            className={cn(SEGMENT, 'h-7 rounded-[7px] px-1 text-micro')}
          >
            {t.categories[id]}
          </Radio>
        ))}
      </RadioGroup>

      {category === 'enter' && (
        <div className="flex flex-col gap-2.5" data-testid="animate-enter-grid">
          <div className="grid grid-cols-3 gap-1.5">
            {featuredEnter.map((id) => (
              <PresetTile
                key={id}
                styleId={id}
                label={t.enterStyles[id]}
                active={appliedEnter.has(id)}
                onPick={() => {
                  clearPreview()
                  onAddStyle('enter', id)
                }}
                onHover={() => schedulePreview(defaultClipFor('enter', id, frameDuration, `preview-${id}`))}
                onHoverEnd={clearPreview}
              />
            ))}
          </div>

          <button
            type="button"
            data-testid="animate-more-styles"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((was) => !was)}
            className={cn(
              'flex h-7.5 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-bg text-micro font-medium text-muted transition-colors hover:border-line-strong hover:text-text',
              FOCUS_RING,
            )}
          >
            <span>{moreOpen ? t.lessStyles : t.moreStyles}</span>
            <CaretDownIcon
              size={11}
              aria-hidden
              className={cn('transition-transform duration-150', moreOpen && 'rotate-180')}
            />
          </button>

          {moreOpen && (
            <div className="flex flex-col gap-3 pt-0.5">
              {EXTRA_ENTER_GROUPS.filter((g) => g.key !== 'text' || isText).map((group) => {
                const visible = group.ids.filter((id) => {
                  if (featuredSet.has(id)) return false
                  const meta = enterMetaById.get(id)
                  return meta !== undefined && (!meta.textOnly || isText)
                })
                if (visible.length === 0) return null
                return (
                  <div key={group.key} className="flex flex-col gap-1.5">
                    <span className="text-[0.6875rem] font-medium text-muted">{t.groups[group.key]}</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {visible.map((id) => (
                        <PresetTile
                          key={id}
                          styleId={id}
                          label={t.enterStyles[id]}
                          active={appliedEnter.has(id)}
                          onPick={() => {
                            clearPreview()
                            onAddStyle('enter', id)
                          }}
                          onHover={() => schedulePreview(defaultClipFor('enter', id, frameDuration, `preview-${id}`))}
                          onHoverEnd={clearPreview}
                        />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {category === 'out' && (
        <div className="grid grid-cols-3 gap-1.5" data-testid="animate-exit-grid">
          {EXIT_STYLES.map((meta) => (
            <PresetTile
              key={meta.id}
              styleId={meta.id}
              label={t.exitStyles[meta.id]}
              active={appliedExit.has(meta.id)}
              onPick={() => {
                clearPreview()
                onAddStyle('exit', meta.id)
              }}
              onHover={() => schedulePreview(defaultClipFor('exit', meta.id, frameDuration, `preview-${meta.id}`))}
              onHoverEnd={clearPreview}
            />
          ))}
        </div>
      )}

      {category === 'loop' && (
        <div className="grid grid-cols-3 gap-1.5" data-testid="animate-loop-grid">
          {LOOP_STYLES.map((meta) => (
            <PresetTile
              key={meta.id}
              styleId={meta.id}
              label={t.loopStyles[meta.id]}
              active={appliedLoop.has(meta.id)}
              onPick={() => {
                clearPreview()
                onAddStyle('loop', meta.id)
              }}
              onHover={() => schedulePreview(defaultClipFor('loop', meta.id, frameDuration, `preview-${meta.id}`))}
              onHoverEnd={clearPreview}
            />
          ))}
        </div>
      )}

      {category === 'move' && (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-bg p-3">
            <span className="text-[0.6875rem] font-medium text-muted">{t.transform}</span>
            <p className="text-micro leading-relaxed text-muted">{t.transformHint}</p>
            <button
              type="button"
              data-testid="animate-add-transform"
              onClick={() => {
                clearPreview()
                onAddTransform()
              }}
              className={cn(
                'flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-caption font-medium text-text transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-line-strong hover:bg-hover active:scale-[0.97]',
                FOCUS_RING,
              )}
            >
              <PlusIcon size={14} aria-hidden />
              <span>{t.addTransform}</span>
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[0.6875rem] font-medium text-muted">{t.path.title}</span>
            <div className="grid grid-cols-2 gap-1.5" data-testid="animate-path-grid">
              {PATH_PRESETS.map((preset) => (
                <PresetTile
                  key={preset}
                  styleId={preset}
                  label={t.path.presets[preset]}
                  active={false}
                  onPick={() => {
                    clearPreview()
                    onAddPath(preset)
                  }}
                  onHover={() => {}}
                  onHoverEnd={clearPreview}
                />
              ))}
            </div>
            <p className="text-micro leading-relaxed text-muted">{t.path.hint}</p>
          </div>
        </div>
      )}
    </div>
  )
}

function PresetTile({
  styleId,
  label,
  active,
  onPick,
  onHover,
  onHoverEnd,
}: {
  styleId: string
  label: string
  active: boolean
  onPick: () => void
  onHover: () => void
  onHoverEnd: () => void
}) {
  return (
    <button
      type="button"
      data-preset={styleId}
      aria-pressed={active}
      title={label}
      onClick={onPick}
      onPointerEnter={onHover}
      onPointerLeave={onHoverEnd}
      className={cn(
        'preset-tile group/tile relative flex h-[4.25rem] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border px-1.5 transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97]',
        active
          ? 'border-accent bg-accent-soft text-accent-text'
          : 'border-line bg-bg text-muted hover:border-line-strong hover:bg-hover hover:text-text',
        FOCUS_RING,
      )}
    >
      {active && (
        <span
          aria-hidden
          className="absolute end-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-accent-solid text-on-accent"
        >
          <CheckIcon size={10} weight="bold" />
        </span>
      )}
      <PresetGlyph styleId={styleId} active={active} />
      <span className="max-w-full truncate text-micro font-medium">{label}</span>
    </button>
  )
}
