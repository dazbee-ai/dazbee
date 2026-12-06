// A link that leads to no page, or to a brand or design that isn't there: the Studio missing-frame art and the way home.
import Link from 'next/link'

import { buttonStyles } from '@/components/ui/button.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { getMessages } from '@/lib/i18n/server.ts'

const WORDMARK = 'dazbee'

export default async function NotFound() {
  const words = (await getMessages()).pages.notFound
  return (
    <main className="studio-hero-bg relative grid min-h-dvh place-items-center px-6 pb-20 text-text">
      <Link
        href="/"
        aria-label={words.action}
        className="absolute start-6 top-6 flex items-center gap-2.5 text-[1.125rem] font-bold tracking-[-0.02em] sm:start-10 sm:top-9"
      >
        <DazbeeMark size={18} />
        <span>{WORDMARK}</span>
      </Link>
      <EmptyState
        art="missing"
        titleAs="h1"
        title={words.title}
        line={words.line}
        action={
          <Link href="/" className={buttonStyles({ variant: 'primary', size: 'lg' })}>
            {words.action}
          </Link>
        }
      />
    </main>
  )
}
