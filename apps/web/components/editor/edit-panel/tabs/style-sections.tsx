'use client'

// Visual style sections in the unified inspector: Mask, Fill/Colour, Appearance (Opacity + always-
// accessible Blend mode + Corners in one home), inline Outline, and inline Effects.
import type { ReactNode } from 'react'

import { BlendMode, ContainerBlendMode, type Paint } from '@dazbee/schema'

import { ColourPanel, FILL_ON_TOP, NEW_FILL } from '@/components/editor/edit-panel/colour-panel.tsx'
import { CornerFields } from '@/components/editor/edit-panel/corner-fields.tsx'
import { addDefaultEffect, InlineEffects } from '@/components/editor/edit-panel/effects-panel.tsx'
import { PanelPart, Segments } from '@/components/editor/edit-panel/fields.tsx'
import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import { addOutline, hasOutline, InlineOutline } from '@/components/editor/edit-panel/outline-panel.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { factsOf, kindOf, num, type P, set, shared, type Target } from '@/components/editor/edit-panel/target.ts'
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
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
  design,
  target,
  children,
}: SectionProps & { id: StyleSectionId; title?: string; action?: ReactNode; children?: ReactNode }) {
  const t = useMessages()
  const locked = factsOf(target, design).locked.length > 0
  return (
    <PanelPart
      id={`${id}-section`}
      title={title ?? t.editor.editPanel.sections[id]}
      action={locked ? undefined : action}
    >
      {children && (
        <ViewOnlyFieldset off={locked}>
          <div className={cn('flex min-w-0 flex-col gap-2.5', locked && 'opacity-40')}>{children}</div>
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
  const addFill = () =>
    set(props.target, (now) => {
      const fills = (now.fills ?? []) as Paint[]
      return { fills: [...fills, fills.length > 0 ? FILL_ON_TOP : NEW_FILL] }
    })
  return (
    <StyleSection
      id="colour"
      title={isText ? t.editPanel.sections.colour : t.props.fill}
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
      <ColourPanel {...props} />
    </StyleSection>
  )
}

/**
 * Unified Appearance section: always-accessible Blend mode selector in the header, Opacity slider,
 * and Corners right below when the selection supports per-corner radii.
 */
function AppearanceSection(props: SectionProps) {
  const t = useMessages().editor
  const p = t.props
  const { target, controls } = props
  const containers = target.types.every((type) => type === 'group' || type === 'box')
  const modes = containers ? ContainerBlendMode.options : BlendMode.options
  const blend = shared(target.props.map((pr) => pr.blendMode as string))
  const showCorners = controls.includes('corners')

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
          className="h-7 max-w-[7.5rem] rounded-md border border-line bg-bg px-2 text-micro font-medium text-text shadow-none hover:border-line-strong"
        />
      }
      {...props}
    >
      <div className="flex flex-col gap-2.5" data-testid="transparency-fields">
        <SliderField
          label={p.opacity}
          name={p.opacity}
          value={shared(target.props.map((pr) => num(pr, 'opacity') ?? 1))}
          scale={100}
          min={0}
          max={1}
          unit="%"
          editor={target.editor}
          onSet={(v) => set(target, () => ({ opacity: tidy(v) }))}
          onEach={(change) => set(target, (now) => ({ opacity: tidy(clamp(change(num(now, 'opacity') ?? 1), 0, 1)) }))}
        />
        {showCorners && <CornerFields target={target} p={p} label={t.editPanel.radius} />}
      </div>
    </StyleSection>
  )
}

function StrokeSection(props: SectionProps) {
  const p = useMessages().editor.props
  const isText = kindOf(props.target) === 'text'
  const active = hasOutline(props.target)
  const canAdd = !isText || !active
  return (
    <StyleSection
      id="outline"
      action={
        canAdd && (
          <button
            type="button"
            data-testid="outline-open"
            aria-label={format(p.add, { name: p.stroke })}
            title={format(p.add, { name: p.stroke })}
            onClick={() => addOutline(props.target)}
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
  return (
    <StyleSection
      id="effects"
      action={
        <button
          type="button"
          data-testid="effects-open"
          aria-label={format(p.add, { name: p.effects })}
          title={format(p.add, { name: p.effects })}
          onClick={() => addDefaultEffect(props.target)}
          className={ICON_BUTTON}
        >
          <PlusIcon size={14} aria-hidden />
        </button>
      }
      {...props}
    >
      <InlineEffects {...props} />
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
