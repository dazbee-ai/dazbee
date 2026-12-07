'use client'

// Welcome's "Paste your website" form, drawn as a selected frame on the Studio canvas: Daz's
// greeting pill, the headline, the input frame with selection handles and submit button, the live
// brand-name line underneath when a URL is typed, and four Brand Kit preview cards (with Logo
// selected and linked from the input frame by a cobalt curve). Rulers along the top and start
// edges of the canvas measure the real input frame and selected Logo card via `RulerCanvas`.
import { type ReactNode, useState } from 'react'

import { RulerCanvas } from '@/components/library/canvas-rulers.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { ArrowUpIcon, FrameCornersIcon, ImageIcon, MessageIcon, TextTIcon } from '@/components/ui/icons.tsx'
import { readBrandStart } from '@/lib/brand-start.ts'
import { cn } from '@/lib/cn.ts'

import { BrandNaming, type NamingWords } from './brand-naming.tsx'

export type StartWords = NamingWords & {
  start: string
  placeholder: string
  open: string
  hello: string
  title: string
  titleWord: string
  frame: string
  reads: string
  slots: { logo: string; colours: string; fonts: string; voice: string; fromSite: string; youAdd: string }
}

/** Where a selected frame's handles sit; the bottom-end corner is filled in cobalt. */
const FIELD_HANDLES = [
  '-top-1.5 -start-1.5',
  '-top-1.5 start-[calc(50%-0.3125rem)]',
  '-top-1.5 -end-1.5',
  'top-[calc(50%-0.3125rem)] -start-1.5',
  'top-[calc(50%-0.3125rem)] -end-1.5',
  '-bottom-1.5 -start-1.5',
  '-bottom-1.5 start-[calc(50%-0.3125rem)]',
  '-bottom-1.5 -end-1.5 bg-accent',
] as const

const SLOT_CORNERS = [
  '-top-1.25 -start-1.25',
  '-top-1.25 -end-1.25',
  '-bottom-1.25 -start-1.25',
  '-bottom-1.25 -end-1.25 bg-accent',
] as const

export function BrandStartForm({
  action,
  words,
  error,
}: {
  action: (form: FormData) => Promise<void>
  words: StartWords
  /** Why the last try made no brand, if it didn't. */
  error: string | null
}) {
  const [start, setStart] = useState('')
  const [titleBefore = '', titleAfter = ''] = words.title.split('{website}')
  const hasWebsite = Boolean(readBrandStart(start)?.website)

  const slots: {
    key: string
    label: string
    note: string
    fromSite: boolean
    selected: boolean
    specimen: ReactNode
  }[] = [
    {
      key: 'logo',
      label: words.slots.logo,
      note: words.slots.fromSite,
      fromSite: true,
      selected: true,
      specimen: (
        <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent-text">
          <ImageIcon aria-hidden size={17} />
        </span>
      ),
    },
    {
      key: 'colours',
      label: words.slots.colours,
      note: words.slots.fromSite,
      fromSite: true,
      selected: false,
      specimen: (
        <span className="flex items-center gap-1.5">
          <span className="size-6 rounded-[0.4375rem] bg-accent-solid" />
          <span className="size-6 rounded-[0.4375rem] bg-text" />
          <span className="size-6 rounded-[0.4375rem] border border-line-strong bg-hlc" />
        </span>
      ),
    },
    {
      key: 'fonts',
      label: words.slots.fonts,
      note: words.slots.fromSite,
      fromSite: true,
      selected: false,
      specimen: (
        <span className="grid size-8 place-items-center rounded-lg border border-line bg-card text-text">
          <TextTIcon aria-hidden size={17} />
        </span>
      ),
    },
    {
      key: 'voice',
      label: words.slots.voice,
      note: words.slots.youAdd,
      fromSite: false,
      selected: false,
      specimen: <MessageIcon aria-hidden size={18} className="text-muted" />,
    },
  ]

  return (
    <RulerCanvas
      targetSelector="#brand-start-frame"
      connectorTargetSelector="#brand-start-slot-logo"
      observeSelector="form"
      className="flex flex-1 flex-col items-center justify-center px-5 pt-8 pb-14 md:px-10"
    >
      <form action={action} className="relative z-5 mx-auto w-full max-w-190">
        <p className="mb-5 flex justify-center">
          <span className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-card/90 px-4 text-body font-medium text-text shadow-panel">
            <MessageIcon aria-hidden size={16} className="shrink-0 text-accent-text" />
            <span>{words.hello}</span>
          </span>
        </p>

        <h1
          className="text-center font-display text-[2.5rem] leading-[1.1] font-medium tracking-[-0.035em] text-balance md:text-[3rem]"
          style={{ fontStretch: '96%' }}
        >
          {titleBefore}
          <span className="text-accent-text">{words.titleWord}</span>
          {titleAfter}
        </h1>

        <label
          htmlFor="brand-start-input"
          className="mt-9 flex items-center gap-1.5 px-0.5 pb-2 text-label leading-[0.875rem] font-semibold text-accent-text/80"
        >
          <FrameCornersIcon aria-hidden size={13} className="shrink-0" />
          {words.frame}
        </label>

        <div
          id="brand-start-frame"
          className="relative flex h-19 items-center gap-3 rounded-[0.25rem] border-[1.5px] border-accent bg-prompt-bg ps-5 pe-3 shadow-panel transition-shadow duration-[var(--chrome-fast)] focus-within:shadow-[0_0_0_4px_var(--accent-soft)]"
        >
          <FieldHandles />
          <input
            id="brand-start-input"
            name="start"
            maxLength={2048}
            autoComplete="url"
            placeholder={words.placeholder}
            aria-label={words.start}
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent text-[1.1875rem] text-text outline-none placeholder:text-muted"
            autoFocus
          />
          <button
            type="submit"
            aria-label={words.open}
            title={words.open}
            className={cn(buttonStyles({ variant: 'accent', size: 'icon' }), 'size-12 border border-text')}
          >
            <ArrowUpIcon size={20} aria-hidden />
          </button>
        </div>

        <BrandNaming start={start} words={words} size="hero" className="relative z-2 mt-3.5 min-h-7" />

        {error && !start.trim() && (
          <p role="alert" className="mt-2 text-small text-danger">
            {error}
          </p>
        )}

        <h2 className="sr-only">{words.reads}</h2>
        <ul className="mt-9 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          {slots.map(({ key, label, note, fromSite, selected, specimen }) => (
            <li
              key={key}
              id={selected ? 'brand-start-slot-logo' : undefined}
              className={cn(
                'relative flex flex-col gap-3.5 p-4 transition-colors duration-[var(--chrome-fast)]',
                selected
                  ? 'rounded-[0.25rem] border-[1.5px] border-accent bg-card'
                  : fromSite
                    ? hasWebsite
                      ? 'rounded-xl border border-accent/45 bg-card/95'
                      : 'rounded-xl border border-line bg-card/90'
                    : 'rounded-xl border border-dashed border-line-strong bg-card/45',
              )}
            >
              {selected && <SlotHandles />}
              <span
                aria-hidden
                className={cn(
                  'grid h-14 place-items-center rounded-lg',
                  selected ? 'bg-accent-soft/50' : fromSite ? 'bg-surface' : 'border border-dashed border-line',
                )}
              >
                {specimen}
              </span>
              <span className="flex flex-col gap-0.5 leading-snug">
                <span className={cn('text-body font-semibold', selected ? 'text-accent-text' : 'text-text')}>
                  {label}
                </span>
                <span className="text-label text-muted">{note}</span>
              </span>
            </li>
          ))}
        </ul>
      </form>
    </RulerCanvas>
  )
}

/** The selected input frame's eight handles. */
function FieldHandles() {
  return FIELD_HANDLES.map((place) => (
    <span
      key={place}
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-3 size-2.5 rounded-[0.0625rem] border-[1.5px] border-accent bg-bg',
        place,
      )}
    />
  ))
}

/** The selected Logo card's four corner handles. */
function SlotHandles() {
  return SLOT_CORNERS.map((place) => (
    <span
      key={place}
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-3 size-2 rounded-[0.0625rem] border-[1.5px] border-accent bg-bg',
        place,
      )}
    />
  ))
}
