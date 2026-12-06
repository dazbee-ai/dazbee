'use client'

// Under a brand's start field (#203): when an address was typed, the name it gives the brand, with
// Change to type another; a plain name needs no line. Change opens the form's `name` field, filled
// with that name. On Welcome (`hero`) the line leads with the brand's square and its first letter.
import { useEffect, useRef, useState } from 'react'

import { Field } from '@/components/ui/field.tsx'
import { readBrandStart } from '@/lib/brand-start.ts'
import { cn } from '@/lib/cn.ts'

export type NamingWords = { callIt: string; change: string; name: string }

export function BrandNaming({
  start,
  words,
  size = 'compact',
  className,
}: {
  /** What the start field holds now. */
  start: string
  words: NamingWords
  size?: 'hero' | 'compact'
  className?: string
}) {
  const read = readBrandStart(start)
  const [naming, setNaming] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (naming) field.current?.focus()
  }, [naming])
  const hero = size === 'hero'
  const [before, after = ''] = words.callIt.split('{name}')
  return (
    <div aria-live="polite" className={cn(hero ? 'text-body' : 'text-label text-muted', className)}>
      {naming ? (
        <label className={cn('flex flex-col gap-1.5 font-medium', hero ? 'text-small' : 'text-label')}>
          {words.name}
          <Field
            ref={field}
            name="name"
            required
            maxLength={120}
            defaultValue={read?.name ?? ''}
            autoComplete="organization"
            className={hero ? undefined : 'h-9 bg-bg px-3 text-body'}
          />
        </label>
      ) : (
        read?.website && (
          <p className={cn('[overflow-wrap:anywhere]', hero && 'flex flex-wrap items-center gap-x-2.5')}>
            {hero && (
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-[0.4375rem] bg-text text-[0.75rem] font-bold text-bg uppercase"
              >
                {Array.from(read.name)[0]}
              </span>
            )}
            <span>
              {before}
              <b className="font-semibold text-text">{read.name}</b>
              {after}
            </span>
            {!hero && <span aria-hidden> · </span>}
            <button
              type="button"
              onClick={() => setNaming(true)}
              className="cursor-pointer font-semibold text-accent-text hover:underline"
            >
              {words.change}
            </button>
          </p>
        )
      )}
    </div>
  )
}
