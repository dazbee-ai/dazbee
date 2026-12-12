'use client'

// New brand opens a single inline form above the gallery.
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'

import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'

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
    <Button
      variant="primary"
      size="lg"
      aria-expanded={opened?.open}
      className="ps-3.5"
      onClick={() => opened?.setOpen(!opened.open)}
    >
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
  if (!open) return null
  return (
    <form
      ref={card}
      action={action}
      id="brand-create"
      className="mt-6 flex max-w-xl flex-col gap-4 rounded-card border border-line-strong bg-card p-6 shadow-panel"
    >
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
