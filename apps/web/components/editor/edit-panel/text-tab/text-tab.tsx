'use client'

// The Typography section: clearly grouped, scannable inline controls matching the inspector's
// micro-label rhythm (Font + Weight/Size, Line height + Letter spacing, Alignment, Style + Case)
// and an inline collapsible Paragraph & fit group for List, Para spacing, Max lines, Shrink to fit,
// and Direction — no hidden side popovers or redundant toggles.
import { frameIdOf, type VariableRef } from '@dazbee/schema'

import { useFontCatalog, weightName, weightsOf } from '@/components/brand-kit/font-catalog.ts'
import { CollapsibleGroup, PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, shared, type Style, type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { FONT_CHOOSER, setOpen } from '@/components/editor/edit-store.ts'
import { FIELD_LABEL, PANEL_BUTTON, SELECT } from '@/components/editor/styles.ts'
import {
  BoundVariableChip,
  runNodeBind,
  useBoundVariableInfo,
  VariableBindButton,
} from '@/components/editor/variants/variable-binding.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { DirectionRow, ListBar, TextAlignRow, TextCaseSegments } from './paragraph.tsx'
import { SizeStepper } from './size-stepper.tsx'
import { PrimarySpacingRow, SpacingAdvancedRows } from './spacing.tsx'
import { TextStyles } from './text-styles.tsx'

const STANDARD_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const

/** The text styles of the selection's texts: the selected run's while one is being edited. */
const stylesOfTexts = (target: Target) =>
  target.range ?? target.props.flatMap((pr, i) => (target.types[i] === 'text' ? [pr.style as Style] : []))

/** Counts how many non-default options are active inside the inline Paragraph & fit group. */
function paragraphFitActiveCount(target: Target): number {
  let count = 0
  if (target.props.some((pr) => pr.list && pr.list !== 'none')) count += 1
  if (target.props.some((pr) => pr.direction && pr.direction !== 'auto')) count += 1
  if (target.props.some((pr) => typeof pr.paragraphSpacing === 'number' && pr.paragraphSpacing > 0)) count += 1
  if (target.props.some((pr) => typeof pr.maxLines === 'number' && pr.maxLines >= 1)) count += 1
  if (target.props.some((pr) => pr.shrinkToFit !== undefined)) count += 1
  return count
}

/**
 * The Typography section: font-only for mixed selections containing text, or cleanly grouped
 * inline typography controls (Font, Spacing, Alignment, Style & Case, Paragraph & fit).
 */
export function TypographySection({ controls, target, design, workspaceId, brandId }: SectionProps) {
  const t = useMessages()
  const ep = t.editor.editPanel
  const p = t.editor.props
  const locked = factsOf(target, design).locked.length > 0
  const fontOnly = controls.length === 1 && controls[0] === 'font'
  const title = fontOnly ? ep.sections.font : ep.sections.typography
  const paragraphCount = fontOnly ? 0 : paragraphFitActiveCount(target)
  const hasTextStyle = controls.includes('text-style')
  const hasCase = controls.includes('case')
  const hasList = controls.includes('list')
  const firstId = target.ids[0]
  const frameId = firstId ? frameIdOf(design, firstId) : undefined
  const textRefShared = shared(target.ids.map((id) => design.nodes[id]?.bindings?.text))
  const textRef = textRefShared && textRefShared !== 'mixed' ? (textRefShared as VariableRef) : undefined
  const textInfo = useBoundVariableInfo({ workspaceId, brandId, design, ref: textRef, frameId })

  return (
    <PanelPart
      id="typography-section"
      title={title}
      action={
        !fontOnly && !locked ? (
          <VariableBindButton
            design={design}
            workspaceId={workspaceId}
            brandId={brandId}
            type="text"
            currentRef={textRef}
            label={t.editor.variantsUi.bindText}
            onSelect={(ref, val) =>
              runNodeBind(target.editor, target.ids, 'text', ref, typeof val === 'string' ? val : undefined)
            }
          />
        ) : undefined
      }
    >
      <ViewOnlyFieldset off={locked}>
        <div className={cn('flex flex-col gap-3', locked && 'opacity-40')}>
          {textRef && textInfo && (
            <BoundVariableChip
              name={textInfo.name}
              type="text"
              subtitle={textInfo.isFrameOverride ? t.editor.variantsUi.frameOverride : undefined}
              textValue={typeof textInfo.resolvedValue === 'string' ? textInfo.resolvedValue : ''}
              isFrameOverride={textInfo.isFrameOverride}
              onOverrideText={
                textInfo.variantId && textInfo.variableId && frameId
                  ? (next) =>
                      target.editor.session.run('variants.setOverride', {
                        variantId: textInfo.variantId as string,
                        frameId,
                        variableId: textInfo.variableId as string,
                        value: next,
                      })
                  : undefined
              }
              onResetOverride={
                textInfo.isFrameOverride && textInfo.variantId && textInfo.variableId && frameId
                  ? () =>
                      target.editor.session.run('variants.resetOverride', {
                        variantId: textInfo.variantId as string,
                        frameId,
                        variableId: textInfo.variableId as string,
                      })
                  : undefined
              }
              onUnbind={() => runNodeBind(target.editor, target.ids, 'text', null)}
            />
          )}

          <div className="flex flex-col gap-2">
            <FontField target={target} />
            {!fontOnly && controls.includes('size') && (
              <div className="grid grid-cols-2 gap-2">
                <WeightField target={target} workspaceId={workspaceId} brandId={brandId} />
                <SizeStepper target={target} />
              </div>
            )}
          </div>

          {!fontOnly && (
            <>
              {controls.includes('spacing') && <PrimarySpacingRow target={target} />}

              {controls.includes('align') && (
                <div className="flex flex-col gap-1">
                  <span className={FIELD_LABEL}>{t.editor.bar.alignRows.align}</span>
                  <TextAlignRow target={target} />
                </div>
              )}

              {(hasTextStyle || hasCase) && (
                <div
                  className={cn(
                    'grid gap-2 [&>*]:min-w-0',
                    hasTextStyle && hasCase ? 'grid-cols-[minmax(0,3fr)_minmax(0,4fr)]' : 'grid-cols-1',
                  )}
                >
                  {hasTextStyle && (
                    <div className="flex flex-col gap-1">
                      <span className={FIELD_LABEL}>{ep.textDecoration}</span>
                      <TextStyles target={target} excludeBold />
                    </div>
                  )}
                  {hasCase && (
                    <div className="flex flex-col gap-1">
                      <span className={FIELD_LABEL}>{p.textCase}</span>
                      <TextCaseSegments target={target} />
                    </div>
                  )}
                </div>
              )}

              <CollapsibleGroup testId="more-text" label={ep.paragraphFit} activeCount={paragraphCount}>
                <div className="flex flex-col gap-2.5">
                  {hasList && (
                    <div className="flex flex-col gap-1">
                      <span className={FIELD_LABEL}>{p.list}</span>
                      <ListBar target={target} />
                    </div>
                  )}
                  {controls.includes('spacing') && <SpacingAdvancedRows target={target} />}
                  <DirectionRow target={target} />
                </div>
              </CollapsibleGroup>
            </>
          )}
        </div>
      </ViewOnlyFieldset>
    </PanelPart>
  )
}

/** Font weight selector paired beside Size on the 2-column Typography row. */
function WeightField({ target, workspaceId, brandId }: { target: Target; workspaceId: string; brandId: string }) {
  const t = useMessages()
  const { catalog } = useFontCatalog(workspaceId, brandId)
  const { style, setStyle } = textStyle(target)
  const family = shared(stylesOfTexts(target).map((s) => s.fontFamily))
  const weight = style('fontWeight') as number | 'mixed' | undefined
  const known = typeof family === 'string' && family !== 'mixed' ? catalog.find((f) => f.family === family) : undefined
  const familyWeights = weightsOf(known)
  const baseWeights = familyWeights.length > 0 ? familyWeights : STANDARD_WEIGHTS
  const weightChoices =
    typeof weight === 'number' ? [...new Set([...baseWeights, weight])].sort((a, b) => a - b) : [...baseWeights]
  const labelName = typeof family === 'string' && family !== 'mixed' ? family : t.editor.editPanel.sections.font

  return (
    <Select
      name="font-weight"
      label={format(t.editor.brandKit.textStyleWeight, { name: labelName })}
      testId="font-weight"
      value={typeof weight === 'number' ? String(weight) : ''}
      placeholder={t.editor.props.mixed}
      options={weightChoices.map((w) => ({
        value: String(w),
        label: weightName(t.editor.fonts.weights, w),
      }))}
      onChange={(next) => {
        const w = Number(next)
        if (typeof family === 'string' && family !== 'mixed') void target.editor.setFont(family, w)
        else setStyle('fontWeight', w)
      }}
      className={SELECT}
    />
  )
}

/**
 * The font field: the texts' family, or Mixed where they differ, opening the font chooser in the
 * edit panel's place, whose back arrow returns here.
 */
function FontField({ target }: { target: Target }) {
  const t = useMessages()
  const family = shared(stylesOfTexts(target).map((style) => style.fontFamily))
  const name = family === 'mixed' ? t.editor.fonts.mixed : family
  return (
    <button
      type="button"
      data-opens={FONT_CHOOSER}
      data-testid="font-field"
      aria-label={format(t.editor.editPanel.fontIs, { font: name })}
      onClick={() => setOpen(FONT_CHOOSER)}
      className={cn(PANEL_BUTTON, 'w-full justify-between')}
    >
      <span className="truncate">{name}</span>
      <CaretRightIcon size={13} aria-hidden className="shrink-0 text-subtle rtl:-scale-x-100" />
    </button>
  )
}
