'use client'

// Welcome's "Paste your website" form, drawn as a selected frame on a canvas: the field
// with its name above it, its handles and Open it at its end; the line under it naming the brand an
// address gives, with Change to type another; and the four things Dazbee reads for the brand, with a
// line from the field to the first, the logo. On a wide screen rulers run along the page's top and
// start edges, marking the field, with guides from them to its edges.
//
// Every place is the mock's pixels over 4 on the rem scale, from the top of the page's `main`, which
// is the positioned box the rulers and guides sit in: the field's top is 294 mock pixels down and its
// edges 410 either side of the middle.
import { useState } from 'react'

import { buttonStyles } from '@/components/ui/button.tsx'
import {
  ArrowUpIcon,
  FrameCornersIcon,
  type Icon,
  ImageIcon,
  MessageIcon,
  PaletteIcon,
  TextTIcon,
} from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'

import { BrandNaming, type NamingWords } from './brand-naming.tsx'

/** A guide from a ruler to the field's edge: a faint dashed cobalt line. */
const GUIDE = 'absolute z-1 border-dashed border-accent opacity-20'
/** A ruler's ticks for each 100 mock pixels, along it and down it: long at 0, half at 50. */
const TICKS_ACROSS =
  'M0.5 6v14M10.5 15v5M20.5 15v5M30.5 15v5M40.5 15v5M50.5 12v8M60.5 15v5M70.5 15v5M80.5 15v5M90.5 15v5'
const TICKS_DOWN = 'M6 0.5h14M15 10.5h5M15 20.5h5M15 30.5h5M15 40.5h5M12 50.5h8M15 60.5h5M15 70.5h5M15 80.5h5M15 90.5h5'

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
  const slots: { label: string; note: string; icon: Icon }[] = [
    { label: words.slots.logo, note: words.slots.fromSite, icon: ImageIcon },
    { label: words.slots.colours, note: words.slots.fromSite, icon: PaletteIcon },
    { label: words.slots.fonts, note: words.slots.fromSite, icon: TextTIcon },
    { label: words.slots.voice, note: words.slots.youAdd, icon: MessageIcon },
  ]
  return (
    <>
      <Rulers />
      <form action={action} className="relative mx-auto mt-30 w-full max-w-205">
        <p className="mb-4.5 flex justify-center">
          <span className="inline-flex h-8 items-center gap-2 rounded-full bg-surface px-3.5 text-[0.8125rem] font-medium">
            <MessageIcon aria-hidden size={15} className="shrink-0" />
            {words.hello}
          </span>
        </p>
        <h1
          className="text-center text-[2rem] leading-[1.15] font-medium tracking-[-0.035em] text-balance sm:text-[2.5rem] sm:leading-[2.875rem]"
          style={{ fontStretch: '96%' }}
        >
          {titleBefore}
          <span className="text-accent-text">{words.titleWord}</span>
          {titleAfter}
        </h1>
        <label
          htmlFor="brand-start-input"
          className="mt-5.5 flex items-center gap-1.5 px-0.5 pb-1.5 text-[0.6875rem] leading-[0.875rem] font-semibold text-accent-text opacity-55"
        >
          <FrameCornersIcon aria-hidden size={12} className="shrink-0" />
          {words.frame}
        </label>
        <div className="relative flex h-21 items-center gap-3 rounded-[0.125rem] border-[1.5px] border-accent bg-prompt-bg ps-5 pe-3">
          <Handles size="field" />
          <input
            id="brand-start-input"
            name="start"
            maxLength={2048}
            autoComplete="url"
            placeholder={words.placeholder}
            aria-label={words.start}
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent text-[1.25rem] text-text outline-none placeholder:text-muted"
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
        <div className="relative mt-14">
          {/* The line from the field to the Logo slot, ending on its frame's top edge; the name field, when open, covers its start. */}
          <svg
            aria-hidden
            viewBox="0 0 820 120"
            className="pointer-events-none absolute -top-17.5 start-0 z-1 hidden h-30 w-205 overflow-visible opacity-35 lg:block"
          >
            <path d="M410 6 C410 70, 125 40, 125 100" fill="none" stroke="var(--accent)" strokeWidth="1.2" />
            <circle cx="125" cy="102" r="3.5" fill="var(--bg)" stroke="var(--accent)" strokeWidth="1.2" />
          </svg>
          <ul className="flex flex-wrap justify-center gap-10">
            {slots.map(({ label, note, icon: SlotIcon }, i) => (
              <li key={label} className="flex w-37.5 flex-col gap-1.5">
                <span className="flex flex-col text-[0.75rem] leading-[0.875rem]">
                  <span className={i === 0 ? 'font-semibold text-accent-text' : 'font-medium'}>{label}</span>
                  <span className="font-mono text-[0.625rem] text-muted">{note}</span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'relative grid h-24 place-items-center rounded-[0.125rem]',
                    i === 0
                      ? 'border-[1.5px] border-accent bg-hlc text-accent-text'
                      : 'border border-dashed border-line-strong bg-art-frame text-muted',
                  )}
                >
                  <SlotIcon size={20} />
                  {i === 0 && <Handles size="slot" />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </form>
    </>
  )
}

/** Where a selected frame's eight handles sit, each centred on its edge; the end corner's is filled. */
const HANDLES = {
  field: [
    '-top-1.5 -start-1.5',
    '-top-1.5 start-[calc(50%-0.3125rem)]',
    '-top-1.5 -end-1.5',
    'top-[calc(50%-0.3125rem)] -start-1.5',
    'top-[calc(50%-0.3125rem)] -end-1.5',
    '-bottom-1.5 -start-1.5',
    '-bottom-1.5 start-[calc(50%-0.3125rem)]',
    '-bottom-1.5 -end-1.5 bg-accent',
  ],
  slot: [
    '-top-1.25 -start-1.25',
    '-top-1.25 start-[calc(50%-0.25rem)]',
    '-top-1.25 -end-1.25',
    'top-[calc(50%-0.25rem)] -start-1.25',
    'top-[calc(50%-0.25rem)] -end-1.25',
    '-bottom-1.25 -start-1.25',
    '-bottom-1.25 start-[calc(50%-0.25rem)]',
    '-bottom-1.25 -end-1.25 bg-accent',
  ],
}

/** A selected frame's eight handles. */
function Handles({ size }: { size: keyof typeof HANDLES }) {
  return HANDLES[size].map((place) => (
    <span
      key={place}
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-3 rounded-[0.0625rem] border-[1.5px] border-accent bg-bg',
        size === 'field' ? 'size-2.5' : 'size-2',
        place,
      )}
    />
  ))
}

/** The page's rulers along its top and start edges, marking the field, and the guides from them to it. */
function Rulers() {
  const across = Array.from({ length: 25 }, (_, i) => (i - 8) * 100)
  const down = Array.from({ length: 20 }, (_, i) => (i - 2) * 100)
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden lg:block">
      <div className="absolute inset-x-0 top-0 z-8 h-5 overflow-hidden border-b border-side-edge bg-ruler-bg opacity-35">
        {/* 2400 mock pixels wide, centred, so its 0 at 790 sits on the field's start edge. */}
        <svg viewBox="0 0 2400 20" className="absolute top-0 start-1/2 h-5 w-600 -translate-x-1/2 rtl:translate-x-1/2">
          <defs>
            <pattern id="ruler-across" x="790" width="100" height="20" patternUnits="userSpaceOnUse">
              <path d={TICKS_ACROSS} stroke="var(--line-strong)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect x="790" width="820" height="20" fill="var(--accent)" opacity=".14" />
          <rect width="2400" height="20" fill="url(#ruler-across)" />
          <path d="M790.5 0v20M1610 0v20" stroke="var(--accent)" strokeWidth="1.5" />
          {across.map((n) => (
            <text
              key={n}
              x={793 + n}
              y="10"
              className="font-mono"
              fontSize="9"
              fill={n === 0 ? 'var(--accent-text)' : 'var(--text-muted)'}
            >
              {n}
            </text>
          ))}
        </svg>
      </div>
      <div className="absolute inset-y-0 start-0 z-8 w-5 overflow-hidden border-e border-side-edge bg-ruler-bg opacity-35">
        <svg viewBox="0 0 20 2000" className="absolute top-0 start-0 h-500 w-5">
          <defs>
            <pattern id="ruler-down" y="94" width="20" height="100" patternUnits="userSpaceOnUse">
              <path d={TICKS_DOWN} stroke="var(--line-strong)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect y="294" width="20" height="84" fill="var(--accent)" opacity=".14" />
          <rect width="20" height="2000" fill="url(#ruler-down)" />
          <path d="M0 294.5h20M0 378h20" stroke="var(--accent)" strokeWidth="1.5" />
          {down.map((n) => (
            <text
              key={n}
              transform={`translate(10 ${291 + n}) rotate(-90)`}
              className="font-mono"
              fontSize="9"
              fill={n === 0 ? 'var(--accent-text)' : 'var(--text-muted)'}
            >
              {n}
            </text>
          ))}
        </svg>
      </div>
      <span className="absolute top-0 start-0 z-9 grid size-5 place-items-center border-e border-b border-side-edge bg-bg opacity-35">
        <span className="size-1.5 rounded-[0.0625rem] border border-accent" />
      </span>
      <span className={cn(GUIDE, 'top-5 start-[calc(50%-25.625rem)] h-68.5 border-s')} />
      <span className={cn(GUIDE, 'top-5 start-[calc(50%+25.625rem)] h-68.5 border-s')} />
      <span className={cn(GUIDE, 'top-73.5 start-5 w-[calc(50%-26.875rem)] border-t')} />
      <span className={cn(GUIDE, 'top-94.5 start-5 w-[calc(50%-26.875rem)] border-t')} />
    </div>
  )
}
