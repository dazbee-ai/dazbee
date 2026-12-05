'use client'

// Project hub page (`mocks/03-project-page`): breadcrumb, header with Share + overflow actions
// (Rename, Archive/Unarchive, Delete), hero Board preview, inline-editable Brief card, Reference
// pictures grid with `+ Add`, and the project's Designs + movable Drafts shelf.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useRef, useState } from 'react'

import { type OpenedBoard, ProjectSummary } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import {
  ArchiveIcon,
  CheckIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  PlusIcon,
  ShareFatIcon,
  TextLinesIcon,
  TrashIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { brandPath, projectPath, projectsPath, readJson } from '@/lib/brand-routes.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, designCount, format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'
import { sendAsset } from '@/lib/upload-asset.ts'

import { ProjectBoardHero } from './project-board-hero.tsx'
import { type ProjectDesignCard, ProjectDesignsSection } from './project-designs-section.tsx'

export type { ProjectDesignCard }

const MAX_REFS = 20

export function ProjectView({
  workspaceId,
  brandId,
  initialProject,
  board,
  initialDesigns,
  initialDrafts,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  initialProject: ProjectSummary
  board: OpenedBoard | null
  initialDesigns: ProjectDesignCard[]
  initialDrafts: ProjectDesignCard[]
  canEdit: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const h = p.hub
  const router = useRouter()
  const refInput = useRef<HTMLInputElement>(null)

  const [project, setProject] = useState(initialProject)
  const [designs, setDesigns] = useState(initialDesigns)
  const [drafts, setDrafts] = useState(initialDrafts)

  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(project.name)
  const [editingBrief, setEditingBrief] = useState(false)
  const [briefDraft, setBriefDraft] = useState(project.brief)
  const [savingBrief, setSavingBrief] = useState(false)
  const [uploadingRef, setUploadingRef] = useState(false)
  const [copied, setCopied] = useState(false)
  const [movingId, setMovingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const patchProject = async (patch: Record<string, unknown>) => {
    setActionError(null)
    const response = await fetch(projectPath(workspaceId, brandId, project.id, 'data'), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    })
    const updated = ProjectSummary.parse(await readJson(response))
    setProject(updated)
    router.refresh()
    return updated
  }

  const handleRenameSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = nameDraft.trim()
    if (!trimmed || trimmed === project.name) {
      setRenaming(false)
      setNameDraft(project.name)
      return
    }
    try {
      await patchProject({ name: trimmed })
      setRenaming(false)
    } catch {
      setActionError(h.saveFailed)
    }
  }

  const handleSaveBrief = async () => {
    setSavingBrief(true)
    try {
      await patchProject({ brief: briefDraft.trim() })
      setEditingBrief(false)
    } catch {
      setActionError(h.saveFailed)
    } finally {
      setSavingBrief(false)
    }
  }

  const handleToggleArchive = async () => {
    try {
      await patchProject({ archived: project.archivedAt === null })
    } catch {
      setActionError(h.saveFailed)
    }
  }

  const handleDeleteProject = async () => {
    if (!window.confirm(format(h.deleteConfirm, { name: project.name }))) return
    try {
      const response = await fetch(projectPath(workspaceId, brandId, project.id, 'data'), {
        method: 'DELETE',
      })
      if (!response.ok) throw new Error('delete failed')
      router.push(projectsPath(workspaceId, brandId))
      router.refresh()
    } catch {
      setActionError(h.saveFailed)
    }
  }

  const handleAddRefs = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploadingRef(true)
    setActionError(null)
    try {
      const remaining = Math.max(0, MAX_REFS - project.attachmentAssetIds.length)
      const added: string[] = []
      for (const file of [...files].slice(0, remaining)) {
        const asset = await sendAsset(workspaceId, brandId, file, () => {})
        added.push(asset.id)
      }
      if (added.length > 0) {
        await patchProject({ attachmentAssetIds: [...project.attachmentAssetIds, ...added] })
      }
    } catch {
      setActionError(p.dialog.uploadFailed)
    } finally {
      setUploadingRef(false)
      if (refInput.current) refInput.current.value = ''
    }
  }

  const handleRemoveRef = async (assetId: string) => {
    try {
      await patchProject({
        attachmentAssetIds: project.attachmentAssetIds.filter((id) => id !== assetId),
      })
    } catch {
      setActionError(h.saveFailed)
    }
  }

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable in insecure contexts.
    }
  }

  const handleMoveDraftIn = async (draft: ProjectDesignCard) => {
    setMovingId(draft.id)
    setActionError(null)
    try {
      const response = await fetch(
        brandPath(workspaceId, brandId, 'designs', draft.id, 'data'),
        {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ projectId: project.id }),
        },
      )
      await readJson(response)
      setDrafts((prev) => prev.filter((item) => item.id !== draft.id))
      setDesigns((prev) => [{ ...draft, projectId: project.id }, ...prev])
      setProject((prev) => ({ ...prev, designCount: prev.designCount + 1 }))
      router.refresh()
    } catch {
      setActionError(h.saveFailed)
    } finally {
      setMovingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <nav aria-label={h.breadcrumb} className="flex items-center gap-2 text-small text-muted">
          <Link
            href={projectsPath(workspaceId, brandId)}
            className="transition-colors hover:text-text"
          >
            {h.breadcrumb}
          </Link>
          <span aria-hidden className="text-subtle">/</span>
          <span className="truncate font-medium text-text">{project.name}</span>
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <form onSubmit={handleRenameSubmit} className="flex flex-wrap items-center gap-2">
                <input
                  id="project-rename-input"
                  name="project-rename"
                  type="text"
                  maxLength={120}
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  autoFocus
                  className="h-11 w-full max-w-md rounded-[10px] border border-accent bg-surface px-3 text-[24px] font-semibold text-text focus:outline-none"
                />
                <Button type="submit" variant="primary" size="md" className="rounded-full">
                  {h.save}
                </Button>
                <Button
                  variant="ghost"
                  size="md"
                  className="rounded-full"
                  onClick={() => {
                    setRenaming(false)
                    setNameDraft(project.name)
                  }}
                >
                  {h.cancel}
                </Button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-text">
                  {project.name}
                </h1>
                {project.archivedAt && (
                  <span className="rounded-full border border-line-strong bg-surface px-2.5 py-0.5 font-mono text-caption text-muted">
                    {h.archivedBadge}
                  </span>
                )}
              </div>
            )}
            <p className="mt-1 font-mono text-caption text-muted tabular-nums">
              {format(h.metaLine, {
                designs: designCount(locale, t, designs.length),
                boards: counted(locale, p.boardCount, project.boardId ? 1 : 0),
                refs: counted(locale, p.referenceCount, project.attachmentAssetIds.length),
                when: formatRelativeTime(locale, project.updatedAt),
              })}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-bg px-3.5 text-small font-medium text-text transition-colors hover:border-text hover:bg-hover"
            >
              {copied ? <CheckIcon size={14} aria-hidden /> : <ShareFatIcon size={14} aria-hidden />}
              <span>{copied ? h.copied : h.share}</span>
            </button>

            {canEdit && (
              <Menu
                open={menuOpen}
                onOpenChange={setMenuOpen}
                label={h.more}
                place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
                trigger={
                  <button
                    type="button"
                    aria-label={h.more}
                    data-testid="project-more-menu"
                    className="grid size-9 cursor-pointer place-items-center rounded-full border border-line-strong bg-bg text-muted transition-colors hover:border-text hover:bg-hover hover:text-text"
                  >
                    <DotsThreeIcon size={16} />
                  </button>
                }
              >
                <MenuItem
                  label={h.rename}
                  onSelect={() => {
                    setNameDraft(project.name)
                    setRenaming(true)
                  }}
                >
                  <span className="flex items-center gap-2">
                    <PencilSimpleIcon size={14} aria-hidden />
                    <span>{h.rename}</span>
                  </span>
                </MenuItem>
                <MenuItem
                  label={project.archivedAt ? h.unarchive : h.archive}
                  onSelect={() => void handleToggleArchive()}
                >
                  <span className="flex items-center gap-2">
                    <ArchiveIcon size={14} aria-hidden />
                    <span>{project.archivedAt ? h.unarchive : h.archive}</span>
                  </span>
                </MenuItem>
                <MenuDivider />
                <MenuItem
                  label={h.delete}
                  danger
                  onSelect={() => void handleDeleteProject()}
                >
                  <span className="flex items-center gap-2">
                    <TrashIcon size={14} aria-hidden />
                    <span>{h.delete}</span>
                  </span>
                </MenuItem>
              </Menu>
            )}
          </div>
        </div>

        {actionError && (
          <p role="alert" className="text-small text-danger">
            {actionError}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <ProjectBoardHero
          workspaceId={workspaceId}
          brandId={brandId}
          projectId={project.id}
          board={board}
          canEdit={canEdit}
        />

        <div className="flex flex-col gap-5">
          <section
            aria-labelledby="project-brief-heading"
            className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-text">
                <TextLinesIcon size={15} aria-hidden className="text-muted" />
                <h2 id="project-brief-heading" className="text-small font-semibold">
                  {h.brief}
                </h2>
              </div>
              {canEdit && !editingBrief && (
                <button
                  type="button"
                  data-testid="edit-brief-button"
                  onClick={() => {
                    setBriefDraft(project.brief)
                    setEditingBrief(true)
                  }}
                  className="cursor-pointer text-small font-medium text-muted transition-colors hover:text-text"
                >
                  {h.edit}
                </button>
              )}
            </div>

            {editingBrief ? (
              <div className="flex flex-col gap-2.5">
                <textarea
                  id="project-brief-edit"
                  name="project-brief"
                  rows={5}
                  maxLength={8000}
                  value={briefDraft}
                  onChange={(event) => setBriefDraft(event.target.value)}
                  placeholder={h.briefPlaceholder}
                  autoFocus
                  className="w-full resize-y rounded-[10px] border border-line-strong bg-bg px-3 py-2 text-small leading-relaxed text-text placeholder:text-subtle focus:border-accent focus:outline-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="ghost"
                    size="md"
                    className="rounded-full"
                    disabled={savingBrief}
                    onClick={() => setEditingBrief(false)}
                  >
                    {h.cancel}
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    className="rounded-full"
                    disabled={savingBrief}
                    onClick={() => void handleSaveBrief()}
                  >
                    {savingBrief ? h.saving : h.save}
                  </Button>
                </div>
              </div>
            ) : project.brief.trim() ? (
              <p className="whitespace-pre-wrap text-small leading-relaxed text-text">
                {project.brief}
              </p>
            ) : (
              <p className="text-small text-muted">{h.noBrief}</p>
            )}
          </section>

          <section aria-labelledby="project-refs-heading" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="project-refs-heading" className="text-small font-semibold text-text">
                {h.references}
              </h2>
              <span className="font-mono text-caption text-muted tabular-nums">
                {project.attachmentAssetIds.length}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {project.attachmentAssetIds.map((assetId) => (
                <div
                  key={assetId}
                  className="group relative aspect-square overflow-hidden rounded-[10px] border border-line bg-raised"
                >
                  <img
                    src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={h.removeRef}
                      onClick={() => void handleRemoveRef(assetId)}
                      className="absolute inset-e-1.5 top-1.5 grid size-6 cursor-pointer place-items-center rounded-full bg-bg/90 text-text opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <XIcon size={12} />
                    </button>
                  )}
                </div>
              ))}

              {canEdit && project.attachmentAssetIds.length < MAX_REFS && (
                <label
                  htmlFor="project-add-ref"
                  className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-line-strong bg-surface/40 text-muted transition-colors hover:border-accent hover:text-text"
                >
                  <PlusIcon size={16} aria-hidden />
                  <span className="text-caption font-medium">
                    {uploadingRef ? p.dialog.uploading : h.addRef}
                  </span>
                  <input
                    ref={refInput}
                    id="project-add-ref"
                    name="project-add-ref"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    disabled={uploadingRef}
                    onChange={(event) => void handleAddRefs(event.target.files)}
                    className="sr-only"
                  />
                </label>
              )}
            </div>

            {project.attachmentAssetIds.length === 0 && !canEdit && (
              <p className="text-small text-muted">{h.noRefs}</p>
            )}
          </section>
        </div>
      </div>

      <ProjectDesignsSection
        workspaceId={workspaceId}
        brandId={brandId}
        projectId={project.id}
        designs={designs}
        drafts={drafts}
        canEdit={canEdit}
        movingId={movingId}
        onMoveDraftIn={(draft) => void handleMoveDraftIn(draft)}
      />
    </div>
  )
}
