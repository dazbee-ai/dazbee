'use client'

// Popover pickers inside the Studio Home prompt toolbar: Attach (upload images or reference ad),
// Target Project / Drafts picker, and Size / Custom size picker.
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import {
  type DesignCover,
  isAiSize,
  type ProjectSummary,
  SIZE_LIMITS,
} from '@dazbee/schema'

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

export function HomeAttachPopover({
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
  const [tab, setTab] = useState<'menu' | 'reference'>('menu')

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setTab('menu')
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={s.attach}
          data-testid="home-attach-button"
          className="grid size-8 cursor-pointer place-items-center rounded-full border border-line bg-bg text-muted transition-colors hover:border-line-strong hover:text-text"
        >
          <AttachmentIcon size={15} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="pop-in z-40 w-64 rounded-[16px] border border-line-strong bg-bg p-2 shadow-popover outline-none"
        >
          {tab === 'menu' ? (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  onUploadClick()
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-row px-2.5 py-2 text-start text-small font-medium text-text hover:bg-hover"
              >
                <UploadSimpleIcon size={15} aria-hidden className="text-muted" />
                <span>{t.home.upload}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('reference')}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-row px-2.5 py-2 text-start text-small font-medium text-text hover:bg-hover"
              >
                <LayoutIcon size={15} aria-hidden className="text-muted" />
                <span>{t.home.reference}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setTab('menu')}
                className="flex cursor-pointer items-center gap-1.5 px-1.5 py-1 text-caption font-medium text-muted hover:text-text"
              >
                <ArrowLeftIcon size={12} aria-hidden className="rtl:-scale-x-100" />
                <span>{t.home.reference}</span>
              </button>
              {references.length === 0 ? (
                <p className="px-2 py-3 text-caption text-muted">{t.home.noReferences}</p>
              ) : (
                <div className="max-h-56 overflow-y-auto">
                  {references.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onPickReference(item)
                        setOpen(false)
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-row px-2 py-1.5 text-start text-small text-text hover:bg-hover"
                    >
                      <span className="size-7 shrink-0 overflow-hidden rounded-[5px] bg-raised">
                        {item.cover && (
                          <img
                            src={designPictureSrc(workspaceId, brandId, item, item.cover)}
                            alt=""
                            className="size-full object-cover"
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function HomeTargetPopover({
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

  const activeProject = selectedProjectId
    ? (projects.find((item) => item.id === selectedProjectId) ?? null)
    : null

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid="home-target-picker"
          className="inline-flex h-8 max-w-[13rem] cursor-pointer items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-small font-medium text-text transition-colors hover:border-line-strong"
        >
          {activeProject ? (
            <FolderIcon size={14} aria-hidden className="shrink-0 text-muted" />
          ) : (
            <PageIcon size={14} aria-hidden className="shrink-0 text-muted" />
          )}
          <span className="truncate">{activeProject ? activeProject.name : s.drafts}</span>
          <CaretDownIcon size={11} aria-hidden className="shrink-0 text-subtle" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="pop-in z-40 w-72 rounded-[16px] border border-line-strong bg-bg p-2 shadow-popover outline-none"
        >
          <p className="px-2.5 pt-1 pb-1 font-mono text-caption text-subtle">{s.saveTo}</p>
          <button
            type="button"
            onClick={() => {
              onSelectProject(null)
              setOpen(false)
            }}
            className={cn(
              'flex w-full cursor-pointer items-start gap-2.5 rounded-row px-2.5 py-2 text-start transition-colors hover:bg-hover',
              selectedProjectId === null && 'bg-cur',
            )}
          >
            <PageIcon size={15} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block text-small font-medium text-text">{s.drafts}</span>
              <span className="block text-caption text-muted">{s.draftsHint}</span>
            </span>
            {selectedProjectId === null && (
              <CheckIcon size={14} aria-hidden className="mt-0.5 shrink-0 text-accent-text" />
            )}
          </button>

          {projects.length > 0 && (
            <>
              <div className="my-1.5 h-px bg-line" />
              <p className="px-2.5 py-1 font-mono text-caption text-subtle">
                {format(s.brandProjects, { brand: brandName })}
              </p>
              <div className="max-h-48 overflow-y-auto">
                {projects.map((proj) => {
                  const picked = proj.id === selectedProjectId
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        onSelectProject(proj.id)
                        setOpen(false)
                      }}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2.5 rounded-row px-2.5 py-2 text-start text-small transition-colors hover:bg-hover',
                        picked && 'bg-cur',
                      )}
                    >
                      <FolderIcon size={14} aria-hidden className="shrink-0 text-muted" />
                      <span className="min-w-0 flex-1 truncate font-medium text-text">
                        {proj.name}
                      </span>
                      <span className="font-mono text-caption text-subtle tabular-nums">
                        {proj.designCount}
                      </span>
                      {picked && (
                        <CheckIcon size={13} aria-hidden className="shrink-0 text-accent-text" />
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          )}

          <div className="my-1.5 h-px bg-line" />
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onRequestNewProject()
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2.5 py-2 text-start text-small font-medium text-text hover:bg-hover"
          >
            <PlusIcon size={14} aria-hidden className="text-muted" />
            <span>{s.newProjectFromBrief}</span>
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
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

  const dimsLabel = `${size.width}×${size.height}`
  const sizeButtonLabel = format(s.sizeLabel, {
    name: s.formats[formatId],
    dims: formatId === 'print' ? s.printMeta : dimsLabel,
  })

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
    setSizeError(null)
    setCustomOpen(false)
    setOpen(false)
    onApplyCustom({ width, height })
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-testid="home-size-picker"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-small font-medium text-text transition-colors hover:border-line-strong"
        >
          <FrameCornersIcon size={14} aria-hidden className="shrink-0 text-muted" />
          <span className="tabular-nums">{sizeButtonLabel}</span>
          <CaretDownIcon size={11} aria-hidden className="shrink-0 text-subtle" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="pop-in z-40 w-64 rounded-[16px] border border-line-strong bg-bg p-2 shadow-popover outline-none"
        >
          <p className="px-2.5 pt-1 pb-1 font-mono text-caption text-subtle">{s.sizeHeading}</p>
          <div className="flex flex-col gap-0.5">
            {STUDIO_FORMATS.map((fmt) => {
              const picked = formatId === fmt.id
              const dims = fmt.id === 'print' ? s.printMeta : `${fmt.width}×${fmt.height}`
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    onSelectPreset(fmt.id)
                    setCustomW(String(fmt.width))
                    setCustomH(String(fmt.height))
                    setCustomOpen(false)
                    setSizeError(null)
                    setOpen(false)
                  }}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-row px-2.5 py-1.5 text-start text-small text-text hover:bg-hover"
                >
                  <span
                    className={cn(
                      'grid size-4 shrink-0 place-items-center rounded-full border',
                      picked
                        ? 'border-accent bg-accent-solid text-on-accent'
                        : 'border-line-strong',
                    )}
                  >
                    {picked && <CheckIcon size={10} weight="bold" aria-hidden />}
                  </span>
                  <span className="flex-1 font-medium">{s.formats[fmt.id]}</span>
                  <span className="font-mono text-caption text-subtle tabular-nums">{dims}</span>
                </button>
              )
            })}
          </div>
          <div className="my-1.5 h-px bg-line" />
          {customOpen ? (
            <div className="flex flex-col gap-2 px-1.5 py-1">
              <div className="grid grid-cols-2 gap-2">
                <input
                  id="studio-custom-w"
                  name="custom-width"
                  type="number"
                  min={SIZE_LIMITS.minSide}
                  max={SIZE_LIMITS.maxSide}
                  value={customW}
                  onChange={(event) => setCustomW(event.target.value)}
                  aria-label={s.customWidth}
                  className="h-8 rounded-[8px] border border-line-strong bg-surface px-2 font-mono text-small text-text focus:border-accent focus:outline-none"
                />
                <input
                  id="studio-custom-h"
                  name="custom-height"
                  type="number"
                  min={SIZE_LIMITS.minSide}
                  max={SIZE_LIMITS.maxSide}
                  value={customH}
                  onChange={(event) => setCustomH(event.target.value)}
                  aria-label={s.customHeight}
                  className="h-8 rounded-[8px] border border-line-strong bg-surface px-2 font-mono text-small text-text focus:border-accent focus:outline-none"
                />
              </div>
              {sizeError && <p className="text-caption text-danger">{sizeError}</p>}
              <button
                type="button"
                onClick={applyCustom}
                className="h-8 w-full cursor-pointer rounded-full bg-accent-solid text-small font-medium text-on-accent hover:bg-accent-solid-hover"
              >
                {s.applySize}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCustomOpen(true)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2.5 py-1.5 text-start text-small font-medium text-text hover:bg-hover"
            >
              <PlusIcon size={13} aria-hidden className="text-muted" />
              <span>{s.customSize}</span>
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
