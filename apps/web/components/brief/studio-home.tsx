'use client'

// A brand's Home (`mocks/02-home`): the dotted backdrop with its rulers and guides, Create from scratch
// at the top end, the brief, and Recents once anything is made. A new brand goes straight to the brief.
import { useState } from 'react'

import type { ProjectSummary, StoredBrandKit } from '@dazbee/schema'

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
  startBlank,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  initialProjects: ProjectSummary[]
  kit: StoredBrandKit | null
  references: HomeReferenceDesign[]
  recents: HomeRecentEntry[]
  startBlank: (sizeId: BriefSize) => Promise<void>
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [projects, setProjects] = useState(initialProjects)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(initialProjects[0]?.id ?? null)
  const [newProjectOpen, setNewProjectOpen] = useState(false)

  return (
    <div ref={setHost} className="studio-hero-bg relative min-h-dvh w-full overflow-x-clip">
      <HomeRulers host={host} />

      <div className="relative z-[5] mx-auto flex w-full flex-col px-5 pt-6 pb-12 sm:px-7 md:px-10 md:pt-9">
        <div className="flex justify-end">
          <CreateScratchMenu workspaceId={workspaceId} brandId={brandId} startBlank={startBlank} />
        </div>

        <div className="mx-auto mt-2 w-full max-w-278">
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
        </div>

        {recents.length > 0 && <HomeRecents workspaceId={workspaceId} brandId={brandId} items={recents} />}
      </div>

      <NewProjectDialog
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        workspaceId={workspaceId}
        brandId={brandId}
        stay
        onCreated={(created) => {
          setProjects((prev) => [created, ...prev])
          setSelectedProjectId(created.id)
        }}
      />
    </div>
  )
}
