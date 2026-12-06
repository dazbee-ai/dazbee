// Settings' You tab: identity card, Look and language card, Your workspaces card with Leave,
// dashed Delete account card opening its confirmation modal, and third-party notices link.
import Link from 'next/link'

import type { AccountDeletion, Me } from '@dazbee/schema'

import { LocaleSwitch } from '@/components/library/locale-switch.tsx'
import { ThemeSwitch } from '@/components/library/theme-switch.tsx'
import { workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { format, type Messages } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { canLeave } from '@/lib/settings-rights.ts'

import { DeleteAccount } from './delete-account.tsx'
import { LeaveWorkspace } from './leave-workspace.tsx'

export function YouPanel({
  t,
  name,
  email,
  workspaces,
  currentId,
  deletion,
}: {
  t: Messages
  name: string
  email: string
  workspaces: Me['workspaces']
  currentId: string
  deletion: AccountDeletion
}) {
  const s = t.settings
  const displayName = name || email
  const countLabel =
    workspaces.length === 1 ? s.workspaceCountOne : format(s.workspaceCountMany, { n: workspaces.length })

  return (
    <div data-testid="you-panel" className="flex flex-col gap-4">
      <section className="flex items-center gap-3.5 rounded-[1.25rem] border border-line bg-card p-5">
        <span
          aria-hidden
          className="grid size-13 shrink-0 place-items-center rounded-full bg-accent text-[0.9375rem] font-semibold text-on-accent"
        >
          {initialsOf(displayName)}
        </span>
        <div className="min-w-0 flex-1 leading-snug">
          <p className="truncate text-[0.9375rem] font-medium text-text">{displayName}</p>
          {name && <p className="truncate text-[0.8125rem] text-muted">{email}</p>}
        </div>
      </section>

      <section aria-labelledby="look-language-title" className="rounded-[1.25rem] border border-line bg-card p-5">
        <h2 id="look-language-title" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
          {s.lookAndLanguage}
        </h2>
        <div className="mt-1 flex flex-col divide-y divide-line">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <span className="text-[0.875rem] text-text">{t.language.label}</span>
            <LocaleSwitch />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3.5">
            <span className="text-[0.875rem] text-text">{t.theme.label}</span>
            <ThemeSwitch />
          </div>
        </div>
      </section>

      <section aria-labelledby="your-workspaces" className="rounded-[1.25rem] border border-line bg-card p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="your-workspaces" className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text">
            {s.yourWorkspaces}
          </h2>
          <span className="font-mono text-[0.75rem] text-muted tabular-nums">{countLabel}</span>
        </div>
        <ul aria-labelledby="your-workspaces" className="mt-1 flex flex-col divide-y divide-line">
          {workspaces.map((workspace) => {
            const on = workspace.id === currentId.toLowerCase()
            const leavable = canLeave(workspace.role)
            const initial = (workspace.name.trim()[0] ?? 'W').toUpperCase()
            return (
              <li key={workspace.id} className="flex flex-wrap items-center gap-3 py-3.5 last:pb-0">
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-[0.5625rem] bg-text text-[0.8125rem] font-bold text-bg"
                >
                  {initial}
                </span>
                <Link
                  href={workspacePath(workspace.id)}
                  aria-current={on ? 'true' : undefined}
                  data-workspace={workspace.id}
                  className="group min-w-0 flex-1 leading-snug"
                >
                  <span
                    className={cn(
                      'block truncate text-[0.875rem] text-text group-hover:underline',
                      on ? 'font-semibold' : 'font-medium',
                    )}
                  >
                    {workspace.name}
                  </span>
                  <span className="block truncate text-[0.8125rem] text-muted">
                    {s.roles[workspace.role]}
                    {!leavable && ` · ${s.leave.ownerNote}`}
                  </span>
                </Link>
                {leavable ? (
                  <LeaveWorkspace workspace={workspace} />
                ) : (
                  <span
                    aria-disabled="true"
                    className="inline-flex h-8.5 shrink-0 items-center rounded-full border border-line px-3.5 text-[0.8125rem] font-medium text-muted opacity-50 select-none"
                  >
                    {s.leave.leave}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <DeleteAccount
        workspaceId={currentId}
        email={email}
        deletion={deletion}
        elsewhere={workspaces.some((workspace) => !deletion.deletes.some((deleted) => deleted.id === workspace.id))}
      />

      <p className="px-1 text-[0.8125rem] text-muted">
        {s.notices}{' '}
        <Link href="/notices" className="font-medium text-text hover:underline">
          {s.noticesOpen}
        </Link>
      </p>
    </div>
  )
}
