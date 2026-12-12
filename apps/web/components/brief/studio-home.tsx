'use client'

// A brand's Home (`mocks/02-home`): the dotted backdrop with its rulers and guides, Create from scratch
// and Search at the top end, the brief, and Recents once anything is made. A new brand goes straight to the brief.
import { useRef, useState, useTransition } from 'react'

import type { BrandSummary, ProjectSummary, StoredBrandKit } from '@dazbee/schema'

import { SearchDialog } from '@/components/library/search-dialog.tsx'
import { NewProjectDialog } from '@/components/projects/new-project-dialog.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { FrameCornersIcon, MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { type HomeRecentEntry, HomeRecents } from './home-recents.tsx'
import { HomeRulers } from './home-rulers.tsx'
import { type HomeReferenceDesign, PromptFrame } from './prompt-frame.tsx'

export function StudioHome({
  workspaceId,
  brand,
  initialProjects,
  kit,
  references,
  recents,
  startBlank,
}: {
  workspaceId: string
  brand: BrandSummary
  initialProjects: ProjectSummary[]
  kit: StoredBrandKit | null
  references: HomeReferenceDesign[]
  recents: HomeRecentEntry[]
  startBlank: () => Promise<void>
}) {
  const t = useMessages()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [projects, setProjects] = useState(initialProjects)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(initialProjects[0]?.id ?? null)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [startingBlank, startBlankTransition] = useTransition()
  const searchButtonRef = useRef<HTMLButtonElement>(null)

  return (
    <div ref={setHost} className="studio-hero-bg relative min-h-dvh w-full overflow-x-clip">
      <HomeRulers host={host} />

      <div className="relative z-[5] mx-auto flex w-full flex-col px-7 pt-6 pb-12 md:px-10 md:pt-9">
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="create-from-scratch"
            disabled={startingBlank}
            aria-busy={startingBlank}
            onClick={() => startBlankTransition(() => startBlank())}
            className={cn(buttonStyles({ variant: 'outline', size: 'lg' }), 'ps-3.5 text-body')}
          >
            <FrameCornersIcon className="size-4" aria-hidden />
            <span>{t.home.studio.createFromScratch}</span>
          </button>
          <Tooltip label={t.library.sidebar.search} side="bottom" align="end">
            <button
              ref={searchButtonRef}
              type="button"
              aria-label={t.library.sidebar.search}
              data-testid="home-search-open"
              onClick={() => setSearchOpen(true)}
              className={cn(
                buttonStyles({ variant: 'secondary', size: 'lg' }),
                'size-11 bg-card/70 p-0 text-muted hovered:text-text',
              )}
            >
              <MagnifyingGlassIcon className="size-4.5" aria-hidden />
            </button>
          </Tooltip>
        </div>

        <div className="mx-auto mt-2 w-full max-w-278">
          <PromptFrame
            workspaceId={workspaceId}
            brandId={brand.id}
            brandName={brand.name}
            projects={projects}
            kit={kit}
            references={references}
            selectedProjectId={selectedProjectId}
            onSelectProject={setSelectedProjectId}
            onRequestNewProject={() => setNewProjectOpen(true)}
          />
        </div>

        {recents.length > 0 && <HomeRecents workspaceId={workspaceId} brandId={brand.id} items={recents} />}
      </div>

      <SearchDialog
        workspaceId={workspaceId}
        brandId={brand.id}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        returnFocusTo={searchButtonRef}
      />

      <NewProjectDialog
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        workspaceId={workspaceId}
        brandId={brand.id}
        stay
        onCreated={(created) => {
          setProjects((prev) => [created, ...prev])
          setSelectedProjectId(created.id)
        }}
      />
    </div>
  )
}
