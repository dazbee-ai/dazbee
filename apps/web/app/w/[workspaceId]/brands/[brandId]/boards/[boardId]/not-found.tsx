// 404 screen when a Board does not exist or the member cannot access it.
import Link from 'next/link'

import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { getMessages } from '@/lib/i18n/server.ts'

export default async function BoardNotFound() {
  const t = await getMessages()
  const nf = t.board.notFound
  return (
    <main className="grid min-h-dvh place-items-center bg-bg p-6 text-text">
      <EmptyState
        art="missing"
        titleAs="h1"
        title={nf.title}
        line={nf.line}
        action={
          <Link href="/" className={buttonStyles({ variant: 'primary', size: 'lg' })}>
            {nf.action}
          </Link>
        }
      />
    </main>
  )
}
