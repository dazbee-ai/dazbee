'use client'

// Welcome's "Paste your website" form, drawn as a framed brief on the Studio canvas: Daz's
// greeting pill, the headline, the input frame with hollow corner handles and submit button, the
// live brand-name line underneath when a URL is typed, and four clean Brand Kit preview cards.
// Rulers along the top and start edges of the canvas measure the real input frame via `RulerCanvas`.
import { type ReactNode, useState } from 'react'

import { RulerCanvas } from '@/components/library/canvas-rulers.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { ArrowUpIcon, FrameCornersIcon, MessageIcon } from '@/components/ui/icons.tsx'
import { StudioArt } from '@/components/ui/studio-art.tsx'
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
    specimen: ReactNode
  }[] = [
    {
      key: 'logo',
      label: words.slots.logo,
      note: words.slots.fromSite,
      fromSite: true,
      specimen: <StudioArt kind="logo" className="size-14" />,
    },
    {
      key: 'colours',
      label: words.slots.colours,
      note: words.slots.fromSite,
      fromSite: true,
      specimen: <StudioArt kind="swatches" className="size-14" />,
    },
    {
      key: 'fonts',
      label: words.slots.fonts,
      note: words.slots.fromSite,
      fromSite: true,
      specimen: <StudioArt kind="type" className="size-14" />,
    },
    {
      key: 'voice',
      label: words.slots.voice,
      note: words.slots.youAdd,
      fromSite: false,
      specimen: <StudioArt kind="comment" className="size-14" />,
    },
  ]

  return (
    <RulerCanvas
      targetSelector="#brand-start-frame"
      observeSelector="form"
      className="flex flex-1 flex-col items-center justify-center px-5 pt-8 pb-14 md:px-10"
    >
      <form action={action} className="relative z-5 mx-auto w-full max-w-[54rem]">
        <p className="mb-5 flex justify-center">
          <span className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-card/90 px-4 text-body font-medium text-text">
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
          className="mt-9 flex items-center gap-1.5 px-0.5 pb-2 text-label leading-[0.875rem] font-medium text-muted"
        >
          <FrameCornersIcon aria-hidden size={13} className="shrink-0" />
          {words.frame}
        </label>

        <div
          id="brand-start-frame"
          className="brief-sheet relative flex h-19 items-center gap-3 border bg-prompt-bg ps-5 pe-3"
        >
          <span aria-hidden className="brief-corners">
            <i />
            <i />
            <i />
            <i />
          </span>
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
            className={cn(buttonStyles({ variant: 'accent', size: 'icon' }), 'size-11 rounded-full')}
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
        <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {slots.map(({ key, label, note, fromSite, specimen }) => (
            <li
              key={key}
              className={cn(
                'flex flex-col items-center rounded-card border px-4 py-6 text-center transition-colors duration-[var(--chrome-fast)]',
                fromSite
                  ? hasWebsite
                    ? 'border-accent/45 bg-accent-soft/20'
                    : 'border-line bg-card/85'
                  : 'border-dashed border-line-strong/75 bg-transparent',
              )}
            >
              <span aria-hidden className="mb-3 grid size-14 place-items-center">
                {specimen}
              </span>
              <span className="text-body font-semibold text-text">{label}</span>
              <span className="mt-0.5 text-caption text-muted">{note}</span>
            </li>
          ))}
        </ul>
      </form>
    </RulerCanvas>
  )
}
