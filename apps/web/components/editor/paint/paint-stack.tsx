'use client'

// Paints as the edit panel edits them: each paint row opens the floating Solid / Gradient / Image
// colour picker beside the edit panel, and switches cleanly between a solid colour, a Line /
// Circle / Sweep gradient, and an image fill.
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { alphaOf, type Paint, withAlpha } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { ColorField, OpacityField } from '@/components/editor/edit-panel/colour-field.tsx'
import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import type { P } from '@/components/editor/edit-panel/target.ts'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { FACE_SIZE, ICON_BUTTON, SQUARE_SWATCH_TARGET } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { EyeIcon, EyeSlashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, SEGMENT, SEGMENTS, TOUCH_GAP } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf } from '@/lib/colour.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { angleOf, type Gradient, linearAt, type Stop, stopsCss } from './gradient-bar.tsx'
import { GradientEditor } from './gradient-editor.tsx'
import { ImageFillEditor } from './image-fill-editor.tsx'
import { SolidPicker } from './solid-picker.tsx'

/** An image asset's small picture, as the API serves it. */
export const assetThumbnail = (workspaceId: string, brandId: string, assetId: string) =>
  brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')

type PickerTab = 'solid' | 'gradient' | 'image'
const PICKER_TABS: readonly PickerTab[] = ['solid', 'gradient', 'image']

export const isGradient = (paint: Paint): paint is Gradient =>
  paint.type === 'linear' || paint.type === 'radial' || paint.type === 'angular'

/** What a paint keeps whatever its kind: its own opacity and whether it shows. */
const keepOf = (paint: Paint) => ({
  ...(paint.opacity === undefined ? {} : { opacity: paint.opacity }),
  ...(paint.visible === undefined ? {} : { visible: paint.visible }),
})

/** A paint as a CSS background, close to what the renderer draws in the layer's box. */
export function paintBackground(paint: Paint, workspaceId: string, brandId: string): string {
  switch (paint.type) {
    case 'solid':
      return `linear-gradient(${paint.color}, ${paint.color})`
    case 'linear':
      return `linear-gradient(${angleOf(paint) + 90}deg, ${stopsCss(paint.stops, 'percent')})`
    case 'radial':
      return `radial-gradient(${tidy(paint.radius * 100)}% ${tidy(paint.radius * 100)}% at ${tidy(paint.center.x * 100)}% ${tidy(paint.center.y * 100)}%, ${stopsCss(paint.stops, 'percent')})`
    case 'angular':
      return `conic-gradient(from ${paint.angle + 90}deg at ${tidy(paint.center.x * 100)}% ${tidy(paint.center.y * 100)}%, ${stopsCss(paint.stops, 'degrees')})`
    case 'image':
      return `url("${assetThumbnail(workspaceId, brandId, paint.assetId)}") center / cover no-repeat`
    case 'video':
      return paint.posterAssetId
        ? `url("${assetThumbnail(workspaceId, brandId, paint.posterAssetId)}") center / cover no-repeat`
        : 'linear-gradient(135deg, var(--surface), var(--raised))'
  }
}

/** Converts a paint when switching between Solid and Gradient, preserving colours and opacity. */
function convertPaint(now: Paint, to: 'solid' | 'gradient'): Paint {
  const keep = keepOf(now)
  if (to === 'solid') {
    const color =
      now.type === 'solid'
        ? now.color
        : now.type === 'image' || now.type === 'video'
          ? '#D9D9D9FF'
          : (now.stops[0]?.color ?? '#D9D9D9FF')
    const alpha = alphaOf(color) * (now.opacity ?? 1)
    return {
      type: 'solid',
      color: withAlpha(hexOf(color), alpha),
      ...(now.visible === undefined ? {} : { visible: now.visible }),
    }
  }
  if (isGradient(now)) return now
  const stops: Stop[] =
    now.type === 'solid'
      ? [
          { offset: 0, color: now.color },
          { offset: 1, color: withAlpha(hexOf(now.color), 0) },
        ]
      : [
          { offset: 0, color: '#000000FF' },
          { offset: 1, color: '#FFFFFFFF' },
        ]
  return { type: 'linear', ...linearAt(135), stops, ...keep }
}

/** One paint in a list: swatch opening the floating colour picker, inline hex/opacity, and show/hide. */
export function PaintRow({
  paint,
  name,
  workspaceId,
  brandId,
  editor,
  p,
  onSet,
}: {
  paint: Paint
  name: string
  workspaceId: string
  brandId: string
  editor: Editor
  p: P
  onSet: (to: (now: Paint) => Paint) => void
}) {
  const beside = useBesidePanel()
  const hidden = paint.visible === false
  const focus = usePopoverFocus()
  return (
    <div
      className={cn('flex min-w-0 flex-1 items-center gap-1', TOUCH_GAP, hidden && 'opacity-50')}
      data-paint={paint.type}
    >
      <Popover.Root onOpenChange={(open) => open && beside.measure(focus.button.current)}>
        <Popover.Trigger asChild>
          <button
            ref={focus.button}
            type="button"
            aria-label={format(p.editPaint, { name })}
            data-testid="paint-swatch"
            className={cn(SQUARE_SWATCH_TARGET, FOCUS_RING)}
          >
            <PaintSwatch paint={paint} {...{ workspaceId, brandId }} className={cn(FACE_SIZE, 'size-7')} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side={beside.side}
            align="start"
            sideOffset={beside.sideOffset}
            collisionPadding={12}
            aria-label={format(p.editPaint, { name })}
            {...focus.content}
            className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-bg shadow-panel')}
          >
            {focus.back}
            <ViewOnlyFieldset>
              <PaintEditor {...{ paint, workspaceId, brandId, editor, p, onSet }} />
            </ViewOnlyFieldset>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {paint.type === 'solid' ? (
        <ColorField
          name={name}
          value={paint.color}
          swatch={false}
          editor={editor}
          brandId={brandId}
          onSet={(to) => onSet((now) => (now.type === 'solid' ? { ...now, color: to(now.color) } : now))}
        />
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-tiny text-muted">{p.paint[paint.type]}</span>
          <OpacityField
            name={format(p.alpha, { name })}
            value={paint.opacity ?? 1}
            editor={editor}
            onSet={(v) => onSet((now) => ({ ...now, opacity: tidy(v) }))}
            onEach={(change) => onSet((now) => ({ ...now, opacity: tidy(clamp(change(now.opacity ?? 1), 0, 1)) }))}
          />
        </>
      )}
      <button
        type="button"
        aria-label={format(hidden ? p.showPaint : p.hidePaint, { name })}
        title={format(hidden ? p.showPaint : p.hidePaint, { name })}
        data-testid="paint-visible"
        onClick={() =>
          onSet((now) => {
            if (now.visible !== false) return { ...now, visible: false }
            const shown: Paint = { ...now }
            delete shown.visible
            return shown
          })
        }
        className={ICON_BUTTON}
      >
        {hidden ? <EyeSlashIcon size={14} aria-hidden /> : <EyeIcon size={14} aria-hidden />}
      </button>
    </div>
  )
}

/**
 * The floating colour picker body: Solid | Gradient | Image segmented tabs, rendering the matching
 * editor underneath. `onBrand` binds a solid pick to a brand role token when supplied.
 */
export function PaintEditor({
  paint,
  workspaceId,
  brandId,
  editor,
  p,
  onSet,
  onBrand,
  forText = false,
}: {
  paint: Paint
  workspaceId: string
  brandId: string
  editor: Editor
  p: P
  onSet: (to: (now: Paint) => Paint) => void
  onBrand?: ((token: string, hex: string) => void) | undefined
  forText?: boolean
}) {
  const c = useMessages().editor.bar.colourPanel
  const derivedTab: PickerTab = paint.type === 'image' ? 'image' : isGradient(paint) ? 'gradient' : 'solid'
  const [imageTabOpen, setImageTabOpen] = useState(false)
  const tab: PickerTab = imageTabOpen && paint.type !== 'image' ? 'image' : derivedTab

  const tabLabels: Record<PickerTab, string> = {
    solid: p.solid,
    gradient: c.gradient,
    image: p.paintShort.image,
  }

  return (
    <div className="flex flex-col gap-3 p-3.5" data-testid="paint-editor">
      <RadioGroup
        label={p.paintType}
        options={PICKER_TABS}
        value={tab}
        onPick={(next) => {
          if (next === 'image') {
            setImageTabOpen(true)
            return
          }
          setImageTabOpen(false)
          onSet((now) => convertPaint(now, next))
        }}
        className={cn(SEGMENTS, 'rounded-xl p-[3px]')}
      >
        {PICKER_TABS.map((id) => (
          <Radio key={id} value={id} data-paint-tab={id} className={cn(SEGMENT, 'h-8 rounded-[9px]')}>
            {tabLabels[id]}
          </Radio>
        ))}
      </RadioGroup>

      {tab === 'solid' && (
        <SolidPicker
          color={paint.type === 'solid' ? paint.color : '#1B1E1CFF'}
          workspaceId={workspaceId}
          brandId={brandId}
          editor={editor}
          onBrand={onBrand}
          onSet={(to) => onSet((now) => (now.type === 'solid' ? { ...now, color: to(now.color) } : now))}
        />
      )}

      {tab === 'gradient' && isGradient(paint) && (
        <GradientEditor
          paint={paint}
          workspaceId={workspaceId}
          brandId={brandId}
          editor={editor}
          p={p}
          onSet={(to) => onSet((now) => (isGradient(now) ? to(now) : now))}
        />
      )}

      {tab === 'image' && (
        <ImageFillEditor
          paint={paint.type === 'image' ? paint : null}
          workspaceId={workspaceId}
          brandId={brandId}
          editor={editor}
          p={p}
          forText={forText}
          onSet={(to) => {
            setImageTabOpen(false)
            onSet((now) => {
              const next = to(now.type === 'image' ? now : null)
              return { ...keepOf(now), ...next }
            })
          }}
        />
      )}
    </div>
  )
}

/** A paint's swatch over a checkerboard, so a see-through paint shows as one. */
export function PaintSwatch({
  paint,
  workspaceId,
  brandId,
  className,
}: {
  paint: Paint
  workspaceId: string
  brandId: string
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'checker relative block overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--line)]',
        className,
      )}
    >
      <span
        className="absolute inset-0"
        style={{ background: paintBackground(paint, workspaceId, brandId), opacity: paint.opacity ?? 1 }}
      />
    </span>
  )
}
