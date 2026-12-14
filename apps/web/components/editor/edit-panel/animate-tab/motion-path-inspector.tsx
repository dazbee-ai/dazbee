'use client'

// Motion path inspector, 8-way direction compass, and accessible 3x3 anchor grid for the Animate tab.
import type { Editor } from '@dazbee/editor'
import {
  type Direction,
  type LayerMotion,
  MAX_TIMELINE_DURATION,
  type MotionOrigin,
  type MotionPath,
} from '@dazbee/schema'

import { SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { FIELD_LABEL, ICON_BUTTON, INSPECTOR_SECTION } from '@/components/editor/styles.ts'
import { CaretLeftIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { EasePicker } from './ease-picker.tsx'
import { CLIP_TONE, ClipKindGlyph } from './motion-glyphs.tsx'

type AnchorKey =
  | 'topLeft'
  | 'topCenter'
  | 'topRight'
  | 'middleLeft'
  | 'center'
  | 'middleRight'
  | 'bottomLeft'
  | 'bottomCenter'
  | 'bottomRight'

const COMPASS_CELLS: readonly (Direction | null)[] = [
  'upLeft',
  'up',
  'upRight',
  'left',
  null,
  'right',
  'downLeft',
  'down',
  'downRight',
]

const COMPASS_ROTATION: Record<Direction, number> = {
  right: 0,
  downRight: 45,
  down: 90,
  downLeft: 135,
  left: 180,
  upLeft: 225,
  up: 270,
  upRight: 315,
}

const ANCHOR_POINTS: readonly { x: number; y: number; key: AnchorKey }[] = [
  { x: 0, y: 0, key: 'topLeft' },
  { x: 0.5, y: 0, key: 'topCenter' },
  { x: 1, y: 0, key: 'topRight' },
  { x: 0, y: 0.5, key: 'middleLeft' },
  { x: 0.5, y: 0.5, key: 'center' },
  { x: 1, y: 0.5, key: 'middleRight' },
  { x: 0, y: 1, key: 'bottomLeft' },
  { x: 0.5, y: 1, key: 'bottomCenter' },
  { x: 1, y: 1, key: 'bottomRight' },
]

export function MotionPathInspector({
  path,
  editor,
  onBack,
  onChange,
  onDelete,
}: {
  path: MotionPath
  editor: Editor
  onBack: () => void
  onChange: (next: MotionPath) => void
  onDelete: () => void
}) {
  const t = useMessages().editor.animate
  const tone = CLIP_TONE.path
  return (
    <div className="flex flex-col" data-testid="animate-path-inspector">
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
            'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-tiny font-semibold',
            tone.chip,
          )}
        >
          <ClipKindGlyph kind="path" />
          <span>{t.path.title}</span>
        </span>
        <span className="flex-1" />
        <Tooltip label={t.path.remove}>
          <button
            type="button"
            aria-label={t.path.remove}
            onClick={onDelete}
            className={cn(ICON_BUTTON, 'hover:text-danger active:scale-95')}
          >
            <TrashIcon size={14} aria-hidden />
          </button>
        </Tooltip>
      </div>

      <div className={INSPECTOR_SECTION}>
        <p className="text-caption leading-relaxed text-muted">{t.path.hint}</p>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.start}</span>
            <NumberField
              label=""
              name="path-start"
              value={path.start}
              min={0}
              max={MAX_TIMELINE_DURATION}
              step={0.05}
              unit={t.seconds}
              showFill={false}
              editor={editor}
              onSet={(start) => onChange({ ...path, start: tidy(clamp(start, 0, MAX_TIMELINE_DURATION)) })}
              onEach={(fn) => onChange({ ...path, start: tidy(clamp(fn(path.start), 0, MAX_TIMELINE_DURATION)) })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.length}</span>
            <NumberField
              label=""
              name="path-duration"
              value={path.duration}
              min={0.05}
              max={MAX_TIMELINE_DURATION}
              step={0.05}
              unit={t.seconds}
              showFill={false}
              editor={editor}
              onSet={(duration) => onChange({ ...path, duration: tidy(clamp(duration, 0.05, MAX_TIMELINE_DURATION)) })}
              onEach={(fn) =>
                onChange({ ...path, duration: tidy(clamp(fn(path.duration), 0.05, MAX_TIMELINE_DURATION)) })
              }
            />
          </div>
        </div>

        <EasePicker
          value={path.ease}
          duration={path.duration}
          editor={editor}
          onChange={(ease) => onChange({ ...path, ease })}
        />
      </div>

      <div className={INSPECTOR_SECTION}>
        <SwitchRow
          name={t.path.autoRotate}
          on={path.autoRotate}
          onSet={(autoRotate) => onChange({ ...path, autoRotate })}
        />
        <SwitchRow name={t.path.closed} on={path.closed} onSet={(closed) => onChange({ ...path, closed })} />
      </div>
    </div>
  )
}

export function DirectionCompass({ value, onChange }: { value: Direction; onChange: (dir: Direction) => void }) {
  const t = useMessages().editor.animate
  return (
    <div
      role="radiogroup"
      aria-label={t.direction}
      className="grid w-[7.25rem] shrink-0 grid-cols-3 gap-1 rounded-lg border border-transparent bg-field p-1 transition-colors hover:border-line-strong"
    >
      {COMPASS_CELLS.map((dir, idx) =>
        dir === null ? (
          <span key={idx} aria-hidden className="grid size-8 place-items-center">
            <span className="size-1.5 rounded-full bg-line-strong" />
          </span>
        ) : (
          <button
            key={dir}
            type="button"
            role="radio"
            aria-checked={value === dir}
            aria-label={t.directions[dir]}
            title={t.directions[dir]}
            onClick={() => onChange(dir)}
            className={cn(
              'grid size-8 cursor-pointer place-items-center rounded-md transition-[color,background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95',
              value === dir ? 'bg-accent-solid text-on-accent' : 'text-muted hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            <svg
              width={14}
              height={14}
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden
              style={{ transform: `rotate(${COMPASS_ROTATION[dir]}deg)` }}
            >
              <path
                d="M3.5 8h9M9 4.5 12.5 8 9 11.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ),
      )}
    </div>
  )
}

export function AnchorGrid({
  origin,
  onChange,
}: {
  origin: LayerMotion['origin']
  onChange: (next: MotionOrigin | undefined) => void
}) {
  const t = useMessages().editor.animate
  const ox = origin?.x ?? 0.5
  const oy = origin?.y ?? 0.5
  const isDefault = Math.abs(ox - 0.5) < 0.05 && Math.abs(oy - 0.5) < 0.05
  const activePoint = ANCHOR_POINTS.find((pt) => Math.abs(ox - pt.x) < 0.05 && Math.abs(oy - pt.y) < 0.05)

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="text-caption font-medium text-text">
          {activePoint ? t.anchors[activePoint.key] : `${Math.round(ox * 100)}%, ${Math.round(oy * 100)}%`}
        </span>
        {!isDefault && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className={cn('cursor-pointer rounded text-micro font-medium text-accent-text hover:underline', FOCUS_RING)}
          >
            {t.anchorReset}
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label={t.anchor}
        className="grid w-[5.75rem] shrink-0 grid-cols-3 gap-1 rounded-lg border border-transparent bg-field p-1 transition-colors hover:border-line-strong"
      >
        {ANCHOR_POINTS.map(({ x, y, key }) => {
          const active = Math.abs(ox - x) < 0.05 && Math.abs(oy - y) < 0.05
          const label = t.anchors[key]
          return (
            <button
              key={key}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={active}
              onClick={() => onChange(x === 0.5 && y === 0.5 ? undefined : { x, y })}
              className={cn(
                'grid size-6 cursor-pointer place-items-center rounded-md transition-[background-color,transform] duration-150 active:scale-95',
                active ? 'bg-accent-soft' : 'hover:bg-hover',
                FOCUS_RING,
              )}
            >
              <span className={cn('size-2 rounded-full', active ? 'bg-accent-solid' : 'bg-line-strong')} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
