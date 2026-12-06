'use client'

// New brand on the Brands page, as the Brands mock draws it: a button at the top and the last card,
// a dashed one that opens into a website-or-name field (#203). The button opens the card, so both
// start the same form; creating the brand opens its home.
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'

import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'

import { BrandNaming, type NamingWords } from './brand-naming.tsx'

/** Whether the New brand card shows its form, shared by the card and the button at the top. */
const Opened = createContext<{ open: boolean; setOpen: (open: boolean) => void } | null>(null)

export function NewBrandProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <Opened value={{ open, setOpen }}>{children}</Opened>
}

/** The New brand button at the top of the page, which opens the last card's form. */
export function NewBrandButton({ label }: { label: string }) {
  const opened = useContext(Opened)
  return (
    <Button variant="outline" size="lg" className="ps-3.5" onClick={() => opened?.setOpen(true)}>
      <PlusIcon size={18} aria-hidden />
      {label}
    </Button>
  )
}

export function NewBrandCard({
  action,
  words,
}: {
  action: (form: FormData) => Promise<void>
  words: NamingWords & {
    add: string
    line: string
    start: string
    placeholder: string
    create: string
    cancel: string
  }
}) {
  const opened = useContext(Opened)
  const open = opened?.open ?? false
  const setOpen = (to: boolean) => opened?.setOpen(to)
  const [start, setStart] = useState('')
  const card = useRef<HTMLFormElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    card.current?.scrollIntoView({ block: 'nearest' })
    field.current?.focus()
  }, [open])
  const box = 'flex min-h-52.5 rounded-[0.875rem] border border-dashed border-line-strong'
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          box,
          'w-full cursor-pointer flex-col items-center justify-center gap-2.5 transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:border-text',
        )}
      >
        <span className="grid size-12 place-items-center rounded-full border border-text text-text">
          <PlusIcon size={18} aria-hidden />
        </span>
        <span className="font-semibold text-text">{words.add}</span>
        <span className="text-ctl-sm text-muted">{words.line}</span>
      </button>
    )
  }
  return (
    <form ref={card} action={action} className={cn(box, 'flex-col justify-end gap-3 bg-card p-5')}>
      <label htmlFor="new-brand-name" className="text-label font-semibold">
        {words.start}
      </label>
      <Field
        ref={field}
        id="new-brand-name"
        name="start"
        required
        maxLength={2048}
        autoComplete="url"
        placeholder={words.placeholder}
        value={start}
        onChange={(e) => setStart(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      />
      <BrandNaming start={start} words={words} />
      <div className="flex items-center gap-2">
        <Create label={words.create} />
        <Button variant="ghost" onClick={() => setOpen(false)}>
          {words.cancel}
        </Button>
      </div>
    </form>
  )
}

function Create({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className={buttonStyles({ variant: 'primary' })}>
      {label}
    </button>
  )
}
