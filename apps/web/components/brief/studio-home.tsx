'use client'

// Studio Home shell (`mocks/01-home`): full-bleed architectural rulers + dotted studio horizon
// backdrop, top-end Create from scratch menu, optional `?made=1` celebration banner, cobalt
// PromptFrame + 8 format slots, unified HomeRecents grid, and NewProjectDialog.
import { useRef, useState } from 'react'

import type { ProjectSummary, StoredBrandKit } from '@dazbee/schema'

import { BrandMade } from '@/components/brands/brand-made.tsx'
import { NewProjectDialog } from '@/components/projects/new-project-dialog.tsx'
import type { BriefSize } from '@/lib/brief.ts'

import { CreateScratchMenu } from './create-scratch-menu.tsx'
import { type HomeRecentEntry, HomeRecents } from './home-recents.tsx'
import { HomeRulers } from './home-rulers.tsx'
import { type HomeReferenceDesign, PromptFrame } from './prompt-frame.tsx'

export function StudioHome({
  workspaceId,
  brandId,
  brandName,
  initialProjects,
  kit,
  references,
  recents,
  justMade,
  startBlank,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  initialProjects: ProjectSummary[]
  kit: StoredBrandKit | null
  references: HomeReferenceDesign[]
  recents: HomeRecentEntry[]
  justMade: boolean
  startBlank: (sizeId: BriefSize) => Promise<void>
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [projects, setProjects] = useState(initialProjects)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(initialProjects[0]?.id ?? null)
  const [newProjectOpen, setNewProjectOpen] = useState(false)

  const focusDraftPrompt = () => {
    setSelectedProjectId(null)
    document.getElementById('studio-prompt-words')?.focus()
  }

  return (
    <div ref={hostRef} className="studio-hero-bg relative min-h-dvh w-full overflow-x-clip">
      <HomeRulers hostRef={hostRef} />

      <div className="relative z-[5] mx-auto flex w-full max-w-[1440px] flex-col px-5 pt-8 pb-16 sm:px-8 md:px-[40px] md:pt-[36px] md:pb-[48px]">
        {/* Top-end Create from scratch button */}
        <div className="flex justify-end pb-2">
          <CreateScratchMenu workspaceId={workspaceId} brandId={brandId} startBlank={startBlank} />
        </div>

        {justMade && (
          <div className="mb-4">
            <BrandMade brandName={brandName} />
          </div>
        )}

        <PromptFrame
          workspaceId={workspaceId}
          brandId={brandId}
          brandName={brandName}
          projects={projects}
          kit={kit}
          references={references}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onRequestNewProject={() => setNewProjectOpen(true)}
        />

        <HomeRecents
          workspaceId={workspaceId}
          brandId={brandId}
          brandName={brandName}
          items={recents}
          onStartProject={() => setNewProjectOpen(true)}
          onFocusDraftPrompt={focusDraftPrompt}
        />
      </div>

      <NewProjectDialog
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        workspaceId={workspaceId}
        brandId={brandId}
        onCreated={(created) => {
          setProjects((prev) => [created, ...prev])
          setSelectedProjectId(created.id)
        }}
      />
    </div>
  )
}
