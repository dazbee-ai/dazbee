'use client'

// A colour field, its swatch, eyedropper, hex and opacity, and an opacity field on its own.
import { useRef } from 'react'

import type { Editor } from '@dazbee/editor'
import { alphaOf } from '@dazbee/schema'

import { rememberColour } from '@/components/editor/paint/recent-swatches.tsx'
import { FACE_SIZE } from '@/components/editor/styles.ts'
import { TOUCH_FIELD, TOUCH_GAP } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { alphaChange, hexChange, hexOf, typedHexChange } from '@/lib/colour.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { EyedropperButton } from './eyedropper.tsx'
import { clamp, NumberField, useDraft } from './number-field.tsx'

/**
 * A colour: a swatch that opens the system picker and an eyedropper that picks from the design
 * (unless `swatch` is off, where a swatch beside it does more and the editor it opens has both), the
 * hex, and its opacity as a percentage, a number field. A change gives `onSet` the
 * colour to build from the one the document holds then, so a hex and an opacity committed one after
 * the other each keep the other's change, and an opacity stepped or dragged across layers whose
 * colours differ moves each from its own. With `editor`, a drag of the opacity is one undo step.
 * A colour picked, a hex typed and committed, and the system picker's last colour once the focus
 * leaves it go first in `brandId`'s recent colours; a hex left as it was and an opacity don't.
 */
export function ColorField({
  name,
  value,
  swatch = true,
  editor,
  brandId,
  onSet,
}: {
  name: string
  value: string | 'mixed' | undefined
  swatch?: boolean
  editor?: Editor | undefined
  brandId: string
  onSet: (to: (now: string | undefined) => string) => void
}) {
  const t = useMessages()
  const p = t.editor.props
  const hex = value && value !== 'mixed' ? hexOf(value).toUpperCase() : ''
  /** An opacity in whole percents, as the field shows it. */
  const percents = (color: string) => Math.round(alphaOf(color) * 100) / 100
  const opacity = value === 'mixed' ? 'mixed' : value ? percents(value) : undefined
  const [draft, setDraft, typedNow] = useDraft()
  const commitHex = (text: string) => {
    const typed = typedNow.current !== null
    setDraft(null)
    const change = typedHexChange(text)
    if (!change) return
    // The list keeps the #RRGGBB; an 8-digit hex sets the opacity too, in the same step.
    if (typed) rememberColour(brandId, text)
    if (!value || value === 'mixed' || change(value) !== value) onSet(change)
  }
  // The system picker writes as it moves (React's change is the input event); the colour it last
  // wrote is kept once, when the focus leaves its field, as when and whether its native change event
  // comes differs by platform. The field may show the document's colour a frame late meanwhile, so
  // it is not read from the field.
  const moved = useRef<string | null>(null)
  return (
    // Single-pill composite row: [swatch + hex | opacity], with eyedropper outside.
    <div className={cn('flex min-w-0 flex-1 items-center gap-1', TOUCH_GAP)}>
      <div
        className={cn(
          'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[0.375rem] border border-transparent bg-field px-2.5 transition-colors duration-[var(--chrome-fast)] hover:border-line-strong focus-within:border-accent',
          TOUCH_FIELD,
        )}
      >
        {swatch && (
          <label className="grid shrink-0 cursor-pointer place-items-center">
            <input
              name="colour"
              type="color"
              aria-label={format(p.colourOf, { name })}
              value={hex || '#000000'}
              onChange={(event) => {
                moved.current = event.target.value.toUpperCase()
                onSet(hexChange(moved.current))
              }}
              onBlur={() => {
                if (moved.current) rememberColour(brandId, moved.current)
                moved.current = null
              }}
              className={cn(FACE_SIZE, 'size-4 cursor-pointer rounded-[3px] border border-line bg-transparent p-0')}
            />
          </label>
        )}
        {/* A hex reads left to right in every language, with its # first. */}
        <input
          name="colour-hex"
          dir="ltr"
          aria-label={format(p.hexOf, { name })}
          value={draft ?? hex}
          placeholder={value === 'mixed' ? p.mixed : ''}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => typedNow.current !== null && commitHex(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitHex(event.currentTarget.value)
            event.stopPropagation()
          }}
          className="min-w-0 flex-1 bg-transparent font-sans text-caption tabular-nums text-text uppercase outline-none placeholder:text-subtle"
        />
        <span aria-hidden className="h-4 w-px shrink-0 bg-line" />
        <OpacityField
          name={format(p.alpha, { name })}
          value={opacity}
          editor={editor}
          testId="colour-opacity"
          bare
          onSet={(to) => opacity !== undefined && onSet(alphaChange(to))}
          onEach={(change) =>
            opacity !== undefined && onSet((now) => alphaChange(clamp(change(percents(now || '#000000')), 0, 1))(now))
          }
        />
      </div>
      {/* A colour picked writes as its hex typed would, keeping the opacity. */}
      {swatch && editor && (
        <EyedropperButton
          editor={editor}
          name={name}
          onPick={(h) => {
            rememberColour(brandId, h)
            onSet(hexChange(h))
          }}
        />
      )}
    </div>
  )
}

/**
 * An opacity as a percentage, its digits then %: a colour's beside its hex, and a paint's in its
 * row of the fill list. `value` runs from 0 to 1. With `bare`, renders flush inside a composite
 * paint pill without its own box border or background.
 */
export function OpacityField({
  name,
  value,
  editor,
  testId,
  bare = false,
  onSet,
  onEach,
}: {
  name: string
  value: number | 'mixed' | undefined
  editor?: Editor | undefined
  testId?: string
  bare?: boolean
  onSet: (value: number) => void
  onEach: (change: (now: number) => number) => void
}) {
  return (
    <div className={bare ? 'w-[3.25rem] shrink-0' : 'w-[4rem] shrink-0 [@media(hover:none)]:w-[3.75rem]'}>
      <NumberField
        label=""
        name={name}
        value={value}
        scale={100}
        min={0}
        max={1}
        unit="%"
        line={false}
        showFill={false}
        editor={editor}
        {...(testId ? { testId } : {})}
        {...(bare
          ? {
              className:
                'h-full rounded-none border-0 bg-transparent px-0 hover:border-transparent data-typing:border-transparent',
            }
          : {})}
        onSet={onSet}
        onEach={onEach}
      />
    </div>
  )
}
