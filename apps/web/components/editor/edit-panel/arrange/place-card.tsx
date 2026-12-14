'use client'

// Position & Transform numbers for the selected layers: X & Y, W & H with inline Lock ratio button,
// optional auto-layout min/max limits, and Rotate with compact Flip H/V buttons.
import { type Axis } from '@dazbee/doc'
import { type ShortcutAction } from '@dazbee/editor'
import { ratioLocked } from '@dazbee/schema'

import { PanelTitle } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import {
  num,
  type P,
  type PanelProps,
  type Props,
  set,
  shared,
  type Target,
} from '@/components/editor/edit-panel/target.ts'
import { anyCurved } from '@/components/editor/edit-panel/text-tab/curves.ts'
import { FIELD_LABEL, INSPECTOR_GRID, INSPECTOR_SECTION } from '@/components/editor/styles.ts'
import { GreyedButton } from '@/components/ui/greyed.tsx'
import { FlipHorizontalIcon, FlipVerticalIcon, type Icon, LinkIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { offersChoice } from '@/components/ui/select.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { sizePatch, tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { hasLimits, LIMIT_KEYS, limitChoices, type LimitEnd, limitPatch, limitsApply } from './limits.ts'
import { PanelAction } from './panel-action.tsx'
import { sizingChoices, SizingMenu } from './sizing-menu.tsx'

/** Angle prefix glyph matching FigCraft's compact Rotation field. */
const ANGLE = '∠'

/** The two flips beside Rotate, each by its icon. */
const FLIPS = [
  { action: 'flipHorizontal', icon: FlipHorizontalIcon },
  { action: 'flipVertical', icon: FlipVerticalIcon },
] as const satisfies readonly { action: ShortcutAction; icon: Icon }[]

/** A layer's props with its width and height as numbers, as a size typed into Arrange reads them. */
const sizedAs = (now: Props) => ({ ...now, width: num(now, 'width'), height: num(now, 'height') })

/** Compact FigCraft 26 px Lock aspect ratio icon button in Col 3 beside W & H. */
const LOCK_BUTTON = cn(
  'grid size-7 shrink-0 cursor-pointer place-items-center rounded-[0.375rem] text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:scale-[0.97] aria-pressed:bg-accent-soft aria-pressed:text-accent-text',
  FOCUS_RING,
)

/** The layers' turn in degrees, wrapping round at 360; groups and booleans turn with what they hold. */
export function RotationField({ target, p, label, why }: { target: Target; p: P; label: string; why: string | null }) {
  return (
    <NumberField
      label={label}
      unit="°"
      name={p.rotationName}
      value={shared(target.props.map((pr) => num(pr, 'rotation') ?? 0))}
      min={Number.NEGATIVE_INFINITY}
      max={Number.POSITIVE_INFINITY}
      line={false}
      showFill={false}
      editor={target.editor}
      why={why}
      onSet={(v) => set(target, () => ({ rotation: tidy(((v % 360) + 360) % 360) }))}
      onEach={(change) =>
        set(target, (now) => ({ rotation: tidy(((change(num(now, 'rotation') ?? 0) % 360) + 360) % 360) }))
      }
    />
  )
}

/**
 * Position & Transform fields: X & Y, W & H with inline Lock ratio button, optional min/max limits,
 * and Rotate beside compact Flip H/V controls.
 */
export function PlaceCard({
  target,
  design,
  p,
  why,
  placedWhy,
  flipWhy,
  flips,
}: {
  target: Target
  design: PanelProps['design']
  p: P
  why: string | null
  placedWhy: string | null
  flipWhy: string | null
  flips: boolean
}) {
  const t = useMessages()
  const placing = t.editor.bar.placing
  const sized = target.types.every((type) => type !== 'group' && type !== 'boolean')
  const ratioOn = shared(target.props.map(ratioLocked))
  const sides = [
    { key: 'width', label: p.width, name: p.widthName },
    { key: 'height', label: p.height, name: p.heightName },
  ] as const
  const limited = sized && limitsApply(design, target.ids)
  const limitedSides = sides.filter(({ key }) => limited && hasLimits(target.props, key))
  const limitWhy = why ?? (anyCurved(target.props) ? p.notForCurved.sizing : null)
  const spots = [
    { key: 'x', label: p.x, name: p.xName },
    { key: 'y', label: p.y, name: p.yName },
  ] as const
  const allText = target.types.every((type) => type === 'text')

  return (
    <>
      <section
        aria-labelledby="position-part-title"
        className="flex flex-col gap-3 border-b border-line ps-4 pe-3.5 pt-3 pb-4"
        data-testid="layout-card"
      >
        <div className="flex flex-col gap-1.5">
          <span className={FIELD_LABEL}>{placing.position}</span>
          <div className="grid grid-cols-2 items-center gap-2">
            {spots.map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                name={f.name}
                value={shared(target.props.map((pr) => num(pr, f.key)))}
                line={false}
                showFill={false}
                editor={target.editor}
                why={placedWhy}
                onSet={(v) => set(target, () => ({ [f.key]: v }))}
                onEach={(change) => set(target, (now) => ({ [f.key]: tidy(change(num(now, f.key))) }))}
              />
            ))}
          </div>
        </div>
        {(sized || flips) && (
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{placing.rotate}</span>
            <div className="grid grid-cols-2 items-center gap-2">
              {sized ? <RotationField target={target} p={p} label={ANGLE} why={why} /> : <span aria-hidden />}
              {flips ? (
                <div
                  className="flex h-8 items-center rounded-[0.375rem] bg-field p-0.5 [&_button]:h-7"
                  data-testid="flip-buttons"
                >
                  {FLIPS.map(({ action, icon }) => (
                    <PanelAction
                      key={action}
                      target={target}
                      action={action}
                      name={t.editor.actions[action]}
                      icon={icon}
                      why={flipWhy}
                      bar
                    />
                  ))}
                </div>
              ) : (
                <span aria-hidden />
              )}
            </div>
          </div>
        )}
      </section>

      {sized && (
        <section aria-labelledby="dimensions-part-title" className={INSPECTOR_SECTION}>
          <PanelTitle id="dimensions-part-title">{p.layout}</PanelTitle>
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{t.editor.bar.frameSize}</span>
            <div className={allText ? 'grid grid-cols-2 items-center gap-2' : INSPECTOR_GRID}>
              {sides.map((f) => {
                const choices = sizingChoices(target, design, f.key)
                const limits = limited ? limitChoices(target.props, f.key) : []
                return (
                  <NumberField
                    key={f.key}
                    label={f.label}
                    name={f.name}
                    value={shared(target.props.map((pr) => num(pr, f.key)))}
                    min={0}
                    line={false}
                    showFill={false}
                    editor={target.editor}
                    why={why}
                    menu={
                      offersChoice(choices) || limits.length > 0 ? (
                        <SizingMenu
                          target={target}
                          p={p}
                          axis={f.key}
                          choices={choices}
                          limits={limits}
                          disabled={why !== null}
                        />
                      ) : undefined
                    }
                    onSet={(v) => set(target, (now) => sizePatch(sizedAs(now), f.key, v))}
                    onEach={(change) =>
                      set(target, (now) => sizePatch(sizedAs(now), f.key, tidy(clamp(change(num(now, f.key)), 0))))
                    }
                  />
                )
              })}
              {!allText &&
                (flipWhy ? (
                  <GreyedButton
                    why={flipWhy}
                    aria-label={placing.lockRatio}
                    aria-pressed={ratioOn}
                    data-testid="lock-ratio"
                    className={cn(LOCK_BUTTON, 'opacity-40')}
                  >
                    <LinkIcon size={13} aria-hidden />
                  </GreyedButton>
                ) : (
                  <Tooltip label={placing.lockRatio}>
                    <button
                      type="button"
                      aria-label={placing.lockRatio}
                      aria-pressed={ratioOn}
                      data-testid="lock-ratio"
                      onClick={() => set(target, () => ({ lockRatio: ratioOn === true ? undefined : true }))}
                      className={LOCK_BUTTON}
                    >
                      <LinkIcon size={13} aria-hidden />
                    </button>
                  </Tooltip>
                ))}
            </div>
          </div>
          {limitedSides.length > 0 && (
            <div className="grid grid-cols-2 items-center gap-2">
              {limitedSides.flatMap(({ key }) =>
                (['min', 'max'] as const).map((end) => (
                  <LimitField key={`${key}-${end}`} target={target} p={p} axis={key} end={end} why={limitWhy} />
                )),
              )}
            </div>
          )}
        </section>
      )}
    </>
  )
}

/**
 * A side's least or most size where auto layout sizes the layers.
 */
function LimitField({
  target,
  p,
  axis,
  end,
  why,
}: {
  target: Target
  p: P
  axis: Axis
  end: LimitEnd
  why: string | null
}) {
  const key = LIMIT_KEYS[axis][end]
  const value = shared(target.props.map((pr) => pr[key] as number | undefined))
  return (
    <NumberField
      label={p.limits[axis][end]}
      name={p.limitNames[axis][end]}
      value={value}
      placeholder={p.noLimit}
      min={0}
      line={false}
      showFill={false}
      editor={target.editor}
      why={why}
      onSet={(v) => set(target, (now) => limitPatch(now, axis, end, v))}
      onEach={(change) =>
        set(target, (now) =>
          limitPatch(now, axis, end, tidy(clamp(change((now[key] as number | undefined) ?? num(now, axis)), 0))),
        )
      }
      onClear={() => set(target, () => ({ [key]: undefined }))}
    />
  )
}
