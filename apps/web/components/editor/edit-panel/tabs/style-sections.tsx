'use client'

// Style's sections, each under its title: mask, colour/fill, corners, outline, transparency, and
// effects. Every change is one undo step; locked layers show their values disabled with the reason.
import type { ReactNode } from 'react'

import { BlendMode, ContainerBlendMode, type Paint } from '@dazbee/schema'

import { ColourPanel, FILL_ON_TOP, NEW_FILL } from '@/components/editor/edit-panel/colour-panel.tsx'
import { CornerFields } from '@/components/editor/edit-panel/corner-fields.tsx'
import { EffectsSummary, openEffectsPanel } from '@/components/editor/edit-panel/effects-panel.tsx'
import { Choice, PanelPart, Segments } from '@/components/editor/edit-panel/fields.tsx'
import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import { openOutlinePanel, OutlineSummary } from '@/components/editor/edit-panel/outline-panel.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import {
  factsOf,
  kindOf,
  num,
  type P,
  type PanelProps,
  set,
  shared,
  type Target,
} from '@/components/editor/edit-panel/target.ts'
import { EFFECTS_PANEL, OUTLINE_PANEL } from '@/components/editor/edit-store.ts'
import { FIELD_LABEL, ICON_BUTTON } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import type { StyleSectionId } from './tabs.ts'

/** What each of Style's sections holds for the selection, by the section's id. */
export const STYLE_SECTION_PARTS: Record<StyleSectionId, (props: PanelProps) => ReactNode> = {
  mask: MaskSection,
  colour: ColourSection,
  corners: CornersSection,
  outline: StrokeSection,
  transparency: TransparencySection,
  effects: EffectsSection,
}

function StyleSection({
  id,
  title,
  action,
  design,
  target,
  children,
}: PanelProps & { id: StyleSectionId; title?: string; action?: ReactNode; children?: ReactNode }) {
  const t = useMessages()
  const why = factsOf(target, design).locked.length > 0 ? t.editor.bar.lockedRow : null
  return (
    <PanelPart
      id={`${id}-section`}
      title={title ?? t.editor.editPanel.sections[id]}
      note={why}
      action={why ? undefined : action}
    >
      {children && (
        <ViewOnlyFieldset off={why !== null}>
          <div className={cn('flex min-w-0 flex-col gap-3 [&>*]:border-t-0 [&>*]:pt-0', why && 'opacity-55')}>
            {children}
          </div>
        </ViewOnlyFieldset>
      )}
    </PanelPart>
  )
}

function MaskSection(props: PanelProps) {
  const p = useMessages().editor.props
  return (
    <StyleSection id="mask" {...props}>
      <MaskFields target={props.target} p={p} />
    </StyleSection>
  )
}

function ColourSection(props: PanelProps) {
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
            <PlusIcon size={15} aria-hidden />
          </button>
        )
      }
      {...props}
    >
      <ColourPanel {...props} />
    </StyleSection>
  )
}

function CornersSection(props: PanelProps) {
  const t = useMessages()
  return (
    <StyleSection id="corners" {...props}>
      <CornerFields target={props.target} p={t.editor.props} label={t.editor.editPanel.radius} />
    </StyleSection>
  )
}

function StrokeSection(props: PanelProps) {
  const p = useMessages().editor.props
  return (
    <StyleSection
      id="outline"
      action={
        <button
          type="button"
          data-opens={OUTLINE_PANEL}
          data-testid="outline-open"
          aria-label={format(p.add, { name: p.stroke })}
          title={format(p.add, { name: p.stroke })}
          onClick={() => openOutlinePanel(props.target)}
          className={ICON_BUTTON}
        >
          <PlusIcon size={15} aria-hidden />
        </button>
      }
      {...props}
    >
      <OutlineSummary {...props} />
    </StyleSection>
  )
}

function TransparencySection(props: PanelProps) {
  const p = useMessages().editor.props
  return (
    <StyleSection id="transparency" {...props}>
      <TransparencyFields target={props.target} p={p} />
    </StyleSection>
  )
}

function EffectsSection(props: PanelProps) {
  const p = useMessages().editor.props
  return (
    <StyleSection
      id="effects"
      action={
        <button
          type="button"
          data-opens={EFFECTS_PANEL}
          data-testid="effects-open"
          aria-label={format(p.add, { name: p.effects })}
          title={format(p.add, { name: p.effects })}
          onClick={() => openEffectsPanel(props.target)}
          className={ICON_BUTTON}
        >
          <PlusIcon size={15} aria-hidden />
        </button>
      }
      {...props}
    >
      <EffectsSummary {...props} />
    </StyleSection>
  )
}

/** A mask's settings: masking by its shape (where it is opaque) or by its brightness. */
function MaskFields({ target, p }: { target: Target; p: P }) {
  return (
    <div className="flex flex-col gap-1" data-testid="mask-fields">
      <span className={FIELD_LABEL}>{p.maskBy}</span>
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

/** The layers' transparency: opacity slider + %, plus blend mode selector when non-default or hovered. */
function TransparencyFields({ target, p }: { target: Target; p: P }) {
  const containers = target.types.every((type) => type === 'group' || type === 'box')
  const modes = containers ? ContainerBlendMode.options : BlendMode.options
  const blend = shared(target.props.map((pr) => pr.blendMode as string))
  const defaultBlend = containers ? 'passThrough' : 'normal'
  return (
    <div className="flex flex-col gap-2" data-testid="transparency-fields">
      <SliderField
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
      {blend !== defaultBlend && (
        <Choice
          name={p.blend}
          value={blend}
          options={modes as readonly string[]}
          labels={p.blends as Record<string, string>}
          onSet={(mode) => set(target, () => ({ blendMode: mode }))}
        />
      )}
    </div>
  )
}
