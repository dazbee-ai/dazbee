'use client'

// The last part of the brand switcher: New brand, a website-or-name field with Create inside it,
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
      <div className="flex h-9.5 items-center rounded-full border-[1.5px] border-line-strong bg-card ps-3 pe-1 transition-colors duration-[var(--chrome-fast)] focus-within:border-accent hover:border-text">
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
          className="h-full min-w-0 flex-1 bg-transparent text-body text-text outline-none placeholder:text-muted"
        />
        <Create label={words.create} />
      </div>
      <BrandNaming start={start} words={words} className="mt-1.5" />
    </form>
  )
}

function Create({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(buttonStyles({ variant: 'primary', size: 'sm' }), 'h-7.5 px-3 text-label')}
    >
      {label}
    </button>
  )
}
