'use client'

// The Brand kit page's form: the kit's whole form, laid out wide, so a brand's logo, colours, fonts and
// voice are set before any design. A change shows in the brief's kit picker at once and is saved a
// moment later. While the kit has nothing in it, a card over the form offers to read it from the
// website or add it by hand. A kit that can't be read shows an error and a reload instead.
import { useEffect, useRef } from 'react'

import type { StoredBrandKit } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { GlobeIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { KitEditor, useKitSaver } from './kit-editor.tsx'
import { kitIsEmpty } from './kit-empty.ts'
import { KitReadSite } from './kit-read-site.tsx'
import { KitTroubleNotice } from './kit-trouble-notice.tsx'
import { KitUnreadable } from './kit-unreadable.tsx'
import { loadKit, useBrandKit, useKitTrouble } from './use-brand-kit.ts'

export function KitPage({
  workspaceId,
  brandId,
  brandName,
  kit: first,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  /** The kit as the page came with it, shown until the shared copy has it; null when it couldn't be read. */
  kit: StoredBrandKit | null
}) {
  const trouble = useKitTrouble(brandId)
  // The page's kit draws on the server and while the page hydrates, until the shared copy is read.
  const kit = useBrandKit(workspaceId, brandId, first) ?? (trouble?.kind === 'unreadable' ? null : first)
  const { change } = useKitSaver(workspaceId, brandId)
  const t = useMessages().library.kitPage
  const form = useRef<HTMLDivElement>(null)
  // Fetched again as the page opens, for a change made in another tab since the page came.
  useEffect(() => {
    void loadKit(workspaceId, brandId)
  }, [workspaceId, brandId])
  if (!kit) return trouble?.kind === 'unreadable' ? <KitUnreadable brandId={brandId} /> : <div aria-busy="true" />
  return (
    <div data-testid="home-kit" className="flex flex-col gap-4">
      <KitTroubleNotice brandId={brandId} card />
      {kitIsEmpty(kit) && (
        <EmptyState
          row
          className="flex-row-reverse justify-between border-y border-line py-6 [&_h2]:text-heading-lg"
          art="kit"
          artClassName="h-44 w-72"
          title={format(t.empty.title, { brand: brandName })}
          line={t.empty.line}
          action={
            <KitReadSite
              workspaceId={workspaceId}
              brandId={brandId}
              trigger={
                <Button variant="primary" className="h-10 ps-3.5">
                  <GlobeIcon size={16} aria-hidden />
                  {t.readSite}
                </Button>
              }
            />
          }
          secondary={
            <Button
              variant="outline"
              className="h-10"
              onClick={() => {
                form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                form.current
                  ?.querySelector<HTMLElement>('input, select, textarea, button')
                  ?.focus({ preventScroll: true })
              }}
            >
              {t.empty.secondary}
            </Button>
          }
        />
      )}
      <div ref={form} className="scroll-mt-6">
        <KitEditor workspaceId={workspaceId} brandId={brandId} kit={kit} change={change} wide />
      </div>
    </div>
  )
}
