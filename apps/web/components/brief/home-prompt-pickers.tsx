'use client'

// The pickers on the Home brief's toolbar, as `mocks/02-home` draws them: Attach (Upload images, or
// Reference ad, which lists the brand's designs in the menu's place), the project the takes land in
// (Drafts, or one of the brand's projects, or a new one), and the round's one size (or a custom one).
import { useState } from 'react'

import { type DesignCover, isAiSize, type ProjectSummary, SIZE_LIMITS } from '@dazbee/schema'

import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import {
  ArrowLeftIcon,
  AttachmentIcon,
  CaretDownIcon,
  CheckIcon,
  FolderIcon,
  FrameCornersIcon,
  LayoutIcon,
  PageIcon,
  PlusIcon,
  UploadSimpleIcon,
} from '@/components/ui/icons.tsx'
import { MENU_DIVIDER, MENU_HEADING, MENU_ITEM, MENU_ITEM_ON } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuHeading, MenuItem } from '@/components/ui/menu.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import { STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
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

/** A picker's button on the brief's toolbar: a 44 px outlined pill with an icon, its words and a caret. */
export const PICKER = cn(buttonStyles({ variant: 'secondary', size: 'lg' }), 'min-w-0 gap-2 ps-3.5 pe-3 text-ctl-sm')
/** A row of the toolbar's menus: 40 px at least, as tall as two lines need. */
export const PICKER_ROW = cn(MENU_ITEM, 'h-auto min-h-10 justify-start rounded-[0.625rem] py-1')
/** Where the toolbar's menus open: under their button, from its start. */
export const PICKER_PLACE = { side: 'bottom', align: 'start', sideOffset: 7 } as const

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
      className="w-64 gap-0.5 p-1.5"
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
        <button type="button" data-testid="home-target-picker" className={cn(PICKER, 'max-w-56')}>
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
                <span className="font-mono text-micro text-muted tabular-nums">{project.designCount}</span>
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

export function HomeSizePopover({
  formatId,
  size,
  onSelectPreset,
  onApplyCustom,
}: {
  formatId: StudioFormatId | 'custom'
  size: { width: number; height: number }
  onSelectPreset: (id: StudioFormatId) => void
  onApplyCustom: (next: { width: number; height: number }) => void
}) {
  const t = useMessages()
  const s = t.home.studio
  const [open, setOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const [customW, setCustomW] = useState(String(size.width))
  const [customH, setCustomH] = useState(String(size.height))
  const [sizeError, setSizeError] = useState<string | null>(null)

  const buttonLabel = format(s.sizeLabel, {
    name: s.formats[formatId],
    dims: formatId === 'print' ? s.printMeta : `${size.width}×${size.height}`,
  })

  const close = () => {
    setCustomOpen(false)
    setSizeError(null)
    setOpen(false)
  }

  const applyCustom = () => {
    const width = Number.parseInt(customW, 10)
    const height = Number.parseInt(customH, 10)
    const valid =
      Number.isInteger(width) &&
      Number.isInteger(height) &&
      width >= SIZE_LIMITS.minSide &&
      height >= SIZE_LIMITS.minSide &&
      width <= SIZE_LIMITS.maxSide &&
      height <= SIZE_LIMITS.maxSide &&
      isAiSize({ width, height })
    if (!valid) {
      setSizeError(s.badAiSize)
      return
    }
    close()
    onApplyCustom({ width, height })
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      label={s.sizeHeading}
      testId="home-size-menu"
      place={PICKER_PLACE}
      className="flex w-67.5 flex-col gap-0.5 p-2"
      trigger={
        <button type="button" data-testid="home-size-picker" className={PICKER}>
          <FrameCornersIcon className="size-4 shrink-0" aria-hidden />
          <span className="tabular-nums">{buttonLabel}</span>
          <CaretDownIcon className="size-3.5 shrink-0 text-muted" aria-hidden />
        </button>
      }
    >
      <p className={MENU_HEADING}>{s.sizeHeading}</p>
      {STUDIO_FORMATS.map((preset) => {
        const picked = formatId === preset.id
        return (
          <button
            key={preset.id}
            type="button"
            aria-pressed={picked}
            data-testid={`home-size-${preset.id}`}
            onClick={() => {
              onSelectPreset(preset.id)
              setCustomW(String(preset.width))
              setCustomH(String(preset.height))
              close()
            }}
            className={PICKER_ROW}
          >
            <span
              aria-hidden
              className={cn(
                'grid size-4.5 shrink-0 place-items-center rounded-full border-[1.5px] border-text',
                picked && 'bg-accent-solid text-on-accent',
              )}
            >
              {picked && <CheckIcon className="size-2.5" weight="bold" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{s.formats[preset.id]}</span>
            <span className="font-mono text-micro text-muted tabular-nums">
              {preset.id === 'print' ? s.printMeta : `${preset.width}×${preset.height}`}
            </span>
          </button>
        )
      })}
      <div role="separator" className={MENU_DIVIDER} />
      {customOpen ? (
        <form
          className="flex flex-col gap-2 px-1.5 py-1"
          onSubmit={(event) => {
            event.preventDefault()
            applyCustom()
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <Field
              size="sm"
              id="studio-custom-w"
              name="custom-width"
              type="number"
              min={SIZE_LIMITS.minSide}
              max={SIZE_LIMITS.maxSide}
              value={customW}
              onChange={(event) => setCustomW(event.target.value)}
              aria-label={s.customWidth}
              autoFocus
            />
            <Field
              size="sm"
              id="studio-custom-h"
              name="custom-height"
              type="number"
              min={SIZE_LIMITS.minSide}
              max={SIZE_LIMITS.maxSide}
              value={customH}
              onChange={(event) => setCustomH(event.target.value)}
              aria-label={s.customHeight}
            />
          </div>
          {sizeError && <p className="text-label text-danger">{sizeError}</p>}
          <Button type="submit" variant="primary" size="sm" className="w-full">
            {s.applySize}
          </Button>
        </form>
      ) : (
        <button type="button" onClick={() => setCustomOpen(true)} className={cn(PICKER_ROW, 'text-muted')}>
          <PlusIcon className="size-3.5 shrink-0" aria-hidden />
          <span>{s.customSize}</span>
        </button>
      )}
    </Popover>
  )
}

/** A row's words over a quieter line saying what it does. */
function TwoLines({ title, line }: { title: string; line: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col leading-[1.25]">
      <span className="truncate">{title}</span>
      <span className="truncate text-label text-muted">{line}</span>
    </span>
  )
}
