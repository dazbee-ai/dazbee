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
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { useViewOnly, ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { EyeIcon, EyeSlashIcon, MinusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, TOUCH_FIELD, TOUCH_GAP } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { alphaChange, hexOf, parseHex, typedHexChange } from '@/lib/colour.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { OpacityField } from './colour-field.tsx'
import { EyedropperButton } from './eyedropper.tsx'
import { clamp, useDraft } from './number-field.tsx'
import { kindOf, type P, type PanelProps, set, shared, type Target } from './target.ts'
import { colourTexts, firstTextPaint, pickTextPaint, shownTextPaint } from './text-paint.ts'

export const NEW_FILL: Paint = { type: 'solid', color: '#D9D9D9FF' }

/** A fill + adds over others: a see-through wash, so what was there still shows through it. */
export const FILL_ON_TOP: Paint = { type: 'solid', color: '#00000033' }

const editableFillIndex = (fills: readonly Paint[]) => {
  const shown = showingFillIndex(fills)
  return shown >= 0 ? shown : fills.length - 1
}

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
    <div className="flex flex-col gap-1.5 border-t border-line pt-2" data-testid="fill-card">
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
 * FigCraft single-pill composite paint row (`[swatch + hex | opacity]`) opening the floating
 * Solid / Gradient / Image picker beside the edit panel, with quiet trailing visibility, remove,
 * and eyedropper icon buttons outside the pill. Shared by the picked frame's Background section.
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
  hidden = false,
  onToggleVisible,
  visibleLabel,
  onClear,
  clearLabel,
  paint,
  onPaintSet,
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
  hidden?: boolean
  onToggleVisible?: (() => void) | undefined
  visibleLabel?: string
  onClear?: (() => void) | undefined
  clearLabel?: string
  paint: (hex: string) => void
  onPaintSet?: ((to: (now: Paint) => Paint) => void) | undefined
  onBrand?: (token: string, hex: string) => void
  picker: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft, typedNow] = useDraft()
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
  const plainHex = solidHex?.replace(/^#/, '') ?? ''
  const matchedKit = solidHex ? kitColors.find((c) => hexOf(c.value).toUpperCase() === solidHex) : undefined

  const label =
    current === 'mixed'
      ? p.mixed
      : shownPaint === null
        ? (emptyLabel ?? '')
        : shownPaint.type === 'solid'
          ? matchedKit
            ? kitEntryName(roles, 'color', matchedKit)
            : plainHex
          : isGradient(shownPaint)
            ? format(b.colourPanel.stopsSummary, {
                kind: p.paintShort[shownPaint.type],
                n: shownPaint.stops.length,
              })
            : p.paintShort[shownPaint.type]

  const opacityValue =
    current === 'mixed' || shownPaint === null
      ? undefined
      : Math.round((shownPaint.type === 'solid' ? alphaOf(shownPaint.color) : (shownPaint.opacity ?? 1)) * 100) / 100
  const opacityPct = opacityValue === undefined ? '' : `${Math.round(opacityValue * 100)}%`

  const canTypeHex = shownPaint?.type === 'solid' && current !== 'mixed' && !matchedKit && !isEmpty && !viewOnly
  const monoLabel = shownPaint?.type === 'solid' && !matchedKit && current !== 'mixed'

  const commitHex = (text: string) => {
    const typed = typedNow.current !== null
    setDraft(null)
    const change = typedHexChange(text)
    if (!change) return
    if (typed) rememberColour(brandId, text)
    if (onPaintSet) {
      onPaintSet((now) => (now.type === 'solid' ? { ...now, color: change(now.color) } : now))
      return
    }
    const parsed = parseHex(text)
    if (parsed) paint(hexOf(parsed))
  }

  const swatchEl =
    current === 'mixed' ? (
      <span
        aria-hidden
        className="size-4 shrink-0 rounded-[3px] border border-line"
        style={{ background: 'conic-gradient(var(--bg) 0 50%, var(--surface) 0)' }}
      />
    ) : shownPaint === null ? (
      <span aria-hidden className="checker size-4 shrink-0 rounded-[3px] shadow-[inset_0_0_0_1px_var(--line)]" />
    ) : (
      <PaintSwatch
        paint={shownPaint}
        workspaceId={workspaceId}
        brandId={brandId}
        className="size-4 shrink-0 rounded-[3px]"
      />
    )

  return (
    <div className={cn('flex min-w-0 items-center gap-1', TOUCH_GAP)}>
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) beside.measure(focus.button.current)
          setOpen(next)
        }}
      >
        <div
          className={cn(
            'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[0.375rem] border bg-field px-2.5 transition-colors duration-[var(--chrome-fast)] hover:border-line-strong focus-within:border-accent',
            TOUCH_FIELD,
            open ? 'border-accent' : 'border-transparent',
            hidden && 'opacity-50',
          )}
        >
          {canTypeHex ? (
            <>
              <Popover.Trigger asChild>
                <button
                  ref={focus.button}
                  type="button"
                  aria-label={b.colourPanel.pick}
                  data-testid="colour-pick"
                  className={cn('grid shrink-0 cursor-pointer place-items-center rounded-[3px]', FOCUS_RING)}
                >
                  {swatchEl}
                </button>
              </Popover.Trigger>
              <input
                name="colour-hex"
                dir="ltr"
                aria-label={format(p.hexOf, { name: p.fill })}
                value={draft ?? plainHex}
                spellCheck={false}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={(event) => typedNow.current !== null && commitHex(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commitHex(event.currentTarget.value)
                  event.stopPropagation()
                }}
                className="min-w-0 flex-1 bg-transparent font-sans text-caption tabular-nums text-text uppercase outline-none placeholder:text-subtle"
              />
            </>
          ) : (
            <Popover.Trigger asChild>
              <button
                ref={focus.button}
                type="button"
                aria-label={b.colourPanel.pick}
                data-testid="colour-pick"
                className={cn(
                  'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start text-caption font-medium text-text',
                  FOCUS_RING,
                )}
              >
                {swatchEl}
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-start',
                    (current === 'mixed' || isEmpty) && 'text-muted',
                    monoLabel && 'font-mono',
                  )}
                >
                  {label}
                </span>
              </button>
            </Popover.Trigger>
          )}
          {opacityValue !== undefined && (
            <>
              <span aria-hidden className="h-4 w-px shrink-0 bg-line" />
              {onPaintSet && !viewOnly ? (
                <OpacityField
                  bare
                  name={format(p.alpha, { name: p.fill })}
                  value={opacityValue}
                  editor={editor}
                  testId="colour-opacity"
                  onSet={(v) =>
                    onPaintSet((now) =>
                      now.type === 'solid'
                        ? { ...now, color: alphaChange(v)(now.color) }
                        : { ...now, opacity: tidy(v) },
                    )
                  }
                  onEach={(change) =>
                    onPaintSet((now) => {
                      if (now.type === 'solid') {
                        const cur = Math.round(alphaOf(now.color) * 100) / 100
                        return { ...now, color: alphaChange(clamp(change(cur), 0, 1))(now.color) }
                      }
                      return { ...now, opacity: tidy(clamp(change(now.opacity ?? 1), 0, 1)) }
                    })
                  }
                />
              ) : (
                <span className="w-[3rem] shrink-0 text-end font-mono text-caption text-muted tabular-nums">
                  {opacityPct}
                </span>
              )}
            </>
          )}
        </div>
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
      <div className="flex shrink-0 items-center gap-0.5">
        {onToggleVisible && !viewOnly && (
          <Tooltip label={visibleLabel ?? ''}>
            <button
              type="button"
              data-testid="paint-visible"
              aria-label={visibleLabel}
              onClick={onToggleVisible}
              className={cn(ICON_BUTTON, '[@media(hover:none)]:size-[44px]', FOCUS_RING)}
            >
              {hidden ? <EyeSlashIcon size={14} aria-hidden /> : <EyeIcon size={14} aria-hidden />}
            </button>
          </Tooltip>
        )}
        {onClear && !viewOnly && (
          <Tooltip label={clearLabel ?? ''}>
            <button
              type="button"
              data-testid="colour-clear"
              aria-label={clearLabel}
              onClick={onClear}
              className={cn(ICON_BUTTON, '[@media(hover:none)]:size-[44px]', FOCUS_RING)}
            >
              <MinusIcon size={14} aria-hidden />
            </button>
          </Tooltip>
        )}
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
  const pick = (to: (now: Paint) => Paint) => {
    pickTextPaint(target, to)
  }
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
      onPaintSet={pick}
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
          onSet={pick}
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
      const fill = fills[boundFillIndex(fills)] ?? fills[editableFillIndex(fills)]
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
      return { fills: changeFill(fills, editableFillIndex(fills), to, NEW_FILL) }
    })
  const firstFills = (target.props[0].fills ?? []) as Paint[]
  const first = firstFills[editableFillIndex(firstFills)] ?? NEW_FILL
  const hidden = first.visible === false
  const single = firstFills.length === 1
  const toggleVisible = () =>
    pickFill((now) => {
      if (now.visible !== false) return { ...now, visible: false }
      const shownPaint: Paint = { ...now }
      delete shownPaint.visible
      return shownPaint
    })
  const onBrand = (token: string) => target.editor.bindSelection('color', brandRef(token))
  return (
    <div className="flex flex-col gap-1.5">
      <ColourChoices
        editor={target.editor}
        workspaceId={workspaceId}
        brandId={brandId}
        p={p}
        b={b}
        current={shown}
        activePaint={first}
        hidden={hidden}
        onToggleVisible={single ? toggleVisible : undefined}
        visibleLabel={format(hidden ? p.showPaint : p.hidePaint, { name: p.fill })}
        onClear={single ? () => set(target, () => ({ fills: [] })) : undefined}
        clearLabel={format(p.remove, { name: p.fill, n: 1 })}
        paint={paint}
        onPaintSet={pickFill}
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
