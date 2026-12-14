'use client'

// Visual style sections in the unified inspector: Mask, Fill/Colour, Appearance (Opacity + always-
// accessible Blend mode + Corners in one home), inline Outline, and inline Effects.
import type { ReactNode } from 'react'

import { BlendMode, ContainerBlendMode, type Paint } from '@dazbee/schema'

import { ColourPanel, FILL_ON_TOP, NEW_FILL } from '@/components/editor/edit-panel/colour-panel.tsx'
import { CornerFields } from '@/components/editor/edit-panel/corner-fields.tsx'
import { addDefaultEffect, hasEffects, InlineEffects } from '@/components/editor/edit-panel/effects-panel.tsx'
import { PanelPart, Segments } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { addOutline, hasOutline, InlineOutline } from '@/components/editor/edit-panel/outline-panel.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { factsOf, kindOf, num, type P, set, shared, type Target } from '@/components/editor/edit-panel/target.ts'
import { FIELD_LABEL, ICON_BUTTON } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CircleIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import type { SectionProps, StyleSectionId } from './tabs.ts'

/** What each visual style section holds for the selection, by the section's id. */
export const STYLE_SECTION_PARTS: Record<StyleSectionId, (props: SectionProps) => ReactNode> = {
  mask: MaskSection,
  colour: ColourSection,
  appearance: AppearanceSection,
  outline: StrokeSection,
  effects: EffectsSection,
}

function StyleSection({
  id,
  title,
  action,
  muted,
  onHeaderClick,
  design,
  target,
  children,
}: SectionProps & {
  id: StyleSectionId
  title?: string
  action?: ReactNode
  muted?: boolean
  onHeaderClick?: (() => void) | undefined
  children?: ReactNode
}) {
  const t = useMessages()
  const locked = factsOf(target, design).locked.length > 0
  return (
    <PanelPart
      id={`${id}-section`}
      title={title ?? t.editor.editPanel.sections[id]}
      action={locked ? undefined : action}
      muted={muted ?? false}
      onHeaderClick={locked ? undefined : onHeaderClick}
    >
      {children && (
        <ViewOnlyFieldset off={locked}>
          <div className={cn('flex min-w-0 flex-col gap-2', locked && 'opacity-40')}>{children}</div>
        </ViewOnlyFieldset>
      )}
    </PanelPart>
  )
}

function MaskSection(props: SectionProps) {
  const p = useMessages().editor.props
  return (
    <StyleSection id="mask" {...props}>
      <MaskFields target={props.target} p={p} />
    </StyleSection>
  )
}

function ColourSection(props: SectionProps) {
  const t = useMessages().editor
  const isText = kindOf(props.target) === 'text'
  const hasFills = isText || props.target.props.some((pr) => ((pr.fills ?? []) as Paint[]).length > 0)
  const addFill = () =>
    set(props.target, (now) => {
      const fills = (now.fills ?? []) as Paint[]
      return { fills: [...fills, fills.length > 0 ? FILL_ON_TOP : NEW_FILL] }
    })
  return (
    <StyleSection
      id="colour"
      title={isText ? t.editPanel.sections.colour : t.props.fill}
      muted={!hasFills}
      onHeaderClick={!hasFills ? addFill : undefined}
      action={
        !isText && (
          <button
            type="button"
            aria-label={format(t.props.add, { name: t.props.fill })}
            title={format(t.props.add, { name: t.props.fill })}
            onClick={addFill}
            className={ICON_BUTTON}
          >
            <PlusIcon size={14} aria-hidden />
          </button>
        )
      }
      {...props}
    >
      {hasFills ? <ColourPanel {...props} /> : undefined}
    </StyleSection>
  )
}

/**
 * Unified Appearance section: always-accessible Blend mode selector in the header, compact
 * 2-column Opacity + Corner radius when corners are collapsed, or full Opacity slider when
 * corners are absent or expanded to 4 individual corners.
 */
function AppearanceSection(props: SectionProps) {
  const t = useMessages().editor
  const p = t.props
  const { target, controls } = props
  const containers = target.types.every((type) => type === 'group' || type === 'box')
  const modes = containers ? ContainerBlendMode.options : BlendMode.options
  const blend = shared(target.props.map((pr) => pr.blendMode as string))
  const opacity = shared(target.props.map((pr) => num(pr, 'opacity') ?? 1))
  const setOpacity = (v: number) => set(target, () => ({ opacity: tidy(v) }))
  const eachOpacity = (change: (now: number) => number) =>
    set(target, (now) => ({ opacity: tidy(clamp(change(num(now, 'opacity') ?? 1), 0, 1)) }))
  const showCorners = controls.includes('corners')

  const opacitySlider = (
    <SliderField
      label={p.opacity}
      name={p.opacity}
      value={opacity}
      scale={100}
      min={0}
      max={1}
      unit="%"
      editor={target.editor}
      onSet={setOpacity}
      onEach={eachOpacity}
    />
  )

  return (
    <StyleSection
      id="appearance"
      action={
        <Select
          name={p.blend}
          label={p.blend}
          value={blend === 'mixed' ? '' : (blend ?? '')}
          placeholder={p.mixed}
          options={modes.map((m) => ({ value: m, label: p.blends[m] ?? m }))}
          onChange={(mode) => set(target, () => ({ blendMode: mode }))}
          className="h-6 max-w-[6.5rem] rounded-[0.375rem] border border-transparent bg-transparent px-1.5 text-micro font-medium text-muted shadow-none hover:bg-field hover:text-text"
        />
      }
      {...props}
    >
      <div className="flex flex-col gap-1.5" data-testid="transparency-fields">
        {showCorners ? (
          <CornerFields
            target={target}
            p={p}
            label={t.editPanel.radius}
            leadingLabel={p.opacity}
            leading={
              <NumberField
                label={<CircleIcon size={12} aria-hidden />}
                name={p.opacity}
                value={opacity}
                scale={100}
                min={0}
                max={1}
                unit="%"
                line={false}
                showFill={false}
                editor={target.editor}
                onSet={setOpacity}
                onEach={eachOpacity}
              />
            }
            leadingExpanded={opacitySlider}
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{p.opacity}</span>
            <div className="grid grid-cols-2 items-center gap-2">
              <NumberField
                label={<CircleIcon size={12} aria-hidden />}
                name={p.opacity}
                value={opacity}
                scale={100}
                min={0}
                max={1}
                unit="%"
                line={false}
                showFill={false}
                editor={target.editor}
                onSet={setOpacity}
                onEach={eachOpacity}
              />
            </div>
          </div>
        )}
      </div>
    </StyleSection>
  )
}

function StrokeSection(props: SectionProps) {
  const p = useMessages().editor.props
  const isText = kindOf(props.target) === 'text'
  const active = hasOutline(props.target)
  const canAdd = !isText || !active
  const add = () => addOutline(props.target)
  return (
    <StyleSection
      id="outline"
      muted={!active}
      onHeaderClick={!active ? add : undefined}
      action={
        canAdd && (
          <button
            type="button"
            data-testid="outline-open"
            aria-label={format(p.add, { name: p.stroke })}
            title={format(p.add, { name: p.stroke })}
            onClick={add}
            className={ICON_BUTTON}
          >
            <PlusIcon size={14} aria-hidden />
          </button>
        )
      }
      {...props}
    >
      {active ? <InlineOutline {...props} /> : undefined}
    </StyleSection>
  )
}

function EffectsSection(props: SectionProps) {
  const p = useMessages().editor.props
  const active = hasEffects(props.target)
  const add = () => addDefaultEffect(props.target)
  return (
    <StyleSection
      id="effects"
      muted={!active}
      onHeaderClick={!active ? add : undefined}
      action={
        <button
          type="button"
          data-testid="effects-open"
          aria-label={format(p.add, { name: p.effects })}
          title={format(p.add, { name: p.effects })}
          onClick={add}
          className={ICON_BUTTON}
        >
          <PlusIcon size={14} aria-hidden />
        </button>
      }
      {...props}
    >
      {active ? <InlineEffects {...props} /> : undefined}
    </StyleSection>
  )
}

/** A mask's settings: masking by its shape (where it is opaque) or by its brightness. */
function MaskFields({ target, p }: { target: Target; p: P }) {
  return (
    <div data-testid="mask-fields">
      <Segments
        name={p.maskBy}
        value={shared(target.props.map((pr) => pr.mask as 'alpha' | 'luminance'))}
        options={['alpha', 'luminance'] as const}
        labels={p.maskTypes}
        onSet={(mask) => target.editor.session.run('node.mask', { ids: target.ids, mask })}
      />
    </div>
  )
}
