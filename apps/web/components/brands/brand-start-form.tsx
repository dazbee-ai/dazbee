'use client'

// Onboarding's "Paste your website" form (#109, #203): one wide field with its button inside the
// end, as in the final mock. It takes an address or a plain name; the line under it names the brand
// an address gives, with Change to type another.
import { useState } from 'react'

import { ArrowUpIcon, GlobeIcon } from '@/components/ui/icons.tsx'

import { BrandNaming, type NamingWords } from './brand-naming.tsx'

export function BrandStartForm({
  action,
  words,
  error,
}: {
  action: (form: FormData) => Promise<void>
  words: NamingWords & { start: string; placeholder: string; open: string }
  /** Why the last try made no brand, if it didn't. */
  error: string | null
}) {
  const [start, setStart] = useState('')
  return (
    <form
      action={action}
      className="isolate mx-auto mt-7 grid w-full max-w-[700px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2"
    >
      <label className="peer col-start-1 row-start-1 flex min-w-0 items-center gap-3 ps-4">
        <GlobeIcon size={18} aria-hidden className="shrink-0 text-muted" />
        <span className="sr-only">{words.start}</span>
        <input
          id="brand-start-input"
          name="start"
          maxLength={2048}
          autoComplete="url"
          placeholder={words.placeholder}
          value={start}
          onChange={(e) => setStart(e.target.value)}
          className="h-[64px] w-full min-w-0 bg-transparent text-[16px] text-text placeholder:text-subtle"
          style={{ outline: 'none' }}
          autoFocus
        />
      </label>
      <span
        aria-hidden
        className="relative col-span-2 col-start-1 row-start-1 -z-10 h-[64px] rounded-[2px] border-[1.5px] border-accent bg-prompt-bg"
      >
        <span className="pointer-events-none absolute -top-[5px] -inset-s-[5px] size-[9px] border-[1.5px] border-accent bg-bg" />
        <span className="pointer-events-none absolute -top-[5px] -inset-e-[5px] size-[9px] border-[1.5px] border-accent bg-bg" />
        <span className="pointer-events-none absolute -bottom-[5px] -inset-s-[5px] size-[9px] border-[1.5px] border-accent bg-bg" />
        <span className="pointer-events-none absolute -bottom-[5px] -inset-e-[5px] size-[9px] border-[1.5px] border-accent bg-accent-solid" />
      </span>
      <BrandNaming start={start} words={words} size="hero" className="col-span-2 row-start-2 mt-3 min-h-5 md:mx-1" />
      {error && (
        <p role="alert" className="col-span-2 row-start-3 mt-2 text-[12.5px] text-danger md:mx-1">
          {error}
        </p>
      )}
      <button
        type="submit"
        aria-label={words.open}
        title={words.open}
        className="studio-btn col-start-2 row-start-1 me-2.5 grid size-[42px] cursor-pointer place-items-center rounded-full border border-text bg-accent-solid text-on-accent"
      >
        <ArrowUpIcon size={18} weight="bold" aria-hidden />
      </button>
    </form>
  )
}
