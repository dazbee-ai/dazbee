'use client'

// The project page's side column (`mocks/03-projects` project): the brief in a card with Edit, its
// first paragraph in ink and the rest muted, and the reference pictures three across with Add; with
// none yet, Add beside two empty slots and a line on what they are for. Both save through the
// projects route.
import { useState } from 'react'

import { MAX_PROJECT_ATTACHMENTS, MAX_PROJECT_BRIEF, type ProjectSummary, type UpdateProject } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { FieldArea } from '@/components/ui/field.tsx'
import { TextLinesIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { sendAsset } from '@/lib/upload-asset.ts'

import { briefParagraphs } from './project-cards.ts'
import { uploadEach } from './project-flows.ts'
import { AddPicture, ReferencePicture } from './reference-pictures.tsx'

/** How many slots the reference pictures show while there are none: Add and two empty ones. */
const EMPTY_SLOTS = 2

export function ProjectBrief({
  workspaceId,
  brandId,
  project,
  canEdit,
  onSave,
  onError,
}: {
  workspaceId: string
  brandId: string
  project: ProjectSummary
  canEdit: boolean
  /** Saves a change to the project through the projects route; rejects when it did not save. */
  onSave: (patch: UpdateProject) => Promise<unknown>
  onError: (message: string) => void
}) {
  const t = useMessages()
  const h = t.projects.hub
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(project.brief)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const refs = project.attachmentAssetIds
  const paragraphs = briefParagraphs(project.brief)

  const saveBrief = async () => {
    setSaving(true)
    try {
      await onSave({ brief: draft.trim() })
      setEditing(false)
    } catch {
      onError(h.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  const addRefs = async (files: File[]) => {
    setUploading(true)
    const { added, failed } = await uploadEach(files, MAX_PROJECT_ATTACHMENTS - refs.length, (file) =>
      sendAsset(workspaceId, brandId, file, () => {}, { projectId: project.id }),
    )
    if (failed) onError(t.projects.dialog.uploadFailed)
    try {
      if (added.length > 0) await onSave({ attachmentAssetIds: [...refs, ...added] })
    } catch {
      onError(h.saveFailed)
    } finally {
      setUploading(false)
    }
  }

  const removeRef = (assetId: string) =>
    onSave({ attachmentAssetIds: refs.filter((id) => id !== assetId) }).catch(() => onError(h.saveFailed))

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-labelledby="project-brief-heading"
        className="flex flex-col gap-2.5 rounded-[1.25rem] border border-line-strong bg-bg px-5 py-4.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="project-brief-heading" className="flex items-center gap-2 text-body font-semibold text-text">
            <TextLinesIcon aria-hidden className="size-4" />
            {h.brief}
          </h2>
          {canEdit && !editing && (
            <button
              type="button"
              data-testid="edit-brief-button"
              onClick={() => {
                setDraft(project.brief)
                setEditing(true)
              }}
              className={cn(
                'cursor-pointer rounded-md text-ctl-sm font-semibold text-text transition-colors duration-[var(--chrome-fast)] hovered:text-accent-text',
                FOCUS_RING,
              )}
            >
              {h.edit}
            </button>
          )}
        </div>

        {editing ? (
          <div className="flex flex-col gap-2.5">
            <FieldArea
              name="project-brief"
              aria-labelledby="project-brief-heading"
              rows={6}
              maxLength={MAX_PROJECT_BRIEF}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={h.briefPlaceholder}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" size="md" disabled={saving} onClick={() => setEditing(false)}>
                {h.cancel}
              </Button>
              <Button variant="primary" size="md" disabled={saving} onClick={() => void saveBrief()}>
                {saving ? h.saving : h.save}
              </Button>
            </div>
          </div>
        ) : paragraphs.length > 0 ? (
          paragraphs.map((paragraph, index) => (
            <p
              key={index}
              className={cn('text-body leading-[1.55] whitespace-pre-wrap', index === 0 ? 'text-text' : 'text-muted')}
            >
              {paragraph}
            </p>
          ))
        ) : (
          <p className="text-body text-muted">{h.noBrief}</p>
        )}
      </section>

      <section aria-labelledby="project-refs-heading" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="project-refs-heading" className="text-body font-semibold text-text">
            {h.references}
          </h2>
          {refs.length > 0 && <span className="font-mono text-label text-muted tabular-nums">{refs.length}</span>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {refs.map((assetId) => (
            <ReferencePicture
              key={assetId}
              workspaceId={workspaceId}
              brandId={brandId}
              assetId={assetId}
              removeLabel={h.removeRef}
              onRemove={canEdit ? () => void removeRef(assetId) : undefined}
              className="aspect-square"
            />
          ))}
          {canEdit && refs.length < MAX_PROJECT_ATTACHMENTS && (
            <AddPicture
              label={uploading ? t.projects.dialog.uploading : h.addRef}
              disabled={uploading}
              onFiles={(files) => void addRefs(files)}
              className="aspect-square text-label"
            />
          )}
          {canEdit &&
            refs.length === 0 &&
            Array.from({ length: EMPTY_SLOTS }, (_, index) => (
              <span
                key={index}
                aria-hidden
                className="aspect-square rounded-[0.625rem] border border-dashed border-line-strong"
              />
            ))}
        </div>
        {refs.length === 0 && <p className="text-label text-muted">{h.refsHint}</p>}
      </section>
    </div>
  )
}
