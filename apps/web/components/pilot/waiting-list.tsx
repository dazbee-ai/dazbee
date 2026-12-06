'use client'

// The admin page's Waiting list: each request to join, newest first, with its name, company, email, note and
// date, and Invite, which sends its email a Dazbee invite and takes it off the list, and Dismiss, which
// deletes it. Why the API refused shows under the heading.
import { useState, useTransition } from 'react'

import type { AccessRequest } from '@dazbee/schema'

import { dismiss, inviteFromList } from '@/app/pilot/access/actions.ts'
import { Note } from '@/components/settings/note.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { MailIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function WaitingList({ requests }: { requests: AccessRequest[] }) {
  const t = useMessages().pilot
  const [refusal, setRefusal] = useState<string | null>(null)
  return (
    <div data-testid="waiting-list" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="waiting-title" className="text-[1.0625rem] font-semibold">
          {t.waiting.title}
        </h2>
        <span className="font-mono text-caption text-muted">{requests.length}</span>
      </div>
      {refusal && <Note refused text={refusal} />}
      {requests.length === 0 ? (
        <p className="mt-2 text-label text-muted">{t.waiting.empty}</p>
      ) : (
        <ul aria-labelledby="waiting-title" className="divide-y divide-line">
          {requests.map((each) => (
            <RequestRow
              key={each.id}
              request={each}
              onAct={() => setRefusal(null)}
              onRefused={(error) => setRefusal(format(t.refused, { email: each.email, error }))}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

/** One request, with Invite and Dismiss. */
function RequestRow({
  request,
  onAct,
  onRefused,
}: {
  request: AccessRequest
  onAct: () => void
  onRefused: (error: string) => void
}) {
  const w = useMessages().pilot.waiting
  const locale = useLocale()
  const [busy, startTransition] = useTransition()
  // In UTC, so the server and the browser draw the same date.
  const asked = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(request.requestedAt),
  )
  function act(change: () => Promise<string | null>) {
    onAct()
    startTransition(async () => {
      const error = await change()
      if (error) onRefused(error)
    })
  }
  const action = cn(buttonStyles({ variant: 'ghost', size: 'sm' }), 'h-8 px-2 text-caption font-semibold')
  const details = `${request.name} · ${request.company}`
  return (
    <li
      data-request={request.email}
      aria-busy={busy || undefined}
      className="flex flex-wrap items-center gap-3 py-3.5 first:pt-3 last:pb-0"
    >
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-muted">
        <MailIcon size={16} />
      </span>
      <span className="flex min-w-0 flex-1 basis-56 flex-col leading-snug">
        <span className="text-body text-text [overflow-wrap:anywhere]">
          <bdi>{request.email}</bdi>
        </span>
        <span className="font-mono text-caption text-muted [overflow-wrap:anywhere]">
          <time dateTime={request.requestedAt}>{format(w.asked, { date: asked })}</time>
        </span>
        {(request.name || request.company) && (
          <span className="text-caption text-muted [overflow-wrap:anywhere]">{details}</span>
        )}
        {request.note && (
          <span className="mt-0.5 text-caption whitespace-pre-line text-muted [overflow-wrap:anywhere]">
            {request.note}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => act(() => inviteFromList(request.id, request.email))}
          aria-label={format(w.inviteFor, { email: request.email })}
          className={cn(action, 'text-text')}
        >
          {w.invite}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => act(() => dismiss(request.id))}
          aria-label={format(w.dismissFor, { email: request.email })}
          className={cn(action, 'text-muted hovered:text-danger')}
        >
          {w.dismiss}
        </button>
      </span>
    </li>
  )
}
