'use client'

// The project page (`mocks/03-projects` project): the breadcrumb, the project's name with its counts,
// Share (copy link) and ⋯ (Rename, Archive or Unarchive, Delete); the board's mini view beside the
// brief and reference pictures; then the project's designs. Every change saves through the projects
// route.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'

import { ProjectSummary, type UpdateProject } from '@dazbee/schema'

import { AssetBrowser } from '@/components/assets/asset-browser.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import {
  ArchiveIcon,
  CheckIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  TrashIcon,
  UploadSimpleIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { brandPath, projectPath, projectsPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import type { BoardMiniView } from './board-mini-view.ts'
import { ProjectBoardHero } from './project-board-hero.tsx'
import { ProjectBrief } from './project-brief.tsx'
import { type ProjectDesignCard, ProjectDesignsSection } from './project-designs-section.tsx'
import { projectMetaLine } from './project-flows.ts'

export type { ProjectDesignCard }

export function ProjectView({
  workspaceId,
  brandId,
  initialProject,
  boardView,
  initialDesigns,
  initialDrafts,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  initialProject: ProjectSummary
  /** The board's first page as a mini view, or null when the project has no board or it is empty. */
  boardView: BoardMiniView | null
  initialDesigns: ProjectDesignCard[]
  initialDrafts: ProjectDesignCard[]
  canEdit: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const h = p.hub
  const router = useRouter()

  const [project, setProject] = useState(initialProject)
  const [designs, setDesigns] = useState(initialDesigns)
  const [drafts, setDrafts] = useState(initialDrafts)
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(project.name)
  const [copied, setCopied] = useState(false)
  const [movingId, setMovingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [assetsVersion, setAssetsVersion] = useState(0)

  const saveProject = async (patch: UpdateProject) => {
    setActionError(null)
    const response = await fetch(projectPath(workspaceId, brandId, project.id, 'data'), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    })
    const updated = ProjectSummary.parse(await readJson(response))
    setProject(updated)
    setAssetsVersion((v) => v + 1)
    router.refresh()
    return updated
  }

  const rename = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = nameDraft.trim()
    if (!trimmed || trimmed === project.name) {
      setRenaming(false)
      setNameDraft(project.name)
      return
    }
    try {
      await saveProject({ name: trimmed })
      setRenaming(false)
    } catch {
      setActionError(h.saveFailed)
    }
  }

  const toggleArchive = () =>
    saveProject({ archived: project.archivedAt === null }).catch(() => setActionError(h.saveFailed))

  const deleteProject = async () => {
    if (!window.confirm(format(h.deleteConfirm, { name: project.name }))) return
    try {
      const response = await fetch(projectPath(workspaceId, brandId, project.id, 'data'), { method: 'DELETE' })
      if (!response.ok) throw new Error('delete failed')
      router.push(projectsPath(workspaceId, brandId))
      router.refresh()
    } catch {
      setActionError(h.saveFailed)
    }
  }

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // The clipboard is out of reach outside a secure page; the address bar still holds the link.
    }
  }

  const moveDraftIn = async (draft: ProjectDesignCard) => {
    setMovingId(draft.id)
    setActionError(null)
    try {
      const response = await fetch(brandPath(workspaceId, brandId, 'designs', draft.id, 'data'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId: project.id }),
      })
      await readJson(response)
      setDrafts((prev) => prev.filter((item) => item.id !== draft.id))
      setDesigns((prev) => [{ ...draft, projectId: project.id }, ...prev])
      setProject((prev) => ({ ...prev, designCount: prev.designCount + 1 }))
      setAssetsVersion((v) => v + 1)
      router.refresh()
    } catch {
      setActionError(h.saveFailed)
    } finally {
      setMovingId(null)
    }
  }

  return (
    <div className="flex flex-col">
      <nav aria-label={h.breadcrumb} className="flex h-5 items-center gap-1.5 text-ctl-sm text-muted">
        <Link
          href={projectsPath(workspaceId, brandId)}
          className={cn('rounded-sm transition-colors duration-[var(--chrome-fast)] hovered:text-text', FOCUS_RING)}
        >
          {h.breadcrumb}
        </Link>
        <span aria-hidden>/</span>
        <span aria-current="page" className="truncate font-medium text-text">
          {project.name}
        </span>
      </nav>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {renaming ? (
          <form onSubmit={rename} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <Field
              name="project-name"
              aria-label={h.rename}
              maxLength={120}
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setRenaming(false)
                  setNameDraft(project.name)
                }
              }}
              autoFocus
              className="h-11.5 max-w-xl font-display text-heading-lg font-medium"
            />
            <Button type="submit" variant="primary" size="md">
              {h.save}
            </Button>
          </form>
        ) : (
          <h1 className="min-w-0 font-display text-[2.5rem] leading-[2.875rem] font-medium tracking-[-0.035em] text-text [font-stretch:96%]">
            {project.name}
          </h1>
        )}
        {project.archivedAt && !renaming && (
          <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-micro text-muted">
            {h.archivedBadge}
          </span>
        )}
        <div className="flex-1" />
        <Button variant="secondary" size="lg" onClick={() => void share()} className="ps-3.5 pe-3 text-ctl-sm">
          {copied ? <CheckIcon aria-hidden className="size-4" /> : <UploadSimpleIcon aria-hidden className="size-4" />}
          <span aria-live="polite">{copied ? h.copied : h.share}</span>
        </Button>
        {canEdit && (
          <Menu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            label={h.more}
            place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
            trigger={
              <Button
                variant="secondary"
                size="icon"
                aria-label={h.more}
                data-testid="project-more-menu"
                className="size-11 bg-bg"
              >
                <DotsThreeIcon aria-hidden className="size-4" />
              </Button>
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
                <PencilSimpleIcon aria-hidden className="size-3.5" />
                {h.rename}
              </span>
            </MenuItem>
            <MenuItem label={project.archivedAt ? h.unarchive : h.archive} onSelect={() => void toggleArchive()}>
              <span className="flex items-center gap-2">
                <ArchiveIcon aria-hidden className="size-3.5" />
                {project.archivedAt ? h.unarchive : h.archive}
              </span>
            </MenuItem>
            <MenuDivider />
            <MenuItem label={h.delete} danger onSelect={() => void deleteProject()}>
              <span className="flex items-center gap-2">
                <TrashIcon aria-hidden className="size-3.5" />
                {h.delete}
              </span>
            </MenuItem>
          </Menu>
        )}
      </div>

      <p className="mt-1.5 font-mono text-label text-muted tabular-nums">
        {projectMetaLine(locale, t, project, designs.length)}
      </p>

      {actionError && (
        <p role="alert" className="mt-2 text-ctl-sm text-danger">
          {actionError}
        </p>
      )}

      <div className="mt-6.5 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
        <ProjectBoardHero
          workspaceId={workspaceId}
          brandId={brandId}
          projectId={project.id}
          boardId={project.boardId}
          view={boardView}
          canEdit={canEdit}
        />
        <ProjectBrief
          workspaceId={workspaceId}
          brandId={brandId}
          project={project}
          canEdit={canEdit}
          onSave={saveProject}
          onError={setActionError}
        />
      </div>

      <ProjectDesignsSection
        workspaceId={workspaceId}
        brandId={brandId}
        projectId={project.id}
        designs={designs}
        drafts={drafts}
        canEdit={canEdit}
        movingId={movingId}
        onMoveDraftIn={(draft) => void moveDraftIn(draft)}
      />

      <section aria-labelledby="project-assets-heading" className="mt-10 flex flex-col">
        <AssetBrowser
          mode="page"
          context={{ workspaceId, brandId, projectId: project.id }}
          viewOnly={!canEdit}
          changed={assetsVersion}
          pageHeader={{ title: h.assets, headingId: 'project-assets-heading', level: 'h2' }}
        />
      </section>
    </div>
  )
}
