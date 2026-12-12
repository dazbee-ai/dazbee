// Studio Settings: single scrollable page with a sticky section nav on the left (You, Preferences,
// Workspace, Members, Usage and billing, Notifications) backed by real workspace, member, agent,
// allowance, and preference routes.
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
import { PreferencesPanel } from '@/components/settings/preferences-panel.tsx'
import { RenameWorkspace } from '@/components/settings/rename-workspace.tsx'
import { SettingsNav } from '@/components/settings/settings-nav.tsx'
import { UsagePanel } from '@/components/settings/usage-panel.tsx'
import { YouPanel } from '@/components/settings/you-panel.tsx'
import { ArrowLeftIcon } from '@/components/ui/icons.tsx'
import { PAGE_TITLE, SECTION_TITLE } from '@/components/ui/looks.ts'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { brandWords } from '@/lib/i18n/index.ts'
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

const SECTIONS = ['you', 'preferences', 'workspace', 'members', 'usage', 'notifications'] as const
type SettingsSection = (typeof SECTIONS)[number]

const EMPTY_USAGE: WorkspaceUsage = { percentUsed: 0, resetsAt: null }

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>
  searchParams: Promise<{ saved?: string; brand?: string; tab?: string; from?: string }>
}) {
  const [{ workspaceId }, { saved, brand, tab, from }] = await Promise.all([params, searchParams])
  const initialSection: SettingsSection | undefined =
    SECTIONS.find((section) => section === tab) ?? (saved === 'name' ? 'workspace' : undefined)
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

  async function rename(form: FormData) {
    'use server'
    const nextParams = new URLSearchParams({ tab: 'workspace' })
    if (brand) nextParams.set('brand', brand)
    if (safeFrom) nextParams.set('from', safeFrom)
    const name = String(form.get('name') ?? '').trim()
    if (!name) redirect(`${here}?${nextParams.toString()}`)
    await updateWorkspace(workspaceId, { name: name.slice(0, 120) })
    nextParams.set('saved', 'name')
    redirect(`${here}?${nextParams.toString()}`)
  }

  const sidebarBrand = brands.some((b) => b.id === brand) ? brand : undefined
  const backHref = safeFrom ?? (sidebarBrand ? brandPath(workspaceId, sidebarBrand) : workspacePath(workspaceId))
  const isAlone = members.length === 1 && invites !== null && invites.length === 0
  const soleMember = isAlone ? members[0] : undefined
  const soleName = soleMember ? soleMember.name || soleMember.email : me.name || me.email
  const navItems = SECTIONS.map((id) => ({ id, label: t.settings.tabs[id] }))

  return (
    <LibraryFrame words={brandWords(t)} workspaceId={workspaceId} brandId={sidebarBrand}>
      <LibraryShell>
        <div className="flex w-full max-w-[78rem] flex-col gap-6">
          <div className="flex flex-col items-start gap-2">
            <Link
              href={backHref}
              data-testid="settings-back"
              className="studio-ghost -ms-2 inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-small font-medium text-muted hover:text-text"
            >
              <ArrowLeftIcon aria-hidden className="size-4 rtl:rotate-180" />
              {t.home.back}
            </Link>
            <h1 className={PAGE_TITLE}>{t.settings.title}</h1>
          </div>

          <div className="grid gap-8 md:grid-cols-[200px_minmax(0,1fr)] md:items-start">
            <SettingsNav label={t.settings.tabs.label} items={navItems} initialSection={initialSection} />

            <div className="flex min-w-0 max-w-[58rem] flex-col gap-10 pb-16">
              <section
                id="settings-you"
                aria-labelledby="settings-heading-you"
                className="flex scroll-mt-10 flex-col gap-4"
              >
                <h2 id="settings-heading-you" className={SECTION_TITLE}>
                  {t.settings.tabs.you}
                </h2>
                <YouPanel
                  t={t}
                  name={me.name}
                  email={me.email}
                  workspaces={me.workspaces}
                  currentId={workspaceId}
                  deletion={deletion}
                />
              </section>

              <section
                id="settings-preferences"
                aria-labelledby="settings-heading-preferences"
                className="flex scroll-mt-10 flex-col gap-4 border-t border-line pt-8"
              >
                <h2 id="settings-heading-preferences" className={SECTION_TITLE}>
                  {t.settings.tabs.preferences}
                </h2>
                <PreferencesPanel t={t} />
              </section>

              <section
                id="settings-workspace"
                aria-labelledby="settings-heading-workspace"
                className="flex scroll-mt-10 flex-col gap-4 border-t border-line pt-8"
              >
                <h2 id="settings-heading-workspace" className={SECTION_TITLE}>
                  {t.settings.tabs.workspace}
                </h2>
                <div data-testid="workspace-panel" className="flex flex-col gap-4">
                  <section
                    aria-labelledby="workspace-name-title"
                    className="rounded-[1.25rem] border border-line bg-card p-5"
                  >
                    <h3 id="workspace-name-title" className="text-lead font-semibold tracking-[-0.015em] text-text">
                      {t.settings.workspaceName}
                    </h3>
                    {canRenameWorkspace(role) ? (
                      <RenameWorkspace name={workspace.name} saved={saved === 'name'} action={rename} />
                    ) : (
                      <p className="mt-3 text-ctl font-medium text-text" data-testid="workspace-name">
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
              </section>

              <section
                id="settings-members"
                aria-labelledby="settings-heading-members"
                className="flex scroll-mt-10 flex-col gap-4 border-t border-line pt-8"
              >
                <h2 id="settings-heading-members" className={SECTION_TITLE}>
                  {t.settings.tabs.members}
                </h2>
                <div data-testid="members-section" className="flex flex-col gap-4">
                  {isAlone && soleMember ? (
                    <>
                      <AloneInviteCard workspaceId={workspaceId} viewerInitials={initialsOf(soleName)} />
                      <section className="flex items-center gap-3 rounded-[1.25rem] border border-line bg-card px-5 py-4">
                        <span
                          aria-hidden
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-small font-semibold text-on-accent"
                        >
                          {initialsOf(soleName)}
                        </span>
                        <div className="min-w-0 flex-1 leading-snug">
                          <p className="truncate text-body font-medium text-text">
                            {soleName} <span className="font-normal text-muted">{t.settings.youSuffix}</span>
                          </p>
                          {soleMember.name && <p className="truncate text-small text-muted">{soleMember.email}</p>}
                        </div>
                        <span className="inline-flex h-8.5 shrink-0 items-center rounded-full border border-line px-3.5 text-small font-medium text-text">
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
              </section>

              <section
                id="settings-usage"
                aria-labelledby="settings-heading-usage"
                className="flex scroll-mt-10 flex-col gap-4 border-t border-line pt-8"
              >
                <h2 id="settings-heading-usage" className={SECTION_TITLE}>
                  {t.settings.tabs.usage}
                </h2>
                <UsagePanel
                  t={t}
                  locale={locale}
                  percentUsed={usage.percentUsed}
                  resetsAt={usage.resetsAt}
                  byAction={usage.byAction}
                  memberCount={members.length}
                  brandCount={brands.length}
                />
              </section>

              <section
                id="settings-notifications"
                aria-labelledby="settings-heading-notifications"
                className="flex scroll-mt-10 flex-col gap-4 border-t border-line pt-8"
              >
                <h2 id="settings-heading-notifications" className={SECTION_TITLE}>
                  {t.settings.tabs.notifications}
                </h2>
                <NotificationsPanel initial={notifPrefs} />
              </section>

              <Link href="/notices" className="self-start px-1 text-ctl-sm text-muted hover:text-text hover:underline">
                {t.settings.notices}
              </Link>
            </div>
          </div>
        </div>
      </LibraryShell>
    </LibraryFrame>
  )
}
