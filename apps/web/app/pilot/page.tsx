// The admin pages' overview, served at the pilot host's `/` (pilot.dazbee.com, or PILOT_HOST for a local run)
// and not found on any other host. It needs Dazbee's own sign-in, and is not found for anyone the API doesn't
// take for an admin. It holds AI's figures and early access's counts in one 4-column tile grid, followed by
// the cost, layer-split and daily-check charts over the days the address names.
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'

import { AdminShell } from '@/components/pilot/admin-shell.tsx'
import { AiRange } from '@/components/pilot/ai-costs.tsx'
import { AiOverview } from '@/components/pilot/ai-overview.tsx'
import { daysOf, one, utcToday } from '@/lib/admin-days.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import { isPilotHost } from '@/lib/pilot-host.ts'
import { findAdminPage } from '@/lib/server/admin.ts'
import { findAiOverview } from '@/lib/server/admin-ai.ts'
import { findMe } from '@/lib/server/api.ts'

export const dynamic = 'force-dynamic'

/** What the address may say: the days shown; a setting given twice is an array. */
type Query = Promise<Record<'from' | 'to', string | string[] | undefined>>

/** The page's title, only where the page is found: elsewhere the title is the not-found page's. */
export async function generateMetadata({ searchParams }: { searchParams: Query }) {
  if (!isPilotHost((await headers()).get('host')) || !(await findMe())) return {}
  const query = await searchParams
  const { from, to } = daysOf({ from: one(query.from), to: one(query.to) })
  if (!(await findAdminPage()) || !(await findAiOverview(from, to, utcToday()))) return {}
  const t = await getMessages()
  return { title: `${t.pilotAdmin.pages.overview} · ${t.pilotAdmin.name} · Dazbee` }
}

export default async function PilotOverviewPage({ searchParams }: { searchParams: Query }) {
  if (!isPilotHost((await headers()).get('host'))) notFound()
  if (!(await findMe())) redirect('/login')
  const query = await searchParams
  const { from, to, refused } = daysOf({ from: one(query.from), to: one(query.to) })
  const today = utcToday()
  const [t, access, ai] = await Promise.all([getMessages(), findAdminPage(), findAiOverview(from, to, today)])
  if (!access || !ai) notFound()
  return (
    <AdminShell
      page="overview"
      t={t}
      title={t.pilotAdmin.pages.overview}
      controls={<AiRange from={from} to={to} today={today} refused={refused} keep={{}} />}
    >
      <AiOverview
        settings={ai.settings}
        costs={ai.costs}
        today={ai.today}
        checks={ai.checks}
        unknownCalls={ai.unknownCalls}
        outOfMoney={ai.outOfMoney}
        access={{
          waiting: access.requests.length,
          pending: access.invites.pending.length,
          joined: access.invites.joined.length,
        }}
        from={from}
        to={to}
      />
    </AdminShell>
  )
}
