'use client'

// A page that threw while it was made: the Studio error tile with Try again, which fetches and draws the page again.
import { Button } from '@/components/ui/button.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

const WORDMARK = 'dazbee'

export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  const words = useMessages().pages.error
  return (
    <main className="studio-hero-bg relative grid min-h-dvh place-items-center px-6 pb-20 text-text">
      <div className="absolute start-6 top-6 flex items-center gap-2.5 text-[1.125rem] font-bold tracking-[-0.02em] sm:start-10 sm:top-9">
        <DazbeeMark size={18} />
        <span>{WORDMARK}</span>
      </div>
      <EmptyState
        art="error"
        titleAs="h1"
        title={words.title}
        line={words.line}
        action={
          <Button variant="primary" size="lg" onClick={() => retry()}>
            {words.action}
          </Button>
        }
      />
    </main>
  )
}
