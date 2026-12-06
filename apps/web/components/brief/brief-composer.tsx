// The brand home's brief, as in the final mock: one line asking what we are making today, the last
// word in the AI colours, and a composer with a gradient edge around the brief's form. Make drafts
// opens a new design where the brief's four drafts arrive.
import type { StoredBrandKit } from '@dazbee/schema'

import type { Messages } from '@/lib/i18n/index.ts'

import { BriefForm, type BriefReference } from './brief-form.tsx'

export function BriefComposer({
  t,
  workspaceId,
  brandId,
  brandName,
  kit,
  references,
  action,
}: {
  t: Messages
  workspaceId: string
  brandId: string
  brandName: string
  /** The brand's whole kit, to pick from in the Brand kit popover; null when it couldn't be read. */
  kit: StoredBrandKit | null
  /** The brand's designs a brief can start from as its reference ad, newest first. */
  references: BriefReference[]
  action: (form: FormData) => Promise<string | undefined>
}) {
  return (
    // Above the size row under it, so the brief's dropdowns open over it.
    <section aria-labelledby="brief-title" className="relative z-10 pt-2 pb-10 md:-mt-8 md:pt-0 md:pb-12">
      <h1
        id="brief-title"
        className="mx-auto max-w-5xl text-center font-display text-display font-bold tracking-tight text-balance md:leading-tight"
      >
        <Prompt template={t.home.prompt} word={t.home.promptToday} />
      </h1>
      {/* A gradient edge: the gradient behind, the composer inset by its width. */}
      <div className="ai-edge relative mx-auto mt-6 max-w-3xl rounded-[1.375rem] p-[0.09375rem] shadow-[0_24px_60px_-28px_color-mix(in_srgb,var(--ai-1)_55%,transparent)] md:mt-7">
        <BriefForm
          workspaceId={workspaceId}
          brandId={brandId}
          brandName={brandName}
          kit={kit}
          references={references}
          action={action}
        />
      </div>
    </section>
  )
}

/** The heading with one word in the AI gradient: "What are we making today?". */
function Prompt({ template, word }: { template: string; word: string }) {
  const [before, after = ''] = template.split('{today}')
  return (
    <>
      {before}
      <span className="bg-[image:var(--ai-gradient)] bg-clip-text text-transparent [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
        {word}
      </span>
      {after}
    </>
  )
}
