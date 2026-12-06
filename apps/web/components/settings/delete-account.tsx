'use client'

// Delete account card at the bottom of Settings → You, opening a centered modal over a dimmed page.
// Lists the solo workspaces deleted with the account (or workspaces to hand over Owner of first) and
// confirms with the person's email.
import Link from 'next/link'
import { useEffect, useId, useRef, useState, useTransition } from 'react'

import type { AccountDeletion } from '@dazbee/schema'

import { deleteMyAccount } from '@/app/w/[workspaceId]/(account)/settings/actions.ts'
import { workspacePath } from '@/lib/brand-routes.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { Note } from './note.tsx'

export function DeleteAccount({
  workspaceId,
  email,
  deletion,
  elsewhere,
}: {
  workspaceId: string
  email: string
  deletion: AccountDeletion
  elsewhere: boolean
}) {
  const s = useMessages().settings.deleteAccount
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, startTransition] = useTransition()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const field = useId()
  const titleId = useId()
  const names = new Intl.ListFormat(locale, { type: 'conjunction' }).format(deletion.deletes.map((w) => w.name))
  const confirmed = typed.trim().toLowerCase() === email.toLowerCase()

  const close = () => {
    setOpen(false)
    setTyped('')
    setRefusal(null)
    opener.current?.focus()
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  return (
    <>
      <section
        data-testid="delete-account"
        className="flex flex-wrap items-center justify-between gap-4 rounded-[1.25rem] border border-dashed border-line-strong bg-bg px-5 py-4.5"
      >
        <div className="min-w-0 flex-1 leading-snug">
          <h2 className="text-[0.9375rem] font-semibold text-text">{s.open}</h2>
          <p className="mt-0.5 text-[0.8125rem] text-muted">{s.summary}</p>
        </div>
        <button
          ref={opener}
          type="button"
          onClick={() => setOpen(true)}
          className="studio-btn inline-flex h-9.5 shrink-0 cursor-pointer items-center rounded-full border border-line-strong bg-transparent px-4 text-[0.875rem] font-medium text-text hover:border-text"
        >
          {s.open}
        </button>
      </section>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault()
          close()
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close()
        }}
        className="modal-in m-auto w-[min(28.75rem,calc(100vw-2rem))] rounded-[1.25rem] border border-line bg-card p-5.5 text-text shadow-panel backdrop:bg-bg/60"
      >
        {open && (
          <div className="flex flex-col gap-3">
            <h2 id={titleId} className="text-[1.125rem] font-semibold tracking-[-0.015em] text-text">
              {s.open}
            </h2>
            {deletion.handOver.length > 0 ? (
              <>
                <p className="text-[0.875rem] leading-snug text-text">{s.handOverFirst}</p>
                <ul className="flex flex-col gap-1.5">
                  {deletion.handOver.map((workspace) => (
                    <li key={workspace.id}>
                      <Link
                        href={`${workspacePath(workspace.id, 'settings')}?tab=members`}
                        onClick={close}
                        className="text-[0.875rem] font-medium text-accent-text [overflow-wrap:anywhere] hover:underline"
                      >
                        {format(s.membersOf, { workspace: workspace.name })}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={close}
                    className="studio-ghost inline-flex h-9.5 cursor-pointer items-center rounded-full border border-line px-4 text-[0.875rem] font-medium text-text"
                  >
                    {s.cancel}
                  </button>
                </div>
              </>
            ) : (
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!confirmed || busy) return
                  setRefusal(null)
                  const deletes = deletion.deletes.map((workspace) => workspace.id)
                  startTransition(async () => setRefusal(await deleteMyAccount(workspaceId, { email: typed, deletes })))
                }}
              >
                <p className="text-[0.875rem] leading-snug text-text [overflow-wrap:anywhere]">
                  {deletion.deletes.length === 0
                    ? s.deletesNone
                    : format(deletion.deletes.length === 1 ? s.deletesOne : s.deletesMany, { workspaces: names })}
                </p>
                {elsewhere && <p className="text-[0.875rem] leading-snug text-muted">{s.othersStay}</p>}
                <label htmlFor={field} className="mt-1 text-[0.8125rem] text-muted [overflow-wrap:anywhere]">
                  {format(s.typeEmail, { email })}
                </label>
                <input
                  id={field}
                  type="email"
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  maxLength={320}
                  className="h-11 min-w-0 rounded-[0.75rem] border-[1.5px] border-accent bg-bg px-3.5 text-[0.875rem] text-text outline-none"
                />
                {refusal && <Note refused text={refusal} />}
                <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={close}
                    className="studio-ghost inline-flex h-9.5 cursor-pointer items-center rounded-full border border-line px-4 text-[0.875rem] font-medium text-text"
                  >
                    {s.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={!confirmed || busy}
                    className="studio-btn inline-flex h-9.5 cursor-pointer items-center rounded-full bg-danger-solid px-4 text-[0.875rem] font-semibold text-on-danger hover:bg-danger-solid-hover disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? s.deleting : s.confirm}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </dialog>
    </>
  )
}
