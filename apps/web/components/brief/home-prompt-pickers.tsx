'use client'

// The pickers on the Home brief's toolbar, as `mocks/02-home` draws them: Attach (Upload images, or
// Reference ad, which lists the brand's designs in the menu's place), the project the takes land in
// (Drafts, or one of the brand's projects, or a new one), and the round's one size (or a custom one).
import { useState } from 'react'

import { type DesignCover, type ProjectSummary } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import {
  ArrowLeftIcon,
  AttachmentIcon,
  CaretDownIcon,
  CheckIcon,
  FolderIcon,
  LayoutIcon,
  PageIcon,
  PlusIcon,
  UploadSimpleIcon,
} from '@/components/ui/icons.tsx'
import { MENU_ITEM_ON } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuHeading, MenuItem } from '@/components/ui/menu.tsx'
import { PICKER, PICKER_PLACE, PICKER_ROW } from '@/components/ui/round-size-popover.tsx'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export interface HomeReferenceDesign {
  id: string
  name: string
  updatedAt: string
  cover: DesignCover | null
}

export function HomeAttachMenu({
  workspaceId,
  brandId,
  references,
  onUploadClick,
  onPickReference,
}: {
  workspaceId: string
  brandId: string
  references: HomeReferenceDesign[]
  onUploadClick: () => void
  onPickReference: (item: HomeReferenceDesign) => void
}) {
  const t = useMessages()
  const s = t.home.studio
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<'menu' | 'reference'>('menu')

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setStep('menu')
      }}
      label={s.attach}
      testId="home-attach-menu"
      place={PICKER_PLACE}
      className="w-76 gap-0.5 p-1.5"
      trigger={
        <button
          type="button"
          aria-label={s.attach}
          data-testid="home-attach-button"
          className={cn(buttonStyles({ variant: 'secondary', size: 'icon' }), 'size-11 bg-bg')}
        >
          <AttachmentIcon className="size-4.5" aria-hidden />
        </button>
      }
    >
      {step === 'menu' ? (
        <>
          <MenuItem label={t.home.upload} onSelect={onUploadClick} className={cn(PICKER_ROW, 'gap-3 py-2')}>
            <UploadSimpleIcon className="size-4 shrink-0 text-muted" aria-hidden />
            <TwoLines title={t.home.upload} line={t.home.uploadHint} />
          </MenuItem>
          <MenuItem
            label={t.home.reference}
            keepOpen
            onSelect={() => setStep('reference')}
            className={cn(PICKER_ROW, 'gap-3 py-2')}
          >
            <LayoutIcon className="size-4 shrink-0 text-muted" aria-hidden />
            <TwoLines title={t.home.reference} line={t.home.referenceHint} />
          </MenuItem>
        </>
      ) : (
        <>
          <MenuItem
            label={t.home.back}
            keepOpen
            onSelect={() => setStep('menu')}
            className={cn(PICKER_ROW, 'text-muted')}
          >
            <ArrowLeftIcon className="size-3.5 shrink-0 rtl:-scale-x-100" aria-hidden />
            <span>{t.home.pickReference}</span>
          </MenuItem>
          {references.length === 0 ? (
            <p className="px-2.5 py-3 text-label text-muted">{t.home.noReferences}</p>
          ) : (
            references.map((item) => (
              <MenuItem key={item.id} label={item.name} onSelect={() => onPickReference(item)} className={PICKER_ROW}>
                <span className="size-7 shrink-0 overflow-hidden rounded-[0.3125rem] bg-surface">
                  {item.cover && (
                    <img
                      src={designPictureSrc(workspaceId, brandId, item, item.cover)}
                      alt=""
                      className="size-full object-cover"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
              </MenuItem>
            ))
          )}
        </>
      )}
    </Menu>
  )
}

export function HomeTargetMenu({
  brandName,
  projects,
  selectedProjectId,
  onSelectProject,
  onRequestNewProject,
}: {
  brandName: string
  projects: ProjectSummary[]
  selectedProjectId: string | null
  onSelectProject: (projectId: string | null) => void
  onRequestNewProject: () => void
}) {
  const t = useMessages()
  const s = t.home.studio
  const [open, setOpen] = useState(false)
  const activeProject = projects.find((item) => item.id === selectedProjectId) ?? null
  const TargetIcon = activeProject ? FolderIcon : PageIcon

  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      label={s.saveTo}
      testId="home-target-menu"
      place={PICKER_PLACE}
      className="w-75 gap-0.5 p-2"
      trigger={
        <button type="button" data-testid="home-target-picker" className={cn(PICKER, 'max-w-38 @min-[52rem]:max-w-56')}>
          <TargetIcon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{activeProject ? activeProject.name : s.drafts}</span>
          <CaretDownIcon className="size-3.5 shrink-0 text-muted" aria-hidden />
        </button>
      }
    >
      <MenuHeading>{s.saveTo}</MenuHeading>
      <MenuItem
        label={s.drafts}
        current={activeProject === null}
        onSelect={() => onSelectProject(null)}
        className={cn(PICKER_ROW, activeProject === null && MENU_ITEM_ON)}
      >
        <PageIcon className="size-4 shrink-0 text-muted" aria-hidden />
        <TwoLines title={s.drafts} line={s.draftsHint} />
        {activeProject === null && <CheckIcon className="size-3.5 shrink-0 text-muted" aria-hidden />}
      </MenuItem>
      {projects.length > 0 && (
        <>
          <MenuDivider />
          <MenuHeading>{format(s.brandProjects, { brand: brandName })}</MenuHeading>
          {projects.map((project) => {
            const picked = project.id === activeProject?.id
            return (
              <MenuItem
                key={project.id}
                label={project.name}
                current={picked}
                onSelect={() => onSelectProject(project.id)}
                className={cn(PICKER_ROW, picked && MENU_ITEM_ON)}
              >
                <FolderIcon className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                <span className="font-mono text-caption text-muted tabular-nums">{project.designCount}</span>
                {picked && <CheckIcon className="size-3.5 shrink-0 text-muted" aria-hidden />}
              </MenuItem>
            )
          })}
        </>
      )}
      <MenuDivider />
      <MenuItem label={s.newProjectFromBrief} onSelect={onRequestNewProject} className={cn(PICKER_ROW, 'text-muted')}>
        <PlusIcon className="size-3.5 shrink-0" aria-hidden />
        <span>{s.newProjectFromBrief}</span>
      </MenuItem>
    </Menu>
  )
}

/** A row's words over a quieter line saying what it does. */
function TwoLines({ title, line }: { title: string; line: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-snug">
      <span className="truncate">{title}</span>
      <span className="whitespace-normal text-label text-muted">{line}</span>
    </span>
  )
}
