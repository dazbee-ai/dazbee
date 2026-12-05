// Studio Settings (`mocks/15-settings`): 5-tab split (You, Workspace, Members, Usage and billing,
// Notifications) preserving every existing capability: Language, Theme, Leave workspace, Delete
// account, /notices, Workspace Rename, MCP AgentsPanel, MembersPanel with BrandsMenu, InviteForm
// with fromBrand, PendingInvites, real GET /usage allowance ruler, and persisted /me/preferences.
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { DEFAULT_NOTIFICATION_PREFERENCES } from '@dazbee/schema'

import { LibraryShell } from '@/components/library/library-shell.tsx'
import { AgentsPanel } from '@/components/settings/agents-panel.tsx'
import { InviteForm } from '@/components/settings/invite-form.tsx'
import { MembersPanel } from '@/components/settings/members-panel.tsx'
import { NotificationsPanel } from '@/components/settings/notifications-panel.tsx'
import { PendingInvites } from '@/components/settings/pending-invites.tsx'
import { UsagePanel } from '@/components/settings/usage-panel.tsx'
import { YouPanel } from '@/components/settings/you-panel.tsx'
import { CheckIcon } from '@/components/ui/icons.tsx'
import { workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { showsBrandList } from '@/lib/home.ts'
import { brandWords, type Messages } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'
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

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>
  searchParams: Promise<{ saved?: string; brand?: string; tab?: string }>
}) {
  const [{ workspaceId }, { saved, brand, tab }] = await Promise.all([params, searchParams])
  const activeTab: SettingsTab = TABS.find((t) => t === tab) ?? (saved === 'name' ? 'workspace' : 'you')
  const accessRead = getAccess(workspaceId)
  const [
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
    getMessages(),
    getWorkspace(workspaceId),
    listBrands(workspaceId),
    getMe(),
    accessRead,
    listMembers(workspaceId),
    accessRead.then(({ role }) => (canInvite(role) ? listInvites(workspaceId) : null)),
    getAccountDeletion(),
    listAgentAccesses(workspaceId),
    getWorkspaceUsage(workspaceId).catch(() => ({ percentUsed: 0 })),
    getNotificationPreferences().catch(() => DEFAULT_NOTIFICATION_PREFERENCES),
    headers(),
  ])
  const here = workspacePath(workspaceId, 'settings')
  const tabHref = (next: SettingsTab) => {
    const query = new URLSearchParams()
    query.set('tab', next)
    if (brand) query.set('brand', brand)
    return `${here}?${query.toString()}`
  }

  async function rename(form: FormData) {
    'use server'
    const name = String(form.get('name') ?? '').trim()
    if (!name) redirect(`${here}?tab=workspace`)
    await updateWorkspace(workspaceId, { name: name.slice(0, 120) })
    redirect(`${here}?tab=workspace&saved=name`)
  }

  const activeBrandId = brands.find((each) => each.id === brand)?.id

  return (
    <LibraryShell
      t={t}
      words={brandWords(t)}
      workspace={workspace}
      brands={brands}
      {...(activeBrandId ? { activeBrandId } : {})}
      showBrands={showsBrandList(brands)}
      place="settings"
    >
      <div className="mx-auto flex w-full max-w-[980px] flex-col gap-[20px]">
        <h1
          className="font-display text-[26px] leading-[1.15] font-medium tracking-[-0.035em] text-text sm:text-[32px] sm:leading-[38px]"
          style={{ fontStretch: '96%' }}
        >
          {t.settings.title}
        </h1>

        <div className="grid gap-[24px] md:grid-cols-[190px_minmax(0,1fr)] md:items-start">
          <nav
            aria-label={t.settings.tabs.label}
            className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible"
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
                    'studio-ghost flex h-[36px] shrink-0 items-center rounded-[10px] px-[12px] text-[13px] whitespace-nowrap transition-colors',
                    current ? 'bg-surface font-semibold text-text' : 'font-medium text-muted',
                  )}
                >
                  {t.settings.tabs[id]}
                </Link>
              )
            })}
          </nav>

          <div className="flex min-w-0 max-w-[740px] flex-col gap-[16px]">
            {activeTab === 'you' && (
              <>
                <YouPanel
                  t={t}
                  workspaces={me.workspaces}
                  currentId={workspaceId}
                  email={me.email}
                  deletion={deletion}
                />
                <p className="px-1 text-[12px] text-muted">
                  <Link href="/notices" className="rounded-row hover:text-text hover:underline">
                    {t.settings.notices}
                  </Link>
                </p>
              </>
            )}

            {activeTab === 'workspace' && (
              <section
                aria-labelledby="workspace-title"
                data-testid="workspace-panel"
                className="rounded-[16px] border border-line bg-bg p-[20px] shadow-panel"
              >
                <h2 id="workspace-title" className="text-[16px] font-semibold tracking-[-0.015em] text-text">
                  {t.settings.thisWorkspace}
                </h2>
                {canRenameWorkspace(role) ? (
                  <RenameForm t={t} name={workspace.name} saved={saved === 'name'} action={rename} />
                ) : (
                  <div className="mt-4 flex flex-col gap-1.5">
                    <span className="text-[12.5px] font-medium text-muted">{t.settings.workspaceName}</span>
                    <p className="text-[14px] font-medium text-text" data-testid="workspace-name">
                      {workspace.name}
                    </p>
                  </div>
                )}
                <AgentsPanel
                  workspaceId={workspaceId}
                  accesses={accesses}
                  brands={brands}
                  address={mcpAddress(requestHeaders)}
                />
              </section>
            )}

            {activeTab === 'members' && (
              <>
                <section
                  aria-label={t.settings.members}
                  data-testid="members-section"
                  className="rounded-[16px] border border-line bg-bg p-[20px] shadow-panel"
                >
                  <MembersPanel
                    workspaceId={workspaceId}
                    members={members}
                    brands={brands}
                    viewerId={me.id}
                    viewerRole={role}
                    viewerLimited={limited}
                  />
                </section>
                {invites && (
                  <>
                    <section className="rounded-[16px] border border-line bg-bg p-[20px] shadow-panel">
                      <InviteForm
                        workspaceId={workspaceId}
                        brands={brands}
                        fromBrand={brands.find((each) => each.id === brand)?.id}
                      />
                    </section>
                    {invites.length > 0 && (
                      <section className="rounded-[16px] border border-line bg-bg p-[20px] shadow-panel">
                        <PendingInvites workspaceId={workspaceId} invites={invites} brands={brands} />
                      </section>
                    )}
                  </>
                )}
              </>
            )}

            {activeTab === 'usage' && (
              <UsagePanel t={t} workspaceName={workspace.name} percentUsed={usage.percentUsed} />
            )}

            {activeTab === 'notifications' && <NotificationsPanel initial={notifPrefs} />}
          </div>
        </div>
      </div>
    </LibraryShell>
  )
}

/** This workspace's name as a field, saved with Save, for an Owner or Admin. */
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
    <form action={action} className="mt-4 flex flex-col gap-2">
      <label htmlFor="workspace-name" className="text-[12.5px] font-medium text-muted">
        {t.settings.workspaceName}
      </label>
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          id="workspace-name"
          name="name"
          required
          maxLength={120}
          defaultValue={name}
          autoComplete="organization"
          className="h-[38px] min-w-0 flex-1 basis-56 rounded-[10px] border border-line bg-prompt-bg px-3 text-[13.5px] text-text outline-none hover:border-line-strong focus:border-accent"
        />
        <button
          type="submit"
          className="studio-btn inline-flex h-[38px] cursor-pointer items-center rounded-full border-[1.5px] border-text bg-text px-5 text-[13px] font-semibold text-bg"
        >
          {t.settings.save}
        </button>
        {saved && <Saved label={t.settings.saved} />}
      </div>
    </form>
  )
}

function Saved({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
      <CheckIcon size={15} weight="bold" aria-hidden className="text-success" />
      {label}
    </span>
  )
}
