'use client'

// The Text tab's Spacing section: a 2×2 grid of labelled numeric fields (Line height, Letter
// spacing, Paragraph spacing, Max lines), the Box mode pill bar (Auto width / Auto height / Fixed),
// and the Shrink to fit toggle with min/max bounds when enabled.
import { boxModeSizing } from '@dazbee/doc'
import { NO_LETTER_SPACING } from '@dazbee/schema'

import { PanelPart, Segments, SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import {
  type Fit,
  type P,
  type Patch,
  type Props,
  set,
  shared,
  type Style,
  type Target,
  textStyle,
} from '@/components/editor/edit-panel/target.ts'
import { KNOBS } from '@/components/editor/styles.ts'
import { shownSpacing, spacingIn, type SpacingUnit, typedUnit } from '@/lib/editor/letter-spacing.ts'
import { LIMITS } from '@/lib/editor/limits.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { NotForCurved } from './curve-bounce.tsx'
import { anyCurved } from './curves.ts'

const BOX_MODES = ['autoWidth', 'autoHeight', 'fixed'] as const
type BoxMode = (typeof BOX_MODES)[number]

const UNIT_MARKS: Record<SpacingUnit, string> = { px: 'px', percent: '%' }

const fitPatch = (now: Props, fit: Fit): Patch => ({
  shrinkToFit: fit,
  style: { ...(now.style as Style), fontSize: fit.max },
})

export function SpacingParts({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const { style, setStyle, changeStyle } = textStyle(target)
  const value = (key: string) => shared(target.props.map((pr) => pr[key])) as unknown
  const mode = (shared(target.props.map((pr) => pr.boxMode)) ?? 'autoHeight') as BoxMode | 'mixed'
  const shrink = value('shrinkToFit') as Fit | undefined | 'mixed'
  const curved = anyCurved(target.props)

  return (
    <PanelPart id="spacing-card" title={p.spacing}>
      <div className="flex flex-col gap-2.5">
        {/* 2×2 spacing grid */}
        <div className="grid grid-cols-2 gap-2">
          <FieldCell label={p.lineHeight}>
            <NumberField
              label=""
              name={p.lineHeight}
              value={style('lineHeight') as number | 'mixed' | undefined}
              step={0.05}
              min={0.5}
              max={LIMITS.lineHeight}
              line={false}
              showFill={false}
              placeholder={p.lineHeightAuto}
              editor={target.editor}
              className="h-8 bg-bg"
              onSet={(v) => setStyle('lineHeight', v)}
              onEach={(change) => changeStyle('lineHeight', change, 0.5, 1.2, LIMITS.lineHeight)}
              onClear={() => setStyle('lineHeight', undefined)}
            />
          </FieldCell>
          <FieldCell label={p.letterSpacing}>
            <LetterSpacingField target={target} p={p} />
          </FieldCell>
          <FieldCell label={p.paragraphSpacing}>
            <NumberField
              label=""
              name={p.paragraphSpacing}
              value={(shared(target.props.map((pr) => pr.paragraphSpacing)) ?? 0) as number | 'mixed'}
              min={0}
              max={LIMITS.paragraphSpacing}
              line={false}
              showFill={false}
              editor={target.editor}
              className="h-8 bg-bg"
              onSet={(v) => set(target, () => ({ paragraphSpacing: v }))}
              onEach={(change) =>
                set(target, (now) => ({
                  paragraphSpacing: tidy(
                    clamp(change((now.paragraphSpacing as number | undefined) ?? 0), 0, LIMITS.paragraphSpacing),
                  ),
                }))
              }
            />
          </FieldCell>
          <FieldCell label={p.maxLines}>
            <NumberField
              label=""
              name={p.maxLines}
              value={value('maxLines') as number | 'mixed' | undefined}
              min={0}
              line={false}
              showFill={false}
              placeholder={p.none}
              editor={target.editor}
              className="h-8 bg-bg"
              onSet={(v) => set(target, () => ({ maxLines: Math.round(v) >= 1 ? Math.round(v) : undefined }))}
              onClear={() => set(target, () => ({ maxLines: undefined }))}
              onEach={(change) =>
                set(target, (now) => {
                  const next = Math.round(change((now.maxLines as number | undefined) ?? 0))
                  return { maxLines: next >= 1 ? next : undefined }
                })
              }
            />
          </FieldCell>
        </div>

        {/* Box mode inline pill row */}
        <NotForCurved curved={curved}>
          <div className="flex items-center gap-2" data-testid="text-box-card">
            <span className="w-12 shrink-0 text-caption text-muted">{p.boxMode}</span>
            <div className="min-w-0 flex-1 [&_[role=radiogroup]]:rounded-full [&_[role=radio]]:h-7 [&_[role=radio]]:rounded-full [&_[role=radio]]:text-micro">
              <Segments
                name={p.boxMode}
                value={mode}
                options={BOX_MODES}
                labels={p.boxModes}
                onSet={(to) => target.editor.setSizing(target.ids, boxModeSizing(to))}
              />
            </div>
          </div>
        </NotForCurved>

        {/* Shrink to fit */}
        <NotForCurved curved={curved}>
          <div className="flex flex-col gap-2" data-testid="text-fit-card">
            <SwitchRow
              name={p.shrinkToFit}
              on={shrink === 'mixed' ? 'mixed' : shrink !== undefined}
              onSet={(on) =>
                set(target, (now) => {
                  const size = (now.style as Style).fontSize
                  return { shrinkToFit: on ? { min: tidy(Math.max(1, size / 2)), max: size } : undefined }
                })
              }
            />
            {shrink !== undefined && shrink !== 'mixed' && (
              <div className={KNOBS}>
                {(['min', 'max'] as const).map((end) => (
                  <NumberField
                    key={end}
                    label={p.shrinkShort[end]}
                    name={p.shrinkSize[end]}
                    value={shrink[end]}
                    min={1}
                    max={LIMITS.fontSize}
                    line={false}
                    editor={target.editor}
                    className="h-8 bg-bg"
                    onSet={(v) =>
                      set(target, (now) => {
                        const was = now.shrinkToFit as Fit | undefined
                        if (!was) return null
                        const next = { ...was, [end]: v }
                        return fitPatch(
                          now,
                          end === 'min'
                            ? { min: Math.min(next.min, next.max), max: next.max }
                            : { min: next.min, max: Math.max(next.min, next.max) },
                        )
                      })
                    }
                    onEach={(change) =>
                      set(target, (now) => {
                        const was = now.shrinkToFit as Fit | undefined
                        if (!was) return null
                        const v = tidy(Math.max(1, change(was[end])))
                        return fitPatch(
                          now,
                          end === 'min'
                            ? { min: Math.min(v, was.max), max: was.max }
                            : { min: was.min, max: Math.max(v, was.min) },
                        )
                      })
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </NotForCurved>

        {curved && <p className="text-caption font-medium text-muted">{p.notForCurved.box}</p>}
      </div>
    </PanelPart>
  )
}

function FieldCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-micro text-muted">{label}</span>
      {children}
    </div>
  )
}

function LetterSpacingField({ target, p }: { target: Target; p: P }) {
  const { styles, eachStyle } = textStyle(target)
  const shown = shownSpacing(styles)
  const unit = shown.unit === 'mixed' ? null : shown.unit
  const each = (change: (now: number) => number, to?: SpacingUnit) =>
    eachStyle('letterSpacing', (style) => {
      const was = style.letterSpacing ?? NO_LETTER_SPACING
      const own = spacingIn(was, to ?? was.unit, style.fontSize)
      return { unit: own.unit, value: tidy(clamp(change(own.value), -LIMITS.letterSpacing, LIMITS.letterSpacing)) }
    })
  return (
    <NumberField
      label=""
      name={p.letterSpacing}
      value={shown.value}
      unit={unit ? UNIT_MARKS[unit] : ''}
      step={0.1}
      min={-LIMITS.letterSpacing}
      max={LIMITS.letterSpacing}
      line={false}
      showFill={false}
      editor={target.editor}
      className="h-8 bg-bg"
      onSet={(v) => each(() => v)}
      onEach={(change) => each(change)}
      onTyped={(text, edit) => {
        const to = typedUnit(text)
        if (to === null || to === unit) return false
        each('set' in edit ? () => edit.set : edit.each, to)
        return true
      }}
    />
  )
}
