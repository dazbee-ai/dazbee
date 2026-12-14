'use client'

// Arrange's sections in the unified inspector: QuickAlign at the top (frame align for 1 layer,
// align + distribute + Group/Box for 2+), Position (X/Y, W/H + Lock ratio, Rotate + Flip, plus
// contextual Constraints and In auto layout), and compact 1-line Order at the bottom.
import { useEffect } from 'react'

import { type ShortcutAction, SPREAD_MIN, stackEnds } from '@dazbee/editor'
import { type Constraints } from '@dazbee/schema'

import { ALIGN, DISTRIBUTE } from '@/components/editor/arrange-actions.ts'
import { HOLDER_ICONS } from '@/components/editor/box-layouts.ts'
import { Choice, PanelTitle, SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import {
  constraintPatch,
  constraintsShown,
  type Facts,
  factsOf,
  type P,
  set,
  shared,
  type Target,
} from '@/components/editor/edit-panel/target.ts'
import { useSelectionState } from '@/components/editor/editor-hooks.ts'
import { wrapWhy } from '@/components/editor/menus/layer-actions.tsx'
import { FIELD_LABEL, INSPECTOR_SECTION, SWITCH, SWITCH_ROW } from '@/components/editor/styles.ts'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { ArrowDownIcon, ArrowLineDownIcon, ArrowLineUpIcon, ArrowUpIcon, type Icon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { PanelAction } from './panel-action.tsx'
import { PlaceCard } from './place-card.tsx'

/** The four moves along the stack, in one compact bar: front, forward, backward, back. */
const MOVES = [
  { action: 'bringToFront', icon: ArrowLineUpIcon, front: true },
  { action: 'bringForward', icon: ArrowUpIcon, front: true },
  { action: 'sendBackward', icon: ArrowDownIcon, front: false },
  { action: 'sendToBack', icon: ArrowLineDownIcon, front: false },
] as const satisfies readonly { action: ShortcutAction; icon: Icon; front: boolean }[]

/** The ways to wrap several layers, side by side: Group and Box. */
const WRAPS = [
  { action: 'group', Icon: HOLDER_ICONS.group },
  { action: 'boxSelection', Icon: HOLDER_ICONS.box },
] as const

/** Each axis's constraints, in FigCraft's order. */
const ACROSS = ['left', 'right', 'leftRight', 'center', 'scale'] as const satisfies readonly Constraints['horizontal'][]
const DOWN = ['top', 'bottom', 'topBottom', 'center', 'scale'] as const satisfies readonly Constraints['vertical'][]

/**
 * Why the layers' settings are off, by the layers' facts: `lock` while they are locked; `placedWhy`,
 * for their place and lining up, while they are locked or their laid-out box places them.
 */
function offWhys({ placed, locked }: Facts, t: Messages) {
  const b = t.editor.bar
  const lock = locked.length > 0 ? b.lockedRow : null
  return { lock, placedWhy: lock ?? (placed ? format(b.placedByLayout, { keep: t.editor.props.absolute }) : null) }
}

/**
 * Top utility strip: 6-icon quick align bar (align to frame for 1 layer, align with each other for
 * 2+), distribute buttons only when 3+ layers are selected (no dead disabled spread bar), and
 * compact Group / Box action buttons for multi-select.
 */
export function QuickAlignSection({ target, design, controls }: SectionProps) {
  const t = useMessages()
  const { lock, placedWhy } = offWhys(factsOf(target, design), t)
  const frame = controls.includes('line-up-frame')
  const multi = controls.includes('line-up')
  const alignWhy = frame ? placedWhy : lock
  const canSpread = multi && target.ids.length >= SPREAD_MIN
  const showWrap = controls.includes('group') || controls.includes('boxSelection')
  const horizontal = ALIGN.slice(0, 3)
  const vertical = ALIGN.slice(3, 6)

  return (
    <section
      aria-label={t.editor.arrange.align}
      data-testid="line-up-part"
      className="flex flex-col gap-3 border-b-0 ps-4 pe-3.5 pt-4 pb-0"
    >
      <PanelTitle id="position-part-title">{t.editor.bar.placing.position}</PanelTitle>
      <div className="flex flex-col gap-1.5">
        <span className={FIELD_LABEL}>{t.editor.arrange.align}</span>
        <div dir="ltr" role="group" aria-label={t.editor.arrange.align} className="grid grid-cols-2 items-center gap-2">
          <div className="flex h-8 items-center rounded-[0.375rem] bg-field p-0.5 [&_button]:h-7">
            {horizontal.map(({ action, icon }) => (
              <PanelAction
                key={action}
                target={target}
                action={action}
                name={t.editor.shortActions[action]}
                icon={icon}
                why={alignWhy}
                bar
              />
            ))}
          </div>
          <div className="flex h-8 items-center rounded-[0.375rem] bg-field p-0.5 [&_button]:h-7">
            {vertical.map(({ action, icon }) => (
              <PanelAction
                key={action}
                target={target}
                action={action}
                name={t.editor.shortActions[action]}
                icon={icon}
                why={alignWhy}
                bar
              />
            ))}
          </div>
        </div>
        {canSpread && (
          <div className="flex h-8 items-center rounded-[0.375rem] bg-field p-0.5 [&_button]:h-7">
            {DISTRIBUTE.map(({ action, icon }) => (
              <PanelAction
                key={action}
                target={target}
                action={action}
                name={t.editor.shortActions[action]}
                icon={icon}
                why={lock}
                bar
              />
            ))}
          </div>
        )}
      </div>
      {showWrap && <WrapButtons target={target} design={design} locked={lock !== null} />}
    </section>
  )
}

/** Compact Group and Box buttons for multi-selection. */
function WrapButtons({ target, locked }: { target: Target; design: SectionProps['design']; locked: boolean }) {
  const t = useMessages()
  const wrapState = useSelectionState(target.editor, target.ids, 'wrapState')
  const why = locked ? t.editor.bar.lockedRow : wrapWhy(wrapState, t.editor)
  return (
    <div
      className="grid grid-cols-2 gap-1.5 [&_button]:h-7 [&_button]:rounded-[0.375rem] [&_button]:border-transparent [&_button]:bg-field [&_button]:hover:border-line-strong"
      data-testid="wrap-in-part"
    >
      {WRAPS.map(({ action, Icon }) => (
        <PanelAction
          key={action}
          target={target}
          action={action}
          name={t.editor.actions[action]}
          icon={Icon}
          why={why}
          tile
        />
      ))}
    </div>
  )
}

/**
 * Position: X/Y, W/H + inline Lock ratio, Rotate + Flip, plus contextual Constraints and In auto layout.
 */
export function PositionSection({ target, design, controls }: SectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const facts = factsOf(target, design)
  const { lock, placedWhy } = offWhys(facts, t)
  // A flip and Lock ratio are refused only for a layer locked against resizing, which keeps its turn, flip and ratio.
  const flipWhy = target.ids.some((id) => design.nodes[id]?.lock?.resize) ? t.editor.bar.lockedRow : null
  const constraints = constraintsShown(target, design)
  return (
    <>
      <PlaceCard
        target={target}
        design={design}
        p={p}
        why={lock}
        placedWhy={placedWhy}
        flipWhy={flipWhy}
        flips={controls.includes('flip')}
      />
      {constraints && <ConstraintsPart target={target} shown={constraints} why={lock} />}
      {facts.inFlow && <FlowPart target={target} p={p} why={lock} />}
    </>
  )
}

/** Compact single-row stack Order section at the bottom of the inspector; stays enabled on locked layers. */
export function OrderSection({ target, design }: SectionProps) {
  const t = useMessages()
  const b = t.editor.bar
  const ends = stackEnds(design, target.ids)
  return (
    <section
      aria-labelledby="order-part-title"
      className="flex items-center justify-between gap-2 border-b border-line ps-4 pe-3.5 py-3.5 last:border-b-0"
      data-testid="order-part"
    >
      <PanelTitle id="order-part-title">{b.order}</PanelTitle>
      <div className="flex h-8 shrink-0 items-center gap-0.5 rounded-[0.375rem] bg-field p-0.5 [&_button]:size-7 [&_button]:flex-none">
        {MOVES.map(({ action, icon, front }) => (
          <PanelAction
            key={action}
            target={target}
            action={action}
            name={t.editor.shortActions[action]}
            icon={icon}
            why={front ? (ends.front ? b.atFront : null) : ends.back ? b.atBack : null}
            bar
          />
        ))}
      </div>
    </section>
  )
}

/**
 * How the layers follow their parent's edges as it is resized: Across and Down.
 */
function ConstraintsPart({
  target,
  shown,
  why,
}: {
  target: Target
  shown: NonNullable<ReturnType<typeof constraintsShown>>
  why: string | null
}) {
  const t = useMessages()
  const c = t.editor.bar.placing
  const { editor } = target
  useEffect(() => {
    editor.showConstraints(true)
    return () => editor.showConstraints(false)
  }, [editor])
  return (
    <section aria-labelledby="constraints-part-title" className={INSPECTOR_SECTION} data-testid="constraints-part">
      <PanelTitle id="constraints-part-title">{c.constraints}</PanelTitle>
      <div className="grid grid-cols-2 items-center gap-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className={FIELD_LABEL}>{c.across}</span>
          <Choice
            name={c.acrossName}
            value={shown.horizontal}
            options={ACROSS}
            labels={c.horizontal}
            why={why}
            testId="constraints-horizontal"
            onSet={(horizontal) => set(target, (now) => constraintPatch(now, { horizontal }))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className={FIELD_LABEL}>{c.down}</span>
          <Choice
            name={c.downName}
            value={shown.vertical}
            options={DOWN}
            labels={c.vertical}
            why={why}
            testId="constraints-vertical"
            onSet={(vertical) => set(target, (now) => constraintPatch(now, { vertical }))}
          />
        </div>
      </div>
    </section>
  )
}

/**
 * A layer in a laid-out box: kept where it is put, out of the flow.
 */
function FlowPart({ target, p, why }: { target: Target; p: P; why: string | null }) {
  const on = shared(target.props.map((pr) => pr.absolute === true))
  return (
    <section aria-labelledby="flow-card-title" data-testid="flow-card" className={INSPECTOR_SECTION}>
      <PanelTitle id="flow-card-title">{p.inAutoLayout}</PanelTitle>
      {why ? (
        <GreyedButton why={why} role={on === 'mixed' ? 'checkbox' : 'switch'} aria-checked={on} className={SWITCH_ROW}>
          {p.absolute}
          <span aria-hidden className={SWITCH} />
        </GreyedButton>
      ) : (
        <SwitchRow
          name={p.absolute}
          on={on}
          onSet={(absolute) => set(target, () => ({ absolute: absolute ? true : undefined }))}
        />
      )}
    </section>
  )
}
