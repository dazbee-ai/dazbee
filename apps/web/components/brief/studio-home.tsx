'use client'

// Studio Home shell (`mocks/01-home`): architectural rulers + dotted studio hero canvas,
// top-end Create from scratch menu, optional `?made=1` celebration banner, cobalt PromptFrame,
// unified HomeRecents grid, and NewProjectDialog.
import { useState } from 'react'

import type { ProjectSummary, StoredBrandKit } from '@dazbee/schema'

import { BrandMade } from '@/components/brands/brand-made.tsx'
import { NewProjectDialog } from '@/components/projects/new-project-dialog.tsx'
import type { BriefSize } from '@/lib/brief.ts'

import { CreateScratchMenu } from './create-scratch-menu.tsx'
import { type HomeRecentEntry, HomeRecents } from './home-recents.tsx'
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
  const [projects, setProjects] = useState(initialProjects)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    initialProjects[0]?.id ?? null,
  )
  const [newProjectOpen, setNewProjectOpen] = useState(false)

  const focusDraftPrompt = () => {
    setSelectedProjectId(null)
    document.getElementById('studio-prompt-words')?.focus()
  }

  return (
    <div className="studio-hero-bg relative min-h-[calc(100dvh-2rem)] w-full">
      {/* Subtle top & start architectural rulers */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 hidden h-5 border-b border-line/60 bg-bg/70 sm:block"
        style={{
          backgroundImage:
            'repeating-linear-gradient(to right, var(--line-strong) 0 1px, transparent 1px 16px)',
          backgroundSize: '16px 6px',
          backgroundPosition: 'bottom',
          backgroundRepeat: 'repeat-x',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 inset-s-0 hidden w-5 border-e border-line/60 bg-bg/70 sm:block"
        style={{
          backgroundImage:
            'repeating-linear-gradient(to bottom, var(--line-strong) 0 1px, transparent 1px 16px)',
          backgroundSize: '6px 16px',
          backgroundPosition: 'right',
          backgroundRepeat: 'repeat-y',
        }}
      />

      <div className="relative mx-auto flex w-full max-w-[1220px] flex-col px-6 pt-8 pb-16 sm:ps-12 sm:pe-8 md:pt-10">
        {/* Top-end Create from scratch button */}
        <div className="flex justify-end pb-4">
          <CreateScratchMenu
            workspaceId={workspaceId}
            brandId={brandId}
            startBlank={startBlank}
          />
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
