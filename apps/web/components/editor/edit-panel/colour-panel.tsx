'use client'

// The Style tab's Colour / Fill section: a clickable field row showing the active paint swatch,
// hex or kit colour name (or gradient/image summary), and opacity — opening the floating Solid /
// Gradient / Image colour picker beside the edit panel — followed by the inline Brand swatch row.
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
import { PANEL_PART, SWATCHES } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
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

/** The fills list, under its heading with +: used by a photo's Image tab. */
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
    <div className={PANEL_PART} data-testid="fill-card">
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
 * The paint summary field row opening the floating colour picker beside the edit panel, followed by
 * the inline Brand swatch row. Also shared by the picked frame's Background tab.
 */
export function ColourChoices({
  editor,
  workspaceId,
  brandId,
  p,
  b,
  current,
  activePaint,
  paint,
  onBrand,
  picker,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  p: P
  b: Messages['editor']['bar']
  current: string | 'mixed' | undefined
  activePaint?: Paint | undefined
  paint: (hex: string) => void
  onBrand?: (token: string, hex: string) => void
  picker: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  const kit = useBrandKit(workspaceId, brandId)
  const roles = useMessages().editor.brandKit.brandRoles
  const kitColors = inBrandRoleOrder('color', kit?.colors ?? [])

  const shownPaint: Paint =
    activePaint ??
    (current && current !== 'mixed' ? { type: 'solid', color: current } : { type: 'solid', color: '#1B1E1CFF' })
  const solidHex = shownPaint.type === 'solid' ? hexOf(shownPaint.color).toUpperCase() : null
  const matchedKit = solidHex ? kitColors.find((c) => hexOf(c.value).toUpperCase() === solidHex) : undefined

  const label =
    current === 'mixed'
      ? p.mixed
      : shownPaint.type === 'solid'
        ? matchedKit
          ? kitEntryName(roles, 'color', matchedKit)
          : (solidHex?.replace(/^#/, '') ?? '')
        : isGradient(shownPaint)
          ? format(b.colourPanel.stopsSummary, {
              kind: p.paintShort[shownPaint.type],
              n: shownPaint.stops.length,
            })
          : p.paintShort.image

  const opacityPct =
    current === 'mixed'
      ? ''
      : `${Math.round((shownPaint.type === 'solid' ? alphaOf(shownPaint.color) : (shownPaint.opacity ?? 1)) * 100)}%`

  const monoLabel = shownPaint.type === 'solid' && !matchedKit && current !== 'mixed'

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-1.5">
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
                'flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[0.625rem] border bg-bg px-3 text-small font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong',
                FOCUS_RING,
                open ? 'border-transparent outline-[1.5px] outline-accent' : 'border-line',
              )}
            >
              {current === 'mixed' ? (
                <span
                  aria-hidden
                  className="size-5 shrink-0 rounded-md shadow-[inset_0_0_0_1px_var(--line)]"
                  style={{ background: 'conic-gradient(var(--bg) 0 50%, var(--surface) 0)' }}
                />
              ) : (
                <PaintSwatch
                  paint={shownPaint}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  className="size-5 shrink-0"
                />
              )}
              <span
                className={cn(
                  'min-w-0 flex-1 truncate text-start',
                  current === 'mixed' && 'text-muted',
                  monoLabel && 'font-mono',
                )}
              >
                {label}
              </span>
              {opacityPct && (
                <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{opacityPct}</span>
              )}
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
              className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-bg shadow-panel')}
            >
              {focus.back}
              <ViewOnlyFieldset>{picker}</ViewOnlyFieldset>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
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

      {/* Inline Brand swatch row */}
      <div className="flex items-center gap-1.5" data-testid="brand-colours">
        <span className="w-13 shrink-0 truncate text-caption text-muted">{b.colourPanel.brand}</span>
        <div
          role="group"
          aria-label={kitColors.length > 0 ? p.brandColours : p.colours}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
        >
          {kitColors.length > 0
            ? kitColors.slice(0, 6).map((c) => {
                const hex = hexOf(c.value).toUpperCase()
                const name = kitEntryName(roles, 'color', c)
                return (
                  <button
                    key={c.token}
                    type="button"
                    aria-label={name}
                    aria-pressed={solidHex === hex}
                    title={`${name} · ${hex}`}
                    onClick={() => (onBrand ? onBrand(c.token, hex) : paint(hex))}
                    className={cn(
                      'size-6.5 shrink-0 cursor-pointer rounded-[7px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform duration-[var(--chrome-fast)] hover:scale-105',
                      FOCUS_RING,
                      solidHex === hex && 'outline-2 outline-offset-1 outline-accent',
                    )}
                    style={{ backgroundColor: hex }}
                  />
                )
              })
            : SWATCHES.slice(0, 6).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex}
                  aria-pressed={solidHex === hex}
                  title={hex}
                  onClick={() => paint(hex)}
                  className={cn(
                    'size-6.5 shrink-0 cursor-pointer rounded-[7px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform duration-[var(--chrome-fast)] hover:scale-105',
                    FOCUS_RING,
                    solidHex === hex && 'outline-2 outline-offset-1 outline-accent',
                  )}
                  style={{ backgroundColor: hex }}
                />
              ))}
        </div>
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
    <div className="flex flex-col gap-2.5">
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
