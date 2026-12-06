// Onboarding (#109, ADR-0013): "Paste your website" for the first brand, where an address names it
// and is kept as its website, or a plain name is typed (#203). The app opens here until the
// workspace has a brand. It sits beside the sidebar, which shows the workspace with only Home and
// Settings, on a canvas: Daz's hello, the headline, the field as a selected frame, the name it gives,
// and the four things Dazbee reads. A Reviewer, who can't add a brand, is told there are none yet
// instead. A member limited to some brands never adds one: the Brands page shows them theirs, or
// says they have none.
import { redirect } from 'next/navigation'

import { BrandStartForm } from '@/components/brands/brand-start-form.tsx'
import { LibraryFrame } from '@/components/library/library-shell.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { workspacePath } from '@/lib/brand-routes.ts'
import { brandFromForm, madeHref } from '@/lib/brand-start.ts'
import { brandWords } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import { createBrand, getAccess } from '@/lib/server/api.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function WelcomePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const [{ workspaceId }, { error }] = await Promise.all([params, searchParams])
  const [t, { role, limited }] = await Promise.all([getMessages(), getAccess(workspaceId)])
  if (limited) redirect(workspacePath(workspaceId))
  const w = t.welcome

  async function startBrand(form: FormData) {
    'use server'
    const brand = brandFromForm(form)
    if (!brand) redirect(`${workspacePath(workspaceId, 'welcome')}?error=name`)
    const made = await createBrand(workspaceId, brand.name, brand.website)
    redirect(madeHref(workspaceId, made.id))
  }

  return (
    <LibraryFrame words={brandWords(t)} workspaceId={workspaceId}>
      <main className="studio-hero-bg relative isolate min-h-dvh overflow-hidden px-5 pt-9 pb-12 md:px-10">
        {canChange(role) ? (
          <BrandStartForm
            action={startBrand}
            words={{
              start: t.library.start,
              placeholder: t.library.startPlaceholder,
              open: w.open,
              callIt: t.library.callIt,
              change: t.library.change,
              name: brandWords(t).name,
              hello: w.hello,
              title: w.websiteTitle,
              titleWord: w.websiteWord,
              frame: w.frame,
              reads: w.reads,
              slots: w.slots,
            }}
            error={error === 'name' ? w.needName : null}
          />
        ) : (
          <div className="flex min-h-[calc(100dvh-5.25rem)] items-center justify-center">
            <EmptyState art="people" titleAs="h1" title={w.review.title} line={w.review.line} />
          </div>
        )}
      </main>
    </LibraryFrame>
  )
}
