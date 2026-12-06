'use client'

// Under a brand's start field: when an address was typed, the name it gives the brand, with
// Change to type another; a plain name needs no line. Change opens the form's `name` field, filled
// with that name. On Welcome (`hero`) the line leads with the brand's square and its first letter.
import { useState } from 'react'

import { Avatar } from '@/components/ui/avatar.tsx'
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
  const hero = size === 'hero'
  const [before = '', after = ''] = words.callIt.split('{name}')
  return (
    <div aria-live="polite" className={cn(hero ? 'text-body' : 'text-label text-muted', className)}>
      {naming ? (
        <label className={cn('flex flex-col gap-1.5 font-medium', hero ? 'text-small' : 'text-label')}>
          {words.name}
          <Field
            name="name"
            autoFocus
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
            {hero && <Avatar name={read.name} shape="square" size="sm" />}
            {/* On Welcome the words, the name and Change stand apart. */}
            <span className={cn(hero && 'flex flex-wrap items-center gap-x-2.5')}>
              {hero ? before.trim() : before}
              <b className="font-semibold text-text">{read.name}</b>
              {hero ? after.trim() : after}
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
