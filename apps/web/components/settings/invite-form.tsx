'use client'

// Settings → Members' Invite card (`InviteForm`) and alone-state hero card (`AloneInviteCard`):
// invites an email with a role (Admin, Editor, Reviewer) and optional brand selection, submitting as
// POST via the server action after scripts load.
import { startTransition, useActionState, useState, useSyncExternalStore } from 'react'

import { type BrandSummary, INVITE_ROLES, type InviteRole } from '@dazbee/schema'

import { invite, type InviteAnswer } from '@/app/w/[workspaceId]/(account)/settings/actions.ts'
import { CheckIcon, MailIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { canLimit } from '@/lib/settings-rights.ts'

import { BrandsChoice, type BrandsPick } from './brands-choice.tsx'

const subscribeNever = () => () => {}

export function InviteForm({
  workspaceId,
  brands,
  fromBrand,
}: {
  workspaceId: string
  brands: BrandSummary[]
  fromBrand?: string | undefined
}) {
  const t = useMessages().settings
  const w = t.invite
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InviteRole>('editor')
  const [pick, setPick] = useState<BrandsPick>(() =>
    fromBrand ? { all: false, ticked: [fromBrand] } : { all: true, ticked: [] },
  )
  const [answer, send, sending] = useActionState<InviteAnswer, FormData>(async (before, form) => {
    const answered = await invite(workspaceId, before, form)
    if (answered && 'sent' in answered) setEmail('')
    return answered
  }, null)
  const shown = answer && ('error' in answer || !email) ? answer : null
  const loaded = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  )
  const emailRefused = shown !== null && 'error' in shown && shown.field !== 'brands'

  return (
    <section className="rounded-[1.25rem] border border-line bg-card p-5">
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          startTransition(() => send(form))
        }}
        aria-labelledby="invite-title"
        data-testid="invite-form"
        className="flex flex-col gap-3"
      >
        <h2 id="invite-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {w.title}
        </h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 flex-1 basis-60">
            <MailIcon
              size={16}
              aria-hidden
              className="pointer-events-none absolute top-1/2 inset-s-3.5 -translate-y-1/2 text-muted"
            />
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label={w.email}
              placeholder={w.emailPlaceholder}
              autoComplete="off"
              aria-invalid={emailRefused || undefined}
              aria-describedby={shown && (emailRefused || !('error' in shown)) ? 'invite-answer' : undefined}
              className="h-11 w-full rounded-full border border-line bg-bg ps-10 pe-4 text-[0.875rem] text-text outline-none hover:border-line-strong focus:border-[1.5px] focus:border-accent"
            />
          </div>
          <input type="hidden" name="role" value={role} />
          <RadioGroup
            label={w.role}
            options={INVITE_ROLES}
            value={role}
            onPick={setRole}
            className="inline-grid h-11 grid-flow-col items-center gap-0.5 rounded-full bg-surface p-1"
          >
            {INVITE_ROLES.map((each) => (
              <Radio
                key={each}
                value={each}
                className="grid h-9 cursor-pointer place-items-center rounded-full px-3.5 text-[0.8125rem] font-medium text-muted transition-colors hover:text-text aria-checked:bg-accent-soft aria-checked:font-semibold aria-checked:text-accent-text"
              >
                {t.roles[each]}
              </Radio>
            ))}
          </RadioGroup>
          <button
            type="submit"
            disabled={sending || !loaded}
            className="studio-btn inline-flex h-11 shrink-0 cursor-pointer items-center rounded-full bg-accent-solid px-5.5 text-[0.875rem] font-semibold text-on-accent hovered:bg-accent-solid-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? w.sending : w.send}
          </button>
        </div>
        <p className="text-[0.8125rem] text-muted">{w.roleHints[role]}</p>
        {canLimit(role) && (
          <>
            <input type="hidden" name="brands" value={pick.all ? 'all' : 'chosen'} />
            {pick.ticked.map((id) => (
              <input key={id} type="hidden" name="brand" value={id} />
            ))}
            <BrandsChoice brands={brands} pick={pick} onPick={setPick} />
          </>
        )}
        {shown && <Answer answer={shown} sentWords={w.sent} />}
      </form>
    </section>
  )
}

/** Hero invite card shown when the viewer is the sole member with no pending invites yet. */
export function AloneInviteCard({ workspaceId, viewerInitials }: { workspaceId: string; viewerInitials: string }) {
  const t = useMessages().settings
  const w = t.invite
  const [email, setEmail] = useState('')
  const [answer, send, sending] = useActionState<InviteAnswer, FormData>(async (before, form) => {
    const answered = await invite(workspaceId, before, form)
    if (answered && 'sent' in answered) setEmail('')
    return answered
  }, null)
  const shown = answer && ('error' in answer || !email) ? answer : null
  const loaded = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  )

  return (
    <section
      aria-labelledby="alone-invite-title"
      data-testid="members-alone"
      className="flex flex-col items-center gap-7 rounded-[1.25rem] border border-line bg-card p-6 sm:flex-row"
    >
      <AloneIllustration initials={viewerInitials} />
      <div className="min-w-0 flex-1">
        <h2 id="alone-invite-title" className="text-[1.25rem] font-semibold tracking-[-0.02em] text-text">
          {t.alone.title}
        </h2>
        <p className="mt-1 text-[0.875rem] text-muted">{t.alone.subtitle}</p>
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            startTransition(() => send(form))
          }}
          data-testid="invite-form"
          className="mt-4 flex flex-col gap-2.5"
        >
          <input type="hidden" name="role" value="editor" />
          <input type="hidden" name="brands" value="all" />
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-0 flex-1 basis-52">
              <MailIcon
                size={16}
                aria-hidden
                className="pointer-events-none absolute top-1/2 inset-s-3.5 -translate-y-1/2 text-muted"
              />
              <input
                name="email"
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-label={w.email}
                placeholder={w.emailPlaceholder}
                autoComplete="off"
                className="h-11 w-full rounded-full border-[1.5px] border-accent bg-bg ps-10 pe-4 text-[0.875rem] text-text outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={sending || !loaded}
              className="studio-btn inline-flex h-11 shrink-0 cursor-pointer items-center rounded-full bg-accent-solid px-5.5 text-[0.875rem] font-semibold text-on-accent hovered:bg-accent-solid-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? w.sending : w.send}
            </button>
          </div>
          {shown && <Answer answer={shown} sentWords={w.sent} />}
        </form>
      </div>
    </section>
  )
}

function AloneIllustration({ initials }: { initials: string }) {
  return (
    <svg width="240" height="150" viewBox="0 0 240 150" aria-hidden="true" className="block shrink-0 overflow-visible">
      <rect x="14" y="15" width="211" height="126" rx="30" style={{ fill: 'var(--surface)' }} />
      <circle cx="206" cy="30" r="14" style={{ fill: 'var(--accent)' }} />
      <rect x="193" y="16" width="27" height="27" fill="none" strokeWidth="1.2" style={{ stroke: 'var(--accent)' }} />
      <rect
        x="189.5"
        y="12.5"
        width="7"
        height="7"
        strokeWidth="1.4"
        style={{ fill: 'var(--bg)', stroke: 'var(--accent)' }}
      />
      <rect
        x="216.5"
        y="12.5"
        width="7"
        height="7"
        strokeWidth="1.4"
        style={{ fill: 'var(--bg)', stroke: 'var(--accent)' }}
      />
      <rect
        x="189.5"
        y="39.5"
        width="7"
        height="7"
        strokeWidth="1.4"
        style={{ fill: 'var(--bg)', stroke: 'var(--accent)' }}
      />
      <rect
        x="216.5"
        y="39.5"
        width="7"
        height="7"
        strokeWidth="1.4"
        style={{ fill: 'var(--bg)', stroke: 'var(--accent)' }}
      />
      <rect
        x="7"
        y="87"
        width="33"
        height="33"
        rx="8"
        transform="rotate(-10 24 103)"
        style={{ fill: 'var(--highlight-cell)' }}
      />
      <path d="M202 135 l18 -30 l18 30Z" style={{ fill: 'var(--line-strong)', opacity: 0.7 }} />
      <rect x="29" y="21" width="38" height="8" rx="4" style={{ fill: 'var(--line-strong)', opacity: 0.8 }} />
      <circle cx="64" cy="75" r="26" strokeWidth="4" style={{ fill: 'var(--accent)', stroke: 'var(--card)' }} />
      <text x="64" y="81" textAnchor="middle" style={{ fill: 'var(--on-accent)', fontWeight: 600, fontSize: 15 }}>
        {initials}
      </text>
      <circle cx="108" cy="75" r="26" strokeWidth="4" style={{ fill: 'var(--text)', stroke: 'var(--card)' }} />
      <path d="M108 69 v12 M102 75 h12" strokeWidth="2.2" strokeLinecap="round" style={{ stroke: 'var(--bg)' }} />
      <circle
        cx="152"
        cy="75"
        r="26"
        strokeWidth="1.6"
        strokeDasharray="5 4"
        style={{ fill: 'var(--card)', stroke: 'var(--accent)' }}
      />
      <path d="M152 66 v18 M143 75 h18" strokeWidth="2.2" strokeLinecap="round" style={{ stroke: 'var(--accent)' }} />
      <path
        d="M190 38 L191.96 43.04 L197 45 L191.96 46.96 L190 52 L188.04 46.96 L183 45 L188.04 43.04Z"
        style={{ fill: 'var(--accent)' }}
      />
    </svg>
  )
}

function Answer({ answer, sentWords }: { answer: NonNullable<InviteAnswer>; sentWords: string }) {
  const refused = 'error' in answer
  return (
    <p
      id="invite-answer"
      role={refused ? 'alert' : 'status'}
      data-testid="invite-answer"
      className={cn(
        'flex min-w-0 items-center gap-1.5 text-[0.8125rem] [overflow-wrap:anywhere]',
        refused ? 'text-danger' : 'text-muted',
      )}
    >
      {refused ? (
        <WarningCircleIcon size={16} weight="bold" aria-hidden className="shrink-0" />
      ) : (
        <CheckIcon size={16} weight="bold" aria-hidden className="shrink-0 text-success" />
      )}
      <span className="min-w-0">{refused ? answer.error : format(sentWords, { email: answer.sent })}</span>
    </p>
  )
}
