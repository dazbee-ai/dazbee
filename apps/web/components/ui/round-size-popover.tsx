'use client'

import { useState } from 'react'

import { SIZE_LIMITS } from '@dazbee/schema'

import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { CaretDownIcon, CheckIcon, FrameCornersIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { MENU_DIVIDER, MENU_HEADING, MENU_ITEM } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { customAiSize, sizeText, STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { rovingIndex } from '@/lib/roving-index.ts'

/** A picker's button on the brief's toolbar: a 44 px borderless trigger with an icon, its words and a caret. */
export const PICKER = cn(buttonStyles({ variant: 'ghost', size: 'lg' }), 'min-w-0 gap-2 px-3 text-ctl-sm text-text')
/** A row of the toolbar's menus: 40 px at least, as tall as two lines need. */
export const PICKER_ROW = cn(MENU_ITEM, 'h-auto min-h-10 justify-start rounded-row py-1')
/** Where the toolbar's menus open: under their button, from its start. */
export const PICKER_PLACE = { side: 'bottom', align: 'start', sideOffset: 7 } as const

export function useRoundSize() {
  const [choice, setChoice] = useState<{
    formatId: StudioFormatId | 'custom'
    size: { width: number; height: number }
  }>({ formatId: 'social', size: { width: 1080, height: 1350 } })
  const onSelectPreset = (id: StudioFormatId) => {
    const preset = STUDIO_FORMATS.find((item) => item.id === id)
    if (preset) setChoice({ formatId: id, size: { width: preset.width, height: preset.height } })
  }
  return {
    ...choice,
    onSelectPreset,
    onApplyCustom: (size: { width: number; height: number }) => setChoice({ formatId: 'custom', size }),
  }
}

export function RoundSizePopover({
  compact = false,
  formatId,
  size,
  onSelectPreset,
  onApplyCustom,
}: ReturnType<typeof useRoundSize> & { compact?: boolean }) {
  const t = useMessages()
  const s = t.home.studio
  const [open, setOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const [customW, setCustomW] = useState(String(size.width))
  const [customH, setCustomH] = useState(String(size.height))
  const [sizeError, setSizeError] = useState<string | null>(null)

  const buttonLabel = format(s.sizeLabel, {
    name: s.formats[formatId],
    dims: formatId === 'print' ? s.printMeta : sizeText(size.width, size.height),
  })

  const close = () => {
    setCustomOpen(false)
    setSizeError(null)
    setOpen(false)
  }

  const applyCustom = () => {
    const custom = customAiSize(customW, customH)
    if (!custom) {
      setSizeError(s.badAiSize)
      return
    }
    close()
    onApplyCustom(custom)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      label={s.sizeHeading}
      testId={compact ? 'board-size-menu' : 'home-size-menu'}
      place={compact ? { ...PICKER_PLACE, side: 'top' } : PICKER_PLACE}
      className="flex w-73 flex-col gap-0.5 p-2 [@media(max-height:800px)_and_(pointer:fine)]:[&_[data-size-row]]:min-h-8.5"
      trigger={
        <button
          type="button"
          data-testid={compact ? 'board-size-picker' : 'home-size-picker'}
          className={cn(PICKER, compact && 'h-9 gap-1.5 px-2.5 text-ctl-xs')}
        >
          <FrameCornersIcon className="size-4 shrink-0" aria-hidden />
          <span className="tabular-nums">{buttonLabel}</span>
          <CaretDownIcon className="size-3.5 shrink-0 text-muted" aria-hidden />
        </button>
      }
    >
      <p className={MENU_HEADING}>{s.sizeHeading}</p>
      {/* The arrows, Home and End move the focus along the sizes and Custom size, as in a menu. */}
      <div
        role="group"
        aria-label={s.sizeHeading}
        className="flex flex-col gap-0.5"
        onKeyDown={(event) => {
          const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-size-row]')]
          const to = rovingIndex(rows.indexOf(event.target as HTMLElement), rows.length, event.key)
          if (to === null) return
          event.preventDefault()
          rows[to]?.focus()
        }}
      >
        {STUDIO_FORMATS.map((preset) => {
          const picked = formatId === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={picked}
              data-size-row
              data-testid={(compact ? 'board-size-' : 'home-size-') + preset.id}
              // The popover opens with the focus on the picked size.
              autoFocus={picked}
              onClick={() => {
                onSelectPreset(preset.id)
                setCustomW(String(preset.width))
                setCustomH(String(preset.height))
                close()
              }}
              className={PICKER_ROW}
            >
              <span
                aria-hidden
                className={cn(
                  'grid size-4.5 shrink-0 place-items-center rounded-full border-[1.5px] border-text',
                  picked && 'bg-accent-solid text-on-accent',
                )}
              >
                {picked && <CheckIcon className="size-2.5" weight="bold" />}
              </span>
              <span className="min-w-0 flex-1 truncate">{s.formats[preset.id]}</span>
              <span dir="ltr" className="font-mono text-caption text-muted tabular-nums">
                {preset.id === 'print' ? s.printMeta : sizeText(preset.width, preset.height)}
              </span>
            </button>
          )
        })}
        <div role="separator" className={MENU_DIVIDER} />
        {!customOpen && (
          <button
            type="button"
            data-size-row
            autoFocus={formatId === 'custom'}
            onClick={() => {
              setCustomW(String(size.width))
              setCustomH(String(size.height))
              setCustomOpen(true)
            }}
            className={cn(PICKER_ROW, 'text-muted')}
          >
            <PlusIcon className="size-3.5 shrink-0" aria-hidden />
            <span>{s.customSize}</span>
          </button>
        )}
      </div>
      {/* Not a form: in React's tree the popover sits inside the brief's form, which a submit here
          would reach and start a round. Enter in a field applies the size. */}
      {customOpen && (
        <div
          className="flex flex-col gap-2 px-1.5 py-1"
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            applyCustom()
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <Field
              size="sm"
              id="studio-custom-w"
              name="custom-width"
              type="number"
              min={SIZE_LIMITS.minSide}
              max={SIZE_LIMITS.maxSide}
              value={customW}
              onChange={(event) => setCustomW(event.target.value)}
              aria-label={s.customWidth}
              autoFocus
            />
            <Field
              size="sm"
              id="studio-custom-h"
              name="custom-height"
              type="number"
              min={SIZE_LIMITS.minSide}
              max={SIZE_LIMITS.maxSide}
              value={customH}
              onChange={(event) => setCustomH(event.target.value)}
              aria-label={s.customHeight}
            />
          </div>
          {sizeError && <p className="text-label text-danger">{sizeError}</p>}
          <Button variant="primary" size="sm" className="w-full" onClick={applyCustom}>
            {s.applySize}
          </Button>
        </div>
      )}
    </Popover>
  )
}
