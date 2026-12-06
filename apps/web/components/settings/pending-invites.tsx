'use client'

// Settings → Members' Pending invites card: dashed circular mail icon, email, mono role & expiry
// line, and Copy link / Resend / Revoke inline actions. `InviteRow` is also shared by early-access admin.
import { type ReactNode, useState, useTransition } from 'react'

import type { BrandSummary, Invite } from '@dazbee/schema'

import { resend, revoke } from '@/app/w/[workspaceId]/(account)/settings/actions.ts'
import { MailIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { canLimit } from '@/lib/settings-rights.ts'

import { brandsLabel } from './brands-choice.tsx'
import { Note } from './note.tsx'

export interface RowInvite {
  id: string
  email: string
  expiresAt: string
  link: string
}

type Answer = { done: string } | { link: string }

export function PendingInvites({
  workspaceId,
  invites,
  brands,
}: {
  workspaceId: string
  invites: Invite[]
  brands: BrandSummary[]
}) {
  const t = useMessages().settings
  const [refusal, setRefusal] = useState<string | null>(null)
  if (invites.length === 0 && !refusal) return null
  return (
    <section
      aria-labelledby="pending-title"
      data-testid="pending-invites"
      className="rounded-[1.25rem] border border-line bg-card p-5"
    >
      <h2 id="pending-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
        {t.pending.title}
      </h2>
      {refusal && <Note refused text={refusal} />}
      <ul aria-labelledby="pending-title" className="mt-2 flex flex-col divide-y divide-line">
        {invites.map((each) => (
          <InviteRow
            key={each.id}
            invite={each}
            detail={
              <>
                {t.roles[each.role]}
                {canLimit(each.role) && ` · ${brandsLabel(each.brandIds, brands, t.brands)}`} ·{' '}
              </>
            }
            revoke={{ label: t.pending.revoke, labelFor: t.pending.revokeFor }}
            onResend={() => resend(workspaceId, each.id)}
            onRevoke={() => revoke(workspaceId, each.id)}
            onAct={() => setRefusal(null)}
            onRefused={(error) => setRefusal(format(t.pending.refused, { email: each.email, error }))}
          />
        ))}
      </ul>
    </section>
  )
}

export function InviteRow({
  invite,
  detail,
  revoke: revokeWords,
  onResend,
  onRevoke,
  onAct,
  onRefused,
}: {
  invite: RowInvite
  detail?: ReactNode
  revoke: { label: string; labelFor: string }
  onResend: () => Promise<string | null>
  onRevoke: () => Promise<string | null>
  onAct: () => void
  onRefused: (error: string) => void
}) {
  const t = useMessages().settings
  const p = t.pending
  const locale = useLocale()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [busy, startTransition] = useTransition()
  // In UTC, so the server and the browser draw the same date.
  const expires = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(invite.expiresAt),
  )

  function copy() {
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(invite.link))
      .then(
        () => setAnswer({ done: p.copied }),
        () => setAnswer({ link: invite.link }),
      )
  }
  function act(change: () => Promise<string | null>, done: string | null) {
    setAnswer(null)
    onAct()
    startTransition(async () => {
      const error = await change()
      if (error) onRefused(error)
      else if (done) setAnswer({ done })
    })
  }

  const action =
    'studio-ghost inline-flex h-8 cursor-pointer items-center rounded-full px-2.5 text-[0.8125rem] font-semibold text-text disabled:opacity-50'

  return (
    <li data-invite={invite.email} aria-busy={busy || undefined} className="flex flex-col gap-1.5 py-3.5 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-muted"
        >
          <MailIcon size={15} />
        </span>
        <span className="flex min-w-0 flex-1 basis-48 flex-col leading-snug">
          <span title={invite.email} className="truncate text-[0.875rem] font-medium text-text">
            {invite.email}
          </span>
          <span className="font-mono text-[0.75rem] text-muted [overflow-wrap:anywhere]">
            {detail}
            <time dateTime={invite.expiresAt}>{format(p.expires, { date: expires })}</time>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={copy}
            aria-label={format(p.copyLinkOf, { email: invite.email })}
            className={action}
          >
            {p.copyLink}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => act(onResend, p.resent)}
            aria-label={format(p.resendTo, { email: invite.email })}
            className={action}
          >
            {p.resend}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => act(onRevoke, null)}
            aria-label={format(revokeWords.labelFor, { email: invite.email })}
            className={cn(action, 'font-medium text-muted hover:text-danger')}
          >
            {revokeWords.label}
          </button>
        </span>
      </div>
      {answer && <RowAnswer answer={answer} linkLabel={format(p.copyLinkOf, { email: invite.email })} />}
    </li>
  )
}

function RowAnswer({ answer, linkLabel }: { answer: Answer; linkLabel: string }) {
  if ('link' in answer)
    return (
      <input
        name="invite-link"
        readOnly
        value={answer.link}
        aria-label={linkLabel}
        onFocus={(e) => e.currentTarget.select()}
        className="h-9 w-full rounded-[0.625rem] border border-line bg-bg px-3 font-mono text-[0.75rem] text-text outline-none focus:border-accent"
      />
    )
  return <Note text={answer.done} />
}
