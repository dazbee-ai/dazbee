'use client'

// Typography spacing controls: primary Line height & Letter spacing row (always visible in
// Typography), and secondary Paragraph spacing, Max lines, and Shrink to fit inside Type settings.
import { NO_LETTER_SPACING } from '@dazbee/schema'

import { SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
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
import { FIELD_LABEL, KNOBS } from '@/components/editor/styles.ts'
import { shownSpacing, spacingIn, type SpacingUnit, typedUnit } from '@/lib/editor/letter-spacing.ts'
import { LIMITS } from '@/lib/editor/limits.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

const UNIT_MARKS: Record<SpacingUnit, string> = { px: 'px', percent: '%' }

const fitPatch = (now: Props, fit: Fit): Patch => ({
  shrinkToFit: fit,
  style: { ...(now.style as Style), fontSize: fit.max },
})

/** Primary spacing row: clearly labelled Line height and Letter spacing side-by-side. */
export function PrimarySpacingRow({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const { style, setStyle, changeStyle } = textStyle(target)
  return (
    <div className={KNOBS}>
      <div className="flex min-w-0 flex-col gap-1">
        <span className={FIELD_LABEL}>{p.lineHeight}</span>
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
          onSet={(v) => setStyle('lineHeight', v)}
          onEach={(change) => changeStyle('lineHeight', change, 0.5, 1.2, LIMITS.lineHeight)}
          onClear={() => setStyle('lineHeight', undefined)}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <span className={FIELD_LABEL}>{p.letterSpacing}</span>
        <LetterSpacingField target={target} p={p} />
      </div>
    </div>
  )
}

/** Secondary spacing & fit controls: Paragraph spacing, Max lines, Shrink to fit. */
export function SpacingAdvancedRows({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const value = (key: string) => shared(target.props.map((pr) => pr[key])) as unknown
  const shrink = value('shrinkToFit') as Fit | undefined | 'mixed'

  return (
    <div className="flex flex-col gap-2.5" data-testid="spacing-card">
      <div className={KNOBS}>
        <NumberField
          label={p.paragraphSpacingShort}
          name={p.paragraphSpacing}
          value={(shared(target.props.map((pr) => pr.paragraphSpacing)) ?? 0) as number | 'mixed'}
          min={0}
          max={LIMITS.paragraphSpacing}
          line={false}
          showFill={false}
          editor={target.editor}
          onSet={(v) => set(target, () => ({ paragraphSpacing: v }))}
          onEach={(change) =>
            set(target, (now) => ({
              paragraphSpacing: tidy(
                clamp(change((now.paragraphSpacing as number | undefined) ?? 0), 0, LIMITS.paragraphSpacing),
              ),
            }))
          }
        />
        <NumberField
          label={p.maxLinesShort}
          name={p.maxLines}
          value={value('maxLines') as number | 'mixed' | undefined}
          min={0}
          line={false}
          showFill={false}
          placeholder={p.none}
          editor={target.editor}
          onSet={(v) => set(target, () => ({ maxLines: Math.round(v) >= 1 ? Math.round(v) : undefined }))}
          onClear={() => set(target, () => ({ maxLines: undefined }))}
          onEach={(change) =>
            set(target, (now) => {
              const next = Math.round(change((now.maxLines as number | undefined) ?? 0))
              return { maxLines: next >= 1 ? next : undefined }
            })
          }
        />
      </div>

      <div className="flex flex-col gap-1.5" data-testid="text-fit-card">
        <SwitchRow
          name={p.shrinkToFit}
          on={shrink === 'mixed' ? 'mixed' : shrink !== undefined}
          onSet={(on) =>
            set(target, (now, i) => {
              if (!on) return { shrinkToFit: undefined, maxLines: undefined }
              const size = (now.style as Style).fontSize
              const id = target.ids[i]
              const metrics = id ? target.editor.textMetrics(id) : null
              const boxMode = (now.boxMode as string | undefined) ?? 'autoHeight'
              const patch: Patch = {
                shrinkToFit: { min: tidy(Math.max(1, size / 2)), max: size },
              }
              if (boxMode === 'autoWidth') {
                patch.boxMode = 'autoHeight'
                patch.sizing = { width: 'fixed', height: 'hug' }
                patch.width = Math.max(1, Math.round(metrics?.width ?? (now.width as number)))
                if (now.maxLines === undefined) patch.maxLines = metrics?.lines ?? 1
              } else if (boxMode === 'autoHeight' && now.maxLines === undefined) {
                patch.maxLines = metrics?.lines ?? 1
              }
              return patch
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
                showFill={false}
                editor={target.editor}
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
