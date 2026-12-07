'use client'

// The Typography hero section at the top of the Design tab: Font family, Size + B/I/U/S,
// Alignment + Vertical align, Line + Track, and List + Case immediately accessible with generous
// breathing room; Curve, Bounce, Box mode, Direction, and compact OpenType controls cleanly tucked
// inside one collapsible drawer.
import { CollapsibleGroup, PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, shared, type Style, type Target } from '@/components/editor/edit-panel/target.ts'
import { FONT_CHOOSER, setOpen } from '@/components/editor/edit-store.ts'
import { PANEL_BUTTON } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { BounceRows, CurveRows, LetterTurnField } from './curve-bounce.tsx'
import { anyCurved } from './curves.ts'
import { TypeFeaturesRow } from './features.tsx'
import { DirectionRow, ListAndCaseRow, TextAlignRow } from './paragraph.tsx'
import { SizeStepper } from './size-stepper.tsx'
import { PrimarySpacingRow, SpacingAdvancedRows } from './spacing.tsx'
import { TextStyles } from './text-styles.tsx'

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
export function TypographySection({ controls, target, design }: SectionProps) {
  const t = useMessages()
  const locked = factsOf(target, design).locked.length > 0
  const fontOnly = controls.length === 1 && controls[0] === 'font'
  const title = fontOnly ? t.editor.editPanel.sections.font : t.editor.editPanel.sections.typography
  const advancedCount = fontOnly ? 0 : advancedTextCount(target)

  return (
    <PanelPart id="typography-section" title={title}>
      <ViewOnlyFieldset off={locked}>
        <div className={cn('flex flex-col gap-2.5', locked && 'opacity-40')}>
          <FontField target={target} />
          {!fontOnly && (
            <>
              {(controls.includes('size') || controls.includes('text-style')) && (
                <div className="flex items-center gap-2">
                  {controls.includes('size') && <SizeStepper target={target} />}
                  {controls.includes('text-style') && <TextStyles target={target} />}
                </div>
              )}
              {controls.includes('align') && <TextAlignRow target={target} />}
              {controls.includes('spacing') && <PrimarySpacingRow target={target} />}
              {(controls.includes('list') || controls.includes('case')) && <ListAndCaseRow target={target} />}
              <CollapsibleGroup testId="more-text" label={t.editor.editPanel.textOptions} activeCount={advancedCount}>
                <div className="flex flex-col gap-3">
                  {controls.includes('spacing') && <SpacingAdvancedRows target={target} />}
                  <DirectionRow target={target} />
                  {controls.includes('curve') && (
                    <div className="flex flex-col gap-2.5 border-t border-line pt-3">
                      <span className="text-micro font-medium text-muted">
                        {t.editor.editPanel.sections.curveBounce}
                      </span>
                      <CurveRows target={target} />
                      <BounceRows target={target} />
                      <LetterTurnField target={target} />
                    </div>
                  )}
                  {controls.includes('features') && (
                    <div className="flex flex-col gap-2 border-t border-line pt-3">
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
