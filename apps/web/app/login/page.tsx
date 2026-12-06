// Sign in: one button to WorkOS AuthKit, which signs in or signs up. The API makes the link;
// the state cookie ties WorkOS's answer to this browser. An invite email's link that starts here
// brings its `invitation_token`, which the sign-in link carries on, so WorkOS accepts the invite. A
// sign-in early access refused comes back with its reason, and the notice says what to do; the address to
// write to is the setting SUPPORT_EMAIL. Under the early-access notice, Request access puts the person on the
// waiting list, with Cloudflare Turnstile's check when TURNSTILE_SITE_KEY is set. Right after a person deletes
// their account, it says the account is deleted. Sent from the Connect an agent page, Sign in carries that page
// on, and sign-in comes back to it.
import { Button } from '@/components/ui/button.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { CheckIcon, WarningTriangleIcon } from '@/components/ui/icons.tsx'
import type { Messages } from '@/lib/i18n/en.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import { pageAfterSignIn } from '@/lib/server/sign-in.ts'

import { start } from './actions.ts'
import { RequestAccess } from './request-access.tsx'
import { SignInCity } from './sign-in-city.tsx'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  // The address can carry the Connect an agent page with its sign-in request, which no site it leaves for learns.
  return { title: (await getMessages()).signIn.title, referrer: 'no-referrer' as const }
}

/** A line under Sign in: the news, or why sign-in did not work, in a grey bordered line. */
const NOTICE =
  'flex max-w-90 items-center gap-2 rounded-xl border border-line-strong px-3.5 py-2.5 text-[0.8125rem] text-text'

// Sign-in has the form on the start half and the city with the ad on its screens on the end half. Phones show the form alone.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string
    unavailable?: string
    invite?: string
    invitation_token?: string
    deleted?: string
    next?: string
  }>
}) {
  const [t, query] = await Promise.all([getMessages(), searchParams])
  // Right after deleting their account, the person is told it is deleted, as news rather than a refusal.
  const next = pageAfterSignIn(query.next)
  const news = query.deleted ? t.signIn.deleted : null
  const notice = query.unavailable ? (
    t.signIn.unavailable
  ) : query.error === 'early-access' ? (
    <EarlyAccessNotice words={t.signIn} email={process.env.SUPPORT_EMAIL?.trim() ?? ''} />
  ) : query.error === 'open-invite' ? (
    t.signIn.openInvite
  ) : query.error ? (
    t.signIn.failed
  ) : query.invite === 'unusable' ? (
    t.signIn.inviteUnusable
  ) : null
  const [aiBefore = '', aiAfter = ''] = t.signIn.headlineEnd.split('{ai}')
  return (
    <main className="relative isolate grid min-h-dvh overflow-hidden bg-bg text-text md:grid-cols-2">
      <section className="studio-board-bg flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-24">
        <form action={start} className="flex w-full max-w-115 flex-col gap-5.5">
          <div className="flex items-center gap-2.5">
            <DazbeeMark className="h-6.75 w-6.5" />
            <span className="text-[1.375rem] font-semibold tracking-[-0.02em] lowercase">{t.app.name}</span>
          </div>
          <h1
            className="text-[2.25rem] leading-[1.05] font-medium tracking-[-0.035em] text-balance sm:text-[3rem]"
            style={{ fontStretch: '96%' }}
          >
            {t.signIn.headline}
            <br />
            {aiBefore}
            <span className="text-accent-text">{t.signIn.headlineAi}</span>
            {aiAfter}
          </h1>
          <p className="text-[1rem] leading-normal text-muted">{t.signIn.lead}</p>
          {typeof query.invitation_token === 'string' && (
            <input type="hidden" name="invitation_token" value={query.invitation_token} />
          )}
          {next && <input type="hidden" name="next" value={next} />}
          <Button type="submit" variant="primary" size="xl" data-testid="sign-in" className="w-full max-w-90">
            {t.signIn.signIn}
          </Button>
          {news && (
            <p role="status" data-testid="sign-in-news" className={NOTICE}>
              <CheckIcon aria-hidden size={16} className="shrink-0 text-success" />
              <span className="min-w-0">{news}</span>
            </p>
          )}
          {notice && (
            <p role="alert" data-testid="sign-in-notice" className={NOTICE}>
              <WarningTriangleIcon aria-hidden size={16} className="shrink-0" />
              <span className="min-w-0">{notice}</span>
            </p>
          )}
        </form>
        {query.error === 'early-access' && (
          <div className="mt-4 max-w-115">
            <RequestAccess turnstileSiteKey={process.env.TURNSTILE_SITE_KEY?.trim() ?? ''} />
          </div>
        )}
      </section>
      <aside aria-hidden className="hidden border-s border-side-edge md:block">
        <SignInCity sample={t.signIn.sample} />
      </aside>
    </main>
  )
}

/** The early access notice, with the address to write to as a mail link, or without it when none is set. */
function EarlyAccessNotice({ words, email }: { words: Messages['signIn']; email: string }) {
  if (!email) return words.earlyAccess
  const [before = '', after = ''] = words.earlyAccessWrite.split('{email}')
  return (
    <>
      {words.earlyAccess} {before}
      <a
        href={`mailto:${email}`}
        dir="ltr"
        className="font-semibold [overflow-wrap:anywhere] underline underline-offset-2"
      >
        {email}
      </a>
      {after}
    </>
  )
}
