'use client'

// The Colour / Fill section: a clickable field row showing the active paint swatch, hex or kit
// colour name (or gradient/image summary), and opacity — opening the floating Solid / Gradient /
// Image colour picker beside the edit panel (which handles Brand Kit, Design, and Recent colours).
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import {
  alphaOf,
  boundFillIndex,
  brandRef,
  changeFill,
  inBrandRoleOrder,
  type Paint,
  paintColour,
  showingFillIndex,
} from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { isGradient, PaintEditor, PaintRow, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { rememberColour } from '@/components/editor/paint/recent-swatches.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { ListBody } from '@/components/editor/reorder-list.tsx'
import { useViewOnly, ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { hexOf } from '@/lib/colour.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { EyedropperButton } from './eyedropper.tsx'
import { kindOf, type P, type PanelProps, set, shared, type Target } from './target.ts'
import { colourTexts, firstTextPaint, pickTextPaint, shownTextPaint } from './text-paint.ts'

export const NEW_FILL: Paint = { type: 'solid', color: '#D9D9D9FF' }

/** A fill + adds over others: a see-through wash, so what was there still shows through it. */
export const FILL_ON_TOP: Paint = { type: 'solid', color: '#00000033' }

/** The Colour / Fill section: text's colour for text, else the active fill of shapes and boxes. */
export function ColourPanel({ target, workspaceId, brandId }: PanelProps) {
  const t = useMessages()
  const p = t.editor.props
  return kindOf(target) === 'text' ? (
    <TextColourPanel target={target} workspaceId={workspaceId} brandId={brandId} p={p} b={t.editor.bar} />
  ) : (
    <FillColourPanel target={target} workspaceId={workspaceId} brandId={brandId} p={p} b={t.editor.bar} />
  )
}

/** The extra fills list shown when a layer has 2+ fills. */
export function FillsCard({
  target,
  workspaceId,
  brandId,
  p,
  b,
}: {
  target: Target
  workspaceId: string
  brandId: string
  p: P
  b: Messages['editor']['bar']
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-2.5" data-testid="fill-card">
      <ListBody<Paint>
        title={b.colourPanel.fills}
        p={p}
        target={target}
        field="fills"
        fresh={NEW_FILL}
        onTop={FILL_ON_TOP}
        topFirst
        item={p.fill}
        testId="fill-list"
        render={(paint, n, change) => (
          <PaintRow
            paint={paint}
            name={format(p.colour, { n })}
            workspaceId={workspaceId}
            brandId={brandId}
            editor={target.editor}
            p={p}
            onSet={change}
          />
        )}
      />
    </div>
  )
}

/**
 * The paint summary field row opening the floating colour picker beside the edit panel (which
 * already provides Brand Kit swatches, Design colours, and Recent colours), paired with the
 * eyedropper button. Shared by the picked frame's Background section.
 */
export function ColourChoices({
  editor,
  workspaceId,
  brandId,
  p,
  b,
  current,
  activePaint,
  emptyLabel,
  onClear,
  clearLabel,
  paint,
  picker,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  p: P
  b: Messages['editor']['bar']
  current: string | 'mixed' | undefined
  activePaint?: Paint | null | undefined
  emptyLabel?: string
  onClear?: (() => void) | undefined
  clearLabel?: string
  paint: (hex: string) => void
  onBrand?: (token: string, hex: string) => void
  picker: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  const viewOnly = useViewOnly()
  const kit = useBrandKit(workspaceId, brandId)
  const roles = useMessages().editor.brandKit.brandRoles
  const kitColors = inBrandRoleOrder('color', kit?.colors ?? [])

  const isEmpty = activePaint === null
  const shownPaint: Paint | null = isEmpty
    ? null
    : (activePaint ??
      (current && current !== 'mixed' ? { type: 'solid', color: current } : { type: 'solid', color: '#1B1E1CFF' }))
  const solidHex = shownPaint?.type === 'solid' ? hexOf(shownPaint.color).toUpperCase() : null
  const matchedKit = solidHex ? kitColors.find((c) => hexOf(c.value).toUpperCase() === solidHex) : undefined

  const label =
    current === 'mixed'
      ? p.mixed
      : shownPaint === null
        ? (emptyLabel ?? '')
        : shownPaint.type === 'solid'
          ? matchedKit
            ? kitEntryName(roles, 'color', matchedKit)
            : (solidHex?.replace(/^#/, '') ?? '')
          : isGradient(shownPaint)
            ? format(b.colourPanel.stopsSummary, {
                kind: p.paintShort[shownPaint.type],
                n: shownPaint.stops.length,
              })
            : p.paintShort[shownPaint.type]

  const opacityPct =
    current === 'mixed' || shownPaint === null
      ? ''
      : `${Math.round((shownPaint.type === 'solid' ? alphaOf(shownPaint.color) : (shownPaint.opacity ?? 1)) * 100)}%`

  const monoLabel = shownPaint?.type === 'solid' && !matchedKit && current !== 'mixed'

  return (
    <div className="flex items-center gap-2">
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) beside.measure(focus.button.current)
          setOpen(next)
        }}
      >
        <Popover.Trigger asChild>
          <button
            ref={focus.button}
            type="button"
            aria-label={b.colourPanel.pick}
            data-testid="colour-pick"
            className={cn(
              'flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg border bg-bg px-3 text-small font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong',
              FOCUS_RING,
              open ? 'border-accent' : 'border-line',
            )}
          >
            {current === 'mixed' ? (
              <span
                aria-hidden
                className="size-4.5 shrink-0 rounded border border-line"
                style={{ background: 'conic-gradient(var(--bg) 0 50%, var(--surface) 0)' }}
              />
            ) : shownPaint === null ? (
              <span aria-hidden className="checker size-4.5 shrink-0 rounded shadow-[inset_0_0_0_1px_var(--line)]" />
            ) : (
              <PaintSwatch
                paint={shownPaint}
                workspaceId={workspaceId}
                brandId={brandId}
                className="size-4.5 shrink-0 rounded"
              />
            )}
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-start',
                (current === 'mixed' || isEmpty) && 'text-muted',
                monoLabel && 'font-mono',
              )}
            >
              {label}
            </span>
            {opacityPct && <span className="shrink-0 font-mono text-micro text-muted tabular-nums">{opacityPct}</span>}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side={beside.side}
            align="start"
            sideOffset={beside.sideOffset}
            collisionPadding={12}
            aria-label={b.colourPanel.pick}
            data-testid="colour-picker"
            {...focus.content}
            className={cn(POPOVER, 'w-80 rounded-2xl border border-line-strong bg-bg shadow-none')}
          >
            {focus.back}
            <ViewOnlyFieldset>{picker}</ViewOnlyFieldset>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {onClear && !viewOnly && (
        <Tooltip label={clearLabel ?? ''}>
          <button
            type="button"
            data-testid="colour-clear"
            aria-label={clearLabel}
            onClick={onClear}
            className={cn(
              'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-bg text-muted transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:text-text',
              FOCUS_RING,
            )}
          >
            <XIcon size={14} aria-hidden />
          </button>
        </Tooltip>
      )}
      <div className="shrink-0">
        <EyedropperButton
          editor={editor}
          onPick={(hex) => {
            rememberColour(brandId, hex)
            paint(hex)
          }}
          fromKey
        />
      </div>
    </div>
  )
}

function TextColourPanel({
  target,
  workspaceId,
  brandId,
  p,
  b,
}: {
  target: Target
  workspaceId: string
  brandId: string
  p: P
  b: Messages['editor']['bar']
}) {
  const shown = shownTextPaint(target)
  const color = shown === 'mixed' ? shown : shown.type === 'solid' ? shown.color : undefined
  const activePaint = shown === 'mixed' ? firstTextPaint(target) : shown
  const paint = (hex: string) => colourTexts(target, hex)
  const onBrand = (token: string, hex: string) =>
    target.range ? paint(hex) : target.editor.bindSelection('color', brandRef(token))
  return (
    <ColourChoices
      editor={target.editor}
      workspaceId={workspaceId}
      brandId={brandId}
      p={p}
      b={b}
      current={color}
      activePaint={activePaint}
      paint={paint}
      onBrand={onBrand}
      picker={
        <PaintEditor
          paint={firstTextPaint(target)}
          workspaceId={workspaceId}
          brandId={brandId}
          editor={target.editor}
          p={p}
          forText
          onBrand={onBrand}
          onSet={(to) => pickTextPaint(target, to)}
        />
      }
    />
  )
}

function FillColourPanel({
  target,
  workspaceId,
  brandId,
  p,
  b,
}: {
  target: Target
  workspaceId: string
  brandId: string
  p: P
  b: Messages['editor']['bar']
}) {
  const shown = shared(
    target.props.map((pr) => {
      const fills = (pr.fills ?? []) as Paint[]
      const fill = fills[boundFillIndex(fills)]
      return fill?.type === 'solid' ? fill.color : undefined
    }),
  )
  const paint = (hex: string) =>
    set(target, (now) => {
      const fills = (now.fills ?? []) as Paint[]
      return { fills: changeFill(fills, boundFillIndex(fills), paintColour(hex), NEW_FILL) }
    })
  const pickFill = (to: (now: Paint) => Paint) =>
    set(target, (now) => {
      const fills = (now.fills ?? []) as Paint[]
      return { fills: changeFill(fills, showingFillIndex(fills), to, NEW_FILL) }
    })
  const firstFills = (target.props[0].fills ?? []) as Paint[]
  const first = firstFills[showingFillIndex(firstFills)] ?? NEW_FILL
  const onBrand = (token: string) => target.editor.bindSelection('color', brandRef(token))
  return (
    <div className="flex flex-col gap-2">
      <ColourChoices
        editor={target.editor}
        workspaceId={workspaceId}
        brandId={brandId}
        p={p}
        b={b}
        current={shown}
        activePaint={first}
        paint={paint}
        onBrand={onBrand}
        picker={
          <PaintEditor
            paint={first}
            workspaceId={workspaceId}
            brandId={brandId}
            editor={target.editor}
            p={p}
            onBrand={onBrand}
            onSet={pickFill}
          />
        }
      />
      {firstFills.length > 1 && <FillsCard target={target} workspaceId={workspaceId} brandId={brandId} p={p} b={b} />}
    </div>
  )
}
