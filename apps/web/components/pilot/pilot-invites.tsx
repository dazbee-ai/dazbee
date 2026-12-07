'use client'

// The admin page's Pending invites and Joined. A pending Dazbee invite shows in the Members part's invite
// row, with Copy link, Resend and Cancel. A person who joined shows with their email, name and the date they
// joined, and Remove, which asks first and then refuses their sign-in, keeping their designs. Why the API
// refused shows under each part's heading.
import { useState, useTransition } from 'react'

import type { DazbeeInvite, InvitedPerson } from '@dazbee/schema'

import { cancel, remove, resend } from '@/app/pilot/access/actions.ts'
import { ConfirmMenu } from '@/components/settings/confirm-menu.tsx'
import { Note } from '@/components/settings/note.tsx'
import { InviteRow } from '@/components/settings/pending-invites.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { MailIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function PendingDazbeeInvites({ invites }: { invites: DazbeeInvite[] }) {
  const t = useMessages().pilot
  const [refusal, setRefusal] = useState<string | null>(null)
  if (invites.length === 0 && !refusal) return null
  return (
    <div data-testid="pilot-pending" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="pilot-pending-title" className="text-[1.0625rem] font-semibold">
          {t.pending.title}
        </h2>
        <span className="font-mono text-caption text-muted">{invites.length}</span>
      </div>
      {refusal && <Note refused text={refusal} />}
      <ul aria-labelledby="pilot-pending-title" className="divide-y divide-line">
        {invites.map((each) => (
          <InviteRow
            key={each.id}
            invite={each}
            revoke={{ label: t.pending.cancel, labelFor: t.pending.cancelFor }}
            onResend={() => resend(each.id)}
            onRevoke={() => cancel(each.id)}
            onAct={() => setRefusal(null)}
            onRefused={(error) => setRefusal(format(t.refused, { email: each.email, error }))}
          />
        ))}
      </ul>
    </div>
  )
}

export function JoinedPeople({ people }: { people: InvitedPerson[] }) {
  const t = useMessages().pilot
  const [refusal, setRefusal] = useState<string | null>(null)
  return (
    <div data-testid="pilot-joined" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="pilot-joined-title" className="text-[1.0625rem] font-semibold">
          {t.joined.title}
        </h2>
        <span className="font-mono text-caption text-muted">{people.length}</span>
      </div>
      {refusal && <Note refused text={refusal} />}
      {people.length === 0 ? (
        <p className="mt-2 text-label text-muted">{t.joined.empty}</p>
      ) : (
        <ul aria-labelledby="pilot-joined-title" className="divide-y divide-line">
          {people.map((each) => (
            <PersonRow
              key={each.id}
              person={each}
              onAct={() => setRefusal(null)}
              onRefused={(error) => setRefusal(format(t.refused, { email: each.email, error }))}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

/** One person who joined, with Remove. */
function PersonRow({
  person,
  onAct,
  onRefused,
}: {
  person: InvitedPerson
  onAct: () => void
  onRefused: (error: string) => void
}) {
  const w = useMessages().pilot.joined
  const locale = useLocale()
  const [busy, startTransition] = useTransition()
  // In UTC, so the server and the browser draw the same date.
  const since = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(person.at))
  function removePerson() {
    onAct()
    startTransition(async () => {
      const error = await remove(person.id)
      if (error) onRefused(error)
    })
  }
  return (
    <li
      data-person={person.email}
      aria-busy={busy || undefined}
      className="flex flex-wrap items-center gap-3 py-3.5 first:pt-3 last:pb-0"
    >
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-muted">
        <MailIcon size={16} />
      </span>
      <span className="flex min-w-0 flex-1 basis-56 flex-col leading-snug">
        <span title={person.email} className="truncate text-body text-text">
          <bdi>{person.email}</bdi>
        </span>
        <span className="font-mono text-caption text-muted [overflow-wrap:anywhere]">
          <time dateTime={person.at}>{format(w.since, { date: since })}</time>
          {person.name && (
            <>
              {' · '}
              {person.name}
            </>
          )}
        </span>
      </span>
      <ConfirmMenu
        trigger={
          <button
            type="button"
            disabled={busy}
            aria-label={format(w.removeFor, { email: person.email })}
            className={cn(
              buttonStyles({ variant: 'ghost', size: 'sm' }),
              'h-8 shrink-0 px-2 text-caption font-semibold text-text hovered:text-danger',
            )}
          >
            {w.remove}
          </button>
        }
        label={format(w.removeFor, { email: person.email })}
        question={w.question}
        confirm={w.remove}
        cancel={w.keep}
        danger
        onConfirm={removePerson}
      />
    </li>
  )
}
