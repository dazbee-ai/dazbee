// Studio Settings: 5-tab layout (You, Workspace, Members, Usage and billing, Notifications) backed
// by real workspace, member, agent, allowance, and preference routes.
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { DEFAULT_NOTIFICATION_PREFERENCES, type WorkspaceUsage } from '@dazbee/schema'

import { LibraryFrame, LibraryShell } from '@/components/library/library-shell.tsx'
import { AgentsPanel } from '@/components/settings/agents-panel.tsx'
import { AloneInviteCard, InviteForm } from '@/components/settings/invite-form.tsx'
import { MembersPanel } from '@/components/settings/members-panel.tsx'
import { NotificationsPanel } from '@/components/settings/notifications-panel.tsx'
import { PendingInvites } from '@/components/settings/pending-invites.tsx'
import { UsagePanel } from '@/components/settings/usage-panel.tsx'
import { YouPanel } from '@/components/settings/you-panel.tsx'
import { ArrowLeftIcon, CheckIcon } from '@/components/ui/icons.tsx'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { brandWords, type Messages } from '@/lib/i18n/index.ts'
import { getLocale, getMessages } from '@/lib/i18n/server.ts'
import { initialsOf } from '@/lib/initials.ts'
import { mcpAddress } from '@/lib/mcp-address.ts'
import { getAccountDeletion } from '@/lib/server/account.ts'
import { listAgentAccesses } from '@/lib/server/agents.ts'
import { getAccess, getMe, getWorkspace, getWorkspaceUsage, listBrands, updateWorkspace } from '@/lib/server/api.ts'
import { listInvites, listMembers } from '@/lib/server/members.ts'
import { getNotificationPreferences } from '@/lib/server/projects.ts'
import { canInvite, canRenameWorkspace } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

const TABS = ['you', 'workspace', 'members', 'usage', 'notifications'] as const
type SettingsTab = (typeof TABS)[number]

const EMPTY_USAGE: WorkspaceUsage = { percentUsed: 0, resetsAt: null }

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>
  searchParams: Promise<{ saved?: string; brand?: string; tab?: string; from?: string }>
}) {
  const [{ workspaceId }, { saved, brand, tab, from }] = await Promise.all([params, searchParams])
  const activeTab: SettingsTab = TABS.find((t) => t === tab) ?? (saved === 'name' ? 'workspace' : 'you')
  const accessRead = getAccess(workspaceId)
  const [
    locale,
    t,
    workspace,
    brands,
    me,
    { role, limited },
    members,
    invites,
    deletion,
    accesses,
    usage,
    notifPrefs,
    requestHeaders,
  ] = await Promise.all([
    getLocale(),
    getMessages(),
    getWorkspace(workspaceId),
    listBrands(workspaceId),
    getMe(),
    accessRead,
    listMembers(workspaceId),
    accessRead.then(({ role }) => (canInvite(role) ? listInvites(workspaceId) : null)),
    getAccountDeletion(),
    listAgentAccesses(workspaceId),
    getWorkspaceUsage(workspaceId).catch(() => EMPTY_USAGE),
    getNotificationPreferences().catch(() => DEFAULT_NOTIFICATION_PREFERENCES),
    headers(),
  ])
  const here = workspacePath(workspaceId, 'settings')
  const safeFrom = from && from.startsWith('/w/') && !from.startsWith('//') && !from.startsWith(here) ? from : undefined

  const tabHref = (next: SettingsTab) => {
    const query = new URLSearchParams()
    query.set('tab', next)
    if (brand) query.set('brand', brand)
    if (safeFrom) query.set('from', safeFrom)
    return `${here}?${query.toString()}`
  }

  async function rename(form: FormData) {
    'use server'
    const name = String(form.get('name') ?? '').trim()
    if (!name) redirect(`${here}?tab=workspace`)
    await updateWorkspace(workspaceId, { name: name.slice(0, 120) })
    redirect(`${here}?tab=workspace&saved=name`)
  }

  const sidebarBrand = brands.some((b) => b.id === brand) ? brand : undefined
  const backHref = safeFrom ?? (sidebarBrand ? brandPath(workspaceId, sidebarBrand) : workspacePath(workspaceId))
  const isAlone = members.length === 1 && invites !== null && invites.length === 0
  const soleMember = isAlone ? members[0] : undefined
  const soleName = soleMember ? soleMember.name || soleMember.email : me.name || me.email

  return (
    <LibraryFrame words={brandWords(t)} workspaceId={workspaceId} brandId={sidebarBrand}>
      <LibraryShell>
        <div className="mx-auto flex w-full max-w-250 flex-col gap-6">
          <div className="flex flex-col items-start gap-2">
            <Link
              href={backHref}
              data-testid="settings-back"
              className="studio-ghost -ms-2 inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-small font-medium text-muted hover:text-text"
            >
              <ArrowLeftIcon aria-hidden className="size-4 rtl:rotate-180" />
              {t.home.back}
            </Link>
            <h1
              className="font-display text-[2rem] leading-[1.15] font-medium tracking-[-0.035em] text-text sm:text-[2.5rem] sm:leading-[2.875rem]"
              style={{ fontStretch: '96%' }}
            >
              {t.settings.title}
            </h1>
          </div>

          <div className="grid gap-8 md:grid-cols-[200px_minmax(0,1fr)] md:items-start">
            <nav
              aria-label={t.settings.tabs.label}
              className="flex gap-1 overflow-x-auto md:flex-col md:gap-0.5 md:overflow-visible"
            >
              {TABS.map((id) => {
                const current = activeTab === id
                return (
                  <Link
                    key={id}
                    href={tabHref(id)}
                    scroll={false}
                    aria-current={current ? 'page' : undefined}
                    data-testid={`settings-tab-${id}`}
                    className={cn(
                      'flex h-10 shrink-0 items-center rounded-[0.75rem] px-3 text-[0.875rem] whitespace-nowrap transition-colors',
                      current ? 'bg-accent-soft font-semibold text-accent-text' : 'studio-ghost font-medium text-muted',
                    )}
                  >
                    {t.settings.tabs[id]}
                  </Link>
                )
              })}
            </nav>

            <div className="flex min-w-0 max-w-190 flex-col gap-4">
              {activeTab === 'you' && (
                <YouPanel
                  t={t}
                  name={me.name}
                  email={me.email}
                  workspaces={me.workspaces}
                  currentId={workspaceId}
                  deletion={deletion}
                />
              )}

              {activeTab === 'workspace' && (
                <div data-testid="workspace-panel" className="flex flex-col gap-4">
                  <section
                    aria-labelledby="workspace-name-title"
                    className="rounded-[1.25rem] border border-line bg-card p-5"
                  >
                    <h2
                      id="workspace-name-title"
                      className="text-[1.0625rem] font-semibold tracking-[-0.015em] text-text"
                    >
                      {t.settings.workspaceName}
                    </h2>
                    {canRenameWorkspace(role) ? (
                      <RenameForm t={t} name={workspace.name} saved={saved === 'name'} action={rename} />
                    ) : (
                      <p className="mt-3 text-[0.9375rem] font-medium text-text" data-testid="workspace-name">
                        {workspace.name}
                      </p>
                    )}
                  </section>
                  <AgentsPanel
                    workspaceId={workspaceId}
                    accesses={accesses}
                    brands={brands}
                    address={mcpAddress(requestHeaders)}
                  />
                </div>
              )}

              {activeTab === 'members' && (
                <div data-testid="members-section" className="flex flex-col gap-4">
                  {isAlone && soleMember ? (
                    <>
                      <AloneInviteCard workspaceId={workspaceId} viewerInitials={initialsOf(soleName)} />
                      <section className="flex items-center gap-3 rounded-[1.25rem] border border-line bg-card px-5 py-4">
                        <span
                          aria-hidden
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold text-on-accent"
                        >
                          {initialsOf(soleName)}
                        </span>
                        <div className="min-w-0 flex-1 leading-snug">
                          <p className="truncate text-[0.875rem] font-medium text-text">
                            {soleName} <span className="font-normal text-muted">{t.settings.youSuffix}</span>
                          </p>
                          {soleMember.name && (
                            <p className="truncate text-[0.8125rem] text-muted">{soleMember.email}</p>
                          )}
                        </div>
                        <span className="inline-flex h-8.5 shrink-0 items-center rounded-full border border-line px-3.5 text-[0.8125rem] font-medium text-text">
                          {t.settings.roles[soleMember.role]}
                        </span>
                      </section>
                    </>
                  ) : (
                    <>
                      <MembersPanel
                        workspaceId={workspaceId}
                        workspaceName={workspace.name}
                        members={members}
                        brands={brands}
                        viewerId={me.id}
                        viewerRole={role}
                        viewerLimited={limited}
                      />
                      {invites && (
                        <>
                          <InviteForm
                            workspaceId={workspaceId}
                            brands={brands}
                            fromBrand={brands.find((each) => each.id === brand)?.id}
                          />
                          {invites.length > 0 && (
                            <PendingInvites workspaceId={workspaceId} invites={invites} brands={brands} />
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab === 'usage' && (
                <UsagePanel
                  t={t}
                  locale={locale}
                  percentUsed={usage.percentUsed}
                  resetsAt={usage.resetsAt}
                  byAction={usage.byAction}
                  memberCount={members.length}
                  brandCount={brands.length}
                />
              )}

              {activeTab === 'notifications' && <NotificationsPanel initial={notifPrefs} />}
            </div>
          </div>
        </div>
      </LibraryShell>
    </LibraryFrame>
  )
}

function RenameForm({
  t,
  name,
  saved,
  action,
}: {
  t: Messages
  name: string
  saved: boolean
  action: (form: FormData) => Promise<void>
}) {
  return (
    <form action={action} className="mt-3.5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          id="workspace-name"
          name="name"
          required
          maxLength={120}
          defaultValue={name}
          aria-label={t.settings.workspaceName}
          autoComplete="organization"
          className="h-11 min-w-0 flex-1 basis-56 rounded-full border border-line bg-bg px-4 text-[0.875rem] text-text outline-none hover:border-line-strong focus:border-[1.5px] focus:border-accent"
        />
        <button
          type="submit"
          className="studio-btn inline-flex h-11 cursor-pointer items-center rounded-full bg-accent-solid px-5.5 text-[0.875rem] font-semibold text-on-accent hovered:bg-accent-solid-hover"
        >
          {t.settings.save}
        </button>
      </div>
      {saved && <Saved label={t.settings.saved} />}
    </form>
  )
}

function Saved({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted">
      <CheckIcon size={15} weight="bold" aria-hidden className="text-success" />
      {label}
    </span>
  )
}
