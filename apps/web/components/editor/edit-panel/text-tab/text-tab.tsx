'use client'

// The Typography hero section: Font family selector row, 2-col Weight + Size, 2-col Line-height +
// Letter-spacing, compact Align + B/I/U/S toggle bar on bg-field, Vertical align + List + Case,
// and Curve/Bounce/Box/Direction/OpenType tucked cleanly inside one collapsible drawer.
import { useFontCatalog, weightName, weightsOf } from '@/components/brand-kit/font-catalog.ts'
import { CollapsibleGroup, PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, shared, type Style, type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { FONT_CHOOSER, setOpen } from '@/components/editor/edit-store.ts'
import { FIELD_LABEL, PANEL_BUTTON, SELECT } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { BounceRows, CurveRows, LetterTurnField } from './curve-bounce.tsx'
import { anyCurved } from './curves.ts'
import { TypeFeaturesRow } from './features.tsx'
import { DirectionRow, HorizontalAlignBar, ListBar, TextCaseRow, VerticalAlignBar } from './paragraph.tsx'
import { SizeStepper } from './size-stepper.tsx'
import { PrimarySpacingRow, SpacingAdvancedRows } from './spacing.tsx'
import { TextStyles } from './text-styles.tsx'

const STANDARD_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const

/** The text styles of the selection's texts: the selected run's while one is being edited. */
const stylesOfTexts = (target: Target) =>
  target.range ?? target.props.flatMap((pr, i) => (target.types[i] === 'text' ? [pr.style as Style] : []))

/** Counts how many non-default options are active inside the secondary text drawer. */
function advancedTextCount(target: Target): number {
  let count = 0
  const styles = stylesOfTexts(target)
  if (target.props.some((pr) => pr.direction && pr.direction !== 'auto')) count += 1
  if (target.props.some((pr) => typeof pr.paragraphSpacing === 'number' && pr.paragraphSpacing > 0)) count += 1
  if (target.props.some((pr) => typeof pr.maxLines === 'number' && pr.maxLines >= 1)) count += 1
  if (target.props.some((pr) => pr.boxMode && pr.boxMode !== 'autoHeight')) count += 1
  if (target.props.some((pr) => pr.shrinkToFit !== undefined)) count += 1
  if (anyCurved(target.props)) count += 1
  if (target.props.some((pr) => pr.bounce !== undefined)) count += 1
  if (styles.some((s) => typeof s.letterRotation === 'number' && s.letterRotation !== 0)) count += 1
  if (styles.some((s) => s.features && Object.values(s.features).some(Boolean))) count += 1
  if (styles.some((s) => typeof s.raise === 'number' && s.raise !== 0)) count += 1
  return count
}

/**
 * The Typography section: font-only for mixed selections containing text, or full everyday
 * typography + clean progressive disclosure for text selections.
 */
export function TypographySection({ controls, target, design, workspaceId, brandId }: SectionProps) {
  const t = useMessages()
  const locked = factsOf(target, design).locked.length > 0
  const fontOnly = controls.length === 1 && controls[0] === 'font'
  const title = fontOnly ? t.editor.editPanel.sections.font : t.editor.editPanel.sections.typography
  const advancedCount = fontOnly ? 0 : advancedTextCount(target)
  const hasAlign = controls.includes('align')
  const hasTextStyle = controls.includes('text-style')
  const hasList = controls.includes('list')

  return (
    <PanelPart id="typography-section" title={title}>
      <ViewOnlyFieldset off={locked}>
        <div className={cn('flex flex-col gap-2', locked && 'opacity-40')}>
          <FontField target={target} />
          {!fontOnly && (
            <>
              {controls.includes('size') && (
                <div className="grid grid-cols-2 gap-2">
                  <WeightField target={target} workspaceId={workspaceId} brandId={brandId} />
                  <SizeStepper target={target} />
                </div>
              )}
              {controls.includes('spacing') && <PrimarySpacingRow target={target} />}
              {(hasAlign || hasTextStyle) && (
                <div className={cn('grid gap-2', hasAlign && hasTextStyle ? 'grid-cols-2' : 'grid-cols-1')}>
                  {hasAlign && <HorizontalAlignBar target={target} />}
                  {hasTextStyle && <TextStyles target={target} />}
                </div>
              )}
              {(hasAlign || hasList) && (
                <div className={cn('grid gap-2', hasAlign && hasList ? 'grid-cols-2' : 'grid-cols-1')}>
                  {hasAlign && <VerticalAlignBar target={target} />}
                  {hasList && <ListBar target={target} />}
                </div>
              )}
              {controls.includes('case') && <TextCaseRow target={target} />}
              <CollapsibleGroup testId="more-text" label={t.editor.editPanel.textOptions} activeCount={advancedCount}>
                <div className="flex flex-col gap-3">
                  {controls.includes('spacing') && <SpacingAdvancedRows target={target} />}
                  <DirectionRow target={target} />
                  {controls.includes('curve') && (
                    <div className="flex flex-col gap-2.5 border-t border-line pt-3">
                      <span className={FIELD_LABEL}>{t.editor.editPanel.sections.curveBounce}</span>
                      <CurveRows target={target} />
                      <BounceRows target={target} />
                      <LetterTurnField target={target} />
                    </div>
                  )}
                  {controls.includes('features') && (
                    <div className="flex flex-col gap-2.5 border-t border-line pt-3">
                      <TypeFeaturesRow target={target} />
                    </div>
                  )}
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
