'use client'

// The last part of the brand switcher: New brand, a website-or-name field with Create below it,
// as the mock draws it, and under it the name Dazbee will use with Change (#203); creating the brand
// opens its home. It is there on every page with the sidebar, so a workspace that opens straight on
// its one brand can still add another.
import { useId, useState } from 'react'
import { useFormStatus } from 'react-dom'

import { buttonStyles } from '@/components/ui/button.tsx'
import { cn } from '@/lib/cn.ts'

import { BrandNaming, type NamingWords } from './brand-naming.tsx'

export function NewBrandRow({
  action,
  words,
}: {
  action: (form: FormData) => Promise<void>
  words: NamingWords & { add: string; start: string; placeholder: string; create: string }
}) {
  const [start, setStart] = useState('')
  const id = useId()
  return (
    <form action={action} data-testid="new-brand-row" className="flex flex-col px-2 pt-2 pb-1.5">
      <label htmlFor={id} className="mb-1.5 text-label text-muted">
        {words.add}
      </label>
      <div className="flex flex-col gap-2">
        <input
          id={id}
          name="start"
          required
          maxLength={2048}
          autoComplete="url"
          aria-description={words.start}
          placeholder={words.placeholder}
          value={start}
          onChange={(e) => setStart(e.target.value)}
          className="h-10 w-full rounded-row border border-line-strong bg-bg px-2.5 text-ctl-sm text-text outline-none placeholder:text-muted focus:border-accent"
        />
      </div>
      <BrandNaming start={start} words={words} className="mt-1.5" />
      {start.trim().length > 0 && <Create label={words.create} />}
    </form>
  )
}

function Create({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(buttonStyles({ variant: 'primary', size: 'sm' }), 'mt-2 h-9 text-ctl-sm')}
    >
      {label}
    </button>
  )
}
