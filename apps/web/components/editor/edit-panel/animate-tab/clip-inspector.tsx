'use client'

// Detailed progressive inspector for a single MotionClip (enter/loop/exit/transform):
// single clean header with Back + Preview + Mute + Delete, Style Swap selector, balanced Direction row,
// showFill={false} timing/scale knobs, EasePicker, Kinetic Text split, and 3x3 Anchor grid.
import type { Editor } from '@dazbee/editor'
import { ENTER_STYLES, EXIT_STYLES, LOOP_STYLES, type StyleMeta } from '@dazbee/renderer'
import {
  type EnterStyleId,
  type ExitStyleId,
  type LoopStyleId,
  MAX_TIMELINE_DURATION,
  type MotionClip,
  type MotionOrigin,
  type StaggerFrom,
  type TextSplitUnit,
} from '@dazbee/schema'

import { Choice, CollapsibleGroup, Segments, SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { FIELD_LABEL, ICON_BUTTON, INSPECTOR_SECTION } from '@/components/editor/styles.ts'
import { CaretLeftIcon, EyeIcon, EyeSlashIcon, PlayIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { EasePicker } from './ease-picker.tsx'
import { CLIP_TONE, ClipKindGlyph } from './motion-glyphs.tsx'
import { AnchorGrid, DirectionCompass } from './motion-path-inspector.tsx'

const TEXT_SPLITS: readonly TextSplitUnit[] = ['none', 'lines', 'words', 'chars']
const STAGGER_FROMS: readonly StaggerFrom[] = ['start', 'center', 'end', 'edges', 'random']

function styleMetaOf(clip: MotionClip): StyleMeta | undefined {
  if (clip.kind === 'enter') return ENTER_STYLES.find((s) => s.id === clip.style)
  if (clip.kind === 'loop') return LOOP_STYLES.find((s) => s.id === clip.style)
  if (clip.kind === 'exit') return EXIT_STYLES.find((s) => s.id === clip.style)
  return undefined
}

export function ClipInspector({
  clip,
  origin,
  isText,
  frameWidth,
  frameHeight,
  editor,
  onBack,
  onPreview,
  onChange,
  onOriginChange,
  onDelete,
}: {
  clip: MotionClip
  origin: MotionOrigin | undefined
  isText: boolean
  frameWidth: number
  frameHeight: number
  editor: Editor
  onBack: () => void
  onPreview: () => void
  onChange: (next: MotionClip) => void
  onOriginChange: (next: MotionOrigin | undefined) => void
  onDelete: () => void
}) {
  const t = useMessages().editor.animate
  const meta = styleMetaOf(clip)
  const tone = CLIP_TONE[clip.kind]
  const title =
    clip.kind === 'enter'
      ? t.enterStyles[clip.style]
      : clip.kind === 'loop'
        ? t.loopStyles[clip.style]
        : clip.kind === 'exit'
          ? t.exitStyles[clip.style]
          : t.transform

  const muted = clip.disabled === true
  const direction = clip.kind !== 'transform' ? (clip.direction ?? meta?.defaultDirection ?? 'up') : 'up'
  const dim = direction === 'up' || direction === 'down' ? frameHeight : frameWidth
  const distPct = clip.kind !== 'transform' ? (clip.distancePct ?? meta?.defaultDistancePct ?? 10) : 0
  const distPx = Math.round((distPct / 100) * dim)

  const swapStyle = (nextStyle: string) => {
    if (clip.kind === 'enter') {
      const nextMeta = ENTER_STYLES.find((s) => s.id === nextStyle)
      onChange({
        ...clip,
        style: nextStyle as EnterStyleId,
        ...(nextMeta?.supportsDirection
          ? { direction: clip.direction ?? nextMeta.defaultDirection ?? 'up' }
          : { direction: undefined }),
        ...(nextMeta?.supportsDistance
          ? { distancePct: clip.distancePct ?? nextMeta.defaultDistancePct ?? 10 }
          : { distancePct: undefined }),
        ...(nextMeta?.supportsTextSplit
          ? nextMeta.defaultSplit
            ? {
                split: clip.split ?? nextMeta.defaultSplit,
                stagger: clip.stagger ?? { each: 0.04, from: 'start', seed: 1 },
              }
            : {}
          : { split: undefined, stagger: undefined }),
      })
    } else if (clip.kind === 'loop') {
      onChange({ ...clip, style: nextStyle as LoopStyleId })
    } else if (clip.kind === 'exit') {
      const nextMeta = EXIT_STYLES.find((s) => s.id === nextStyle)
      onChange({
        ...clip,
        style: nextStyle as ExitStyleId,
        ...(nextMeta?.supportsDirection
          ? { direction: clip.direction ?? nextMeta.defaultDirection ?? 'up' }
          : { direction: undefined }),
        ...(nextMeta?.supportsDistance
          ? { distancePct: clip.distancePct ?? nextMeta.defaultDistancePct ?? 10 }
          : { distancePct: undefined }),
      })
    }
  }

  const defaultDist = meta?.defaultDistancePct ?? 10
  const hasCustomDist = clip.kind !== 'transform' && meta?.supportsDistance && Math.abs(distPct - defaultDist) > 0.01
  const hasCustomIntensity =
    clip.kind !== 'transform' && meta?.supportsIntensity && Math.abs((clip.intensity ?? 1) - 1) > 0.01
  const hasCustomAnchor = origin !== undefined && (origin.x !== 0.5 || origin.y !== 0.5)
  const hasCustomHold = clip.kind === 'transform' && clip.holdAfter === false
  const fineTuneCount =
    (hasCustomDist ? 1 : 0) + (hasCustomIntensity ? 1 : 0) + (hasCustomAnchor ? 1 : 0) + (hasCustomHold ? 1 : 0)

  const enterOptions = ENTER_STYLES.filter((s) => !s.textOnly || isText).map((s) => s.id)
  const loopOptions = LOOP_STYLES.map((s) => s.id)
  const exitOptions = EXIT_STYLES.map((s) => s.id)

  return (
    <div className="flex flex-col" data-testid="animate-clip-inspector">
      {/* Full-bleed breadcrumb header matching inspector top rhythm */}
      <div className="flex h-11 items-center gap-1.5 border-b border-line ps-3 pe-3.5">
        <Tooltip label={t.backToList}>
          <button
            type="button"
            aria-label={t.backToList}
            onClick={onBack}
            className={cn(ICON_BUTTON, 'active:scale-95')}
          >
            <CaretLeftIcon size={14} aria-hidden className="rtl:-scale-x-100" />
          </button>
        </Tooltip>
        <span
          className={cn(
            'inline-flex min-w-0 items-center gap-1.5 rounded-md border px-2 py-1 text-tiny font-semibold',
            tone.chip,
          )}
        >
          <ClipKindGlyph kind={clip.kind} />
          <span className="truncate">{title}</span>
        </span>
        <span className="flex-1" />
        <Tooltip label={t.previewClip}>
          <button
            type="button"
            aria-label={t.previewClip}
            onClick={onPreview}
            className={cn(ICON_BUTTON, 'active:scale-95')}
          >
            <PlayIcon size={13} weight="fill" aria-hidden />
          </button>
        </Tooltip>
        <Tooltip label={muted ? t.unmuteClip : t.muteClip}>
          <button
            type="button"
            aria-label={muted ? t.unmuteClip : t.muteClip}
            aria-pressed={muted}
            onClick={() => onChange(muted ? { ...clip, disabled: undefined } : { ...clip, disabled: true })}
            className={cn(ICON_BUTTON, 'active:scale-95', muted && 'text-text')}
          >
            {muted ? <EyeSlashIcon size={14} aria-hidden /> : <EyeIcon size={14} aria-hidden />}
          </button>
        </Tooltip>
        <Tooltip label={t.deleteClip}>
          <button
            type="button"
            aria-label={t.deleteClip}
            onClick={onDelete}
            className={cn(ICON_BUTTON, 'hover:text-danger active:scale-95')}
          >
            <TrashIcon size={14} aria-hidden />
          </button>
        </Tooltip>
      </div>

      {/* Style & direction (or transform properties) */}
      <div className={INSPECTOR_SECTION}>
        {clip.kind !== 'transform' && (
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.style}</span>
            {clip.kind === 'enter' && (
              <Choice
                name={t.style}
                testId="clip-style-swap"
                value={clip.style}
                options={enterOptions}
                labels={t.enterStyles}
                onSet={swapStyle}
              />
            )}
            {clip.kind === 'loop' && (
              <Choice
                name={t.style}
                testId="clip-style-swap"
                value={clip.style}
                options={loopOptions}
                labels={t.loopStyles}
                onSet={swapStyle}
              />
            )}
            {clip.kind === 'exit' && (
              <Choice
                name={t.style}
                testId="clip-style-swap"
                value={clip.style}
                options={exitOptions}
                labels={t.exitStyles}
                onSet={swapStyle}
              />
            )}
          </div>
        )}

        {clip.kind !== 'transform' && meta?.supportsDirection && (
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className={FIELD_LABEL}>{t.direction}</span>
              <span className="truncate text-caption font-medium text-text">{t.directions[direction]}</span>
            </div>
            <DirectionCompass value={direction} onChange={(nextDir) => onChange({ ...clip, direction: nextDir })} />
          </div>
        )}

        {clip.kind === 'transform' && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label={t.moveX}
                name="transform-dx"
                value={clip.dx}
                step={1}
                showFill={false}
                editor={editor}
                onSet={(dx) => onChange({ ...clip, dx: tidy(dx) })}
                onEach={(fn) => onChange({ ...clip, dx: tidy(fn(clip.dx)) })}
              />
              <NumberField
                label={t.moveY}
                name="transform-dy"
                value={clip.dy}
                step={1}
                showFill={false}
                editor={editor}
                onSet={(dy) => onChange({ ...clip, dy: tidy(dy) })}
                onEach={(fn) => onChange({ ...clip, dy: tidy(fn(clip.dy)) })}
              />
              <NumberField
                label={t.scale}
                name="transform-scale"
                value={clip.scaleX}
                min={0}
                max={5}
                step={5}
                scale={100}
                unit="%"
                showFill={false}
                editor={editor}
                onSet={(s) => onChange({ ...clip, scaleX: tidy(s), scaleY: tidy(s) })}
                onEach={(fn) => {
                  const s = tidy(clamp(fn(clip.scaleX), 0, 5))
                  onChange({ ...clip, scaleX: s, scaleY: s })
                }}
              />
              <NumberField
                label={t.rotate}
                name="transform-rotate"
                value={clip.rotation}
                step={1}
                unit="°"
                showFill={false}
                editor={editor}
                onSet={(rotation) => onChange({ ...clip, rotation: tidy(rotation) })}
                onEach={(fn) => onChange({ ...clip, rotation: tidy(fn(clip.rotation)) })}
              />
            </div>
            <SliderField
              label={t.opacity}
              name="transform-opacity"
              value={clip.opacity}
              min={0}
              max={1}
              step={1}
              scale={100}
              unit="%"
              editor={editor}
              onSet={(opacity) => onChange({ ...clip, opacity: tidy(opacity) })}
              onEach={(fn) => onChange({ ...clip, opacity: tidy(clamp(fn(clip.opacity), 0, 1)) })}
            />
            <SliderField
              label={t.blur}
              name="transform-blur"
              value={clip.blur}
              min={0}
              max={60}
              step={1}
              unit="px"
              editor={editor}
              onSet={(blur) => onChange({ ...clip, blur: tidy(blur) })}
              onEach={(fn) => onChange({ ...clip, blur: tidy(clamp(fn(clip.blur), 0, 60)) })}
            />
          </div>
        )}
      </div>

      {/* Essential timing & easing */}
      <div className={INSPECTOR_SECTION}>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.start}</span>
            <NumberField
              label=""
              name="clip-start"
              value={clip.start}
              min={0}
              max={MAX_TIMELINE_DURATION}
              step={0.05}
              unit={t.seconds}
              showFill={false}
              editor={editor}
              onSet={(start) => onChange({ ...clip, start: tidy(clamp(start, 0, MAX_TIMELINE_DURATION)) })}
              onEach={(fn) => onChange({ ...clip, start: tidy(clamp(fn(clip.start), 0, MAX_TIMELINE_DURATION)) })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.length}</span>
            <NumberField
              label=""
              name="clip-duration"
              value={clip.duration}
              min={0.05}
              max={MAX_TIMELINE_DURATION}
              step={0.05}
              unit={t.seconds}
              showFill={false}
              editor={editor}
              onSet={(duration) => onChange({ ...clip, duration: tidy(clamp(duration, 0.05, MAX_TIMELINE_DURATION)) })}
              onEach={(fn) =>
                onChange({ ...clip, duration: tidy(clamp(fn(clip.duration), 0.05, MAX_TIMELINE_DURATION)) })
              }
            />
          </div>
        </div>
        <EasePicker
          value={clip.ease}
          duration={clip.duration}
          editor={editor}
          onChange={(ease) => onChange({ ...clip, ease })}
        />
      </div>

      {isText && clip.kind !== 'transform' && meta?.supportsTextSplit && (
        <div className={INSPECTOR_SECTION}>
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.text}</span>
            <Segments
              name={t.text}
              value={clip.split ?? 'none'}
              options={TEXT_SPLITS}
              labels={t.textSplits}
              onSet={(split) =>
                onChange({
                  ...clip,
                  split: split === 'none' ? undefined : split,
                  stagger: split === 'none' ? undefined : (clip.stagger ?? { each: 0.04, from: 'start', seed: 1 }),
                })
              }
            />
          </div>
          {clip.split && clip.split !== 'none' && (
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label={t.stagger}
                name="clip-stagger"
                value={clip.stagger?.each ?? 0.04}
                min={0}
                max={1}
                step={0.01}
                unit={t.seconds}
                showFill={false}
                editor={editor}
                onSet={(each) =>
                  onChange({
                    ...clip,
                    stagger: { ...(clip.stagger ?? { from: 'start', seed: 1 }), each: tidy(clamp(each, 0, 1)) },
                  })
                }
                onEach={(fn) =>
                  onChange({
                    ...clip,
                    stagger: {
                      ...(clip.stagger ?? { from: 'start', seed: 1 }),
                      each: tidy(clamp(fn(clip.stagger?.each ?? 0.04), 0, 1)),
                    },
                  })
                }
              />
              <Choice
                name={t.staggerFrom}
                value={clip.stagger?.from ?? 'start'}
                options={STAGGER_FROMS}
                labels={t.staggerFroms}
                onSet={(from) =>
                  onChange({
                    ...clip,
                    stagger: { ...(clip.stagger ?? { each: 0.04, seed: 1 }), from },
                  })
                }
              />
            </div>
          )}
        </div>
      )}

      {/* Progressive disclosure for secondary knobs: Distance, Intensity, Keep end state, Anchor point */}
      <div className={INSPECTOR_SECTION}>
        <CollapsibleGroup label={t.fineTune} activeCount={fineTuneCount}>
          <div className="flex flex-col gap-3">
            {clip.kind !== 'transform' && meta?.supportsDistance && (
              <div className="flex flex-col gap-1">
                <SliderField
                  label={t.distance}
                  name="clip-distance"
                  value={distPct}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  editor={editor}
                  onSet={(v) => onChange({ ...clip, distancePct: tidy(v) })}
                  onEach={(fn) => onChange({ ...clip, distancePct: tidy(clamp(fn(distPct), 0, 100)) })}
                />
                <span className="text-end font-mono text-micro text-subtle tabular-nums">
                  {format(t.distanceApproxPx, { px: distPx })}
                </span>
              </div>
            )}
            {clip.kind !== 'transform' && meta?.supportsIntensity && (
              <SliderField
                label={t.intensity}
                name="clip-intensity"
                value={clip.intensity ?? 1}
                min={0.1}
                max={3}
                step={10}
                scale={100}
                unit="%"
                editor={editor}
                onSet={(v) => onChange({ ...clip, intensity: tidy(v) })}
                onEach={(fn) => onChange({ ...clip, intensity: tidy(clamp(fn(clip.intensity ?? 1), 0.1, 3)) })}
              />
            )}
            {clip.kind === 'transform' && (
              <SwitchRow
                name={t.holdAfter}
                on={clip.holdAfter !== false}
                onSet={(holdAfter) => onChange({ ...clip, holdAfter })}
              />
            )}
            <div className="flex flex-col gap-1.5">
              <span className={FIELD_LABEL}>{t.anchor}</span>
              <AnchorGrid origin={origin} onChange={onOriginChange} />
            </div>
          </div>
        </CollapsibleGroup>
      </div>
    </div>
  )
}
