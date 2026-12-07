'use client'

// A design link the API gives nothing for, deleted or out of the member's reach: the Studio missing-frame
// art with links back to Home and All designs.
import Link from 'next/link'
import { useParams } from 'next/navigation'

import { FAILURE_LOOK } from '@/components/editor/design-opening.ts'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export default function DesignNotFound() {
  const { workspaceId, brandId } = useParams<{ workspaceId: string; brandId: string }>()
  const t = useMessages()
  const notices = t.editor.notices
  return (
    <main className="studio-hero-bg grid min-h-dvh place-items-center px-6 pb-20 text-text">
      <EmptyState
        art={FAILURE_LOOK.NoAccess.art}
        titleAs="h1"
        title={notices.opening.outOfReach}
        line={notices.noAccess}
        action={
          <Link
            href={brandPath(workspaceId, brandId, 'home')}
            className={buttonStyles({ variant: 'primary', size: 'lg' })}
          >
            {t.pages.notFound.action}
          </Link>
        }
        secondary={
          <Link
            href={brandPath(workspaceId, brandId, 'designs')}
            className={buttonStyles({ variant: 'outline', size: 'lg' })}
          >
            {t.pages.notFound.designs}
          </Link>
        }
      />
    </main>
  )
}
