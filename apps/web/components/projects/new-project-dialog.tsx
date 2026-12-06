'use client'

// The New project dialog (`mocks/03-projects` projects-new): Name, Brief ("You can change it later")
// and optional Reference pictures, uploaded into the brand's assets as they are added, then Cancel
// and Create project. It has no shadow; the page behind fades instead. It rises in and sinks out
// with the motion tokens, closes on Esc and a press outside, and opens the new project once made.
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

import { MAX_PROJECT_ATTACHMENTS, MAX_PROJECT_BRIEF, ProjectSummary } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { Field, FieldArea } from '@/components/ui/field.tsx'
import { XIcon } from '@/components/ui/icons.tsx'
import { DIALOG_BACKDROP } from '@/components/ui/looks.ts'
import { brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { sendAsset } from '@/lib/upload-asset.ts'

import { uploadEach } from './project-flows.ts'
import { AddPicture, ReferencePicture } from './reference-pictures.tsx'

export function NewProjectDialog({
  open,
  onClose,
  workspaceId,
  brandId,
  onCreated,
  stay = false,
}: {
  open: boolean
  onClose: () => void
  workspaceId: string
  brandId: string
  /** Told of the new project before the page opens it. */
  onCreated?: (project: ProjectSummary) => void
  /** Whether making the project keeps the page open, as Home does, rather than opening the project. */
  stay?: boolean
}) {
  const t = useMessages()
  const d = t.projects.dialog
  const router = useRouter()
  const titleId = useId()
  const nameRef = useRef<HTMLInputElement>(null)

  const [name, setName] = useState('')
  const [brief, setBrief] = useState('')
  const [refIds, setRefIds] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Kept on the page after `open` turns false until its fade ends.
  const [shown, setShown] = useState(open)
  if (open && !shown) {
    setShown(true)
    setError(null)
  }
  const busy = saving || uploading

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => nameRef.current?.focus())
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, saving, onClose])

  if (!shown) return null
  const state = open ? 'open' : 'closed'

  const handleFiles = async (files: File[]) => {
    setError(null)
    setUploading(true)
    const { failed } = await uploadEach(
      files,
      MAX_PROJECT_ATTACHMENTS - refIds.length,
      (file) => sendAsset(workspaceId, brandId, file, () => {}),
      (id) => setRefIds((prev) => [...prev, id]),
    )
    if (failed) setError(d.uploadFailed)
    setUploading(false)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError(d.nameRequired)
      nameRef.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    try {
      const response = await fetch(brandPath(workspaceId, brandId, 'projects', 'data'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: trimmed, brief: brief.trim(), attachmentAssetIds: refIds }),
      })
      const created = ProjectSummary.parse(await readJson(response))
      setName('')
      setBrief('')
      setRefIds([])
      onCreated?.(created)
      onClose()
      if (!stay) router.push(projectPath(workspaceId, brandId, created.id))
      // The sidebar's project list is drawn on the server.
      router.refresh()
    } catch {
      setError(d.failed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-state={state}
      className={cn(
        'backdrop-in fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4 md:items-start md:pt-27.5',
        DIALOG_BACKDROP,
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose()
      }}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && !open) setShown(false)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-state={state}
        data-testid="new-project-dialog"
        className="modal-in w-full max-w-145 rounded-[1.25rem] border border-line-strong bg-bg px-6 pt-5.5 pb-5 text-text"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4.5" noValidate>
          <div className="flex items-center justify-between gap-4">
            <h2 id={titleId} className="text-xl font-medium tracking-[-0.02em]">
              {d.title}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label={d.close}
              onClick={onClose}
              disabled={saving}
              className="size-10 text-text"
            >
              <XIcon aria-hidden className="size-4.5" />
            </Button>
          </div>

          <label className="flex flex-col gap-2">
            <span className="text-ctl-sm font-semibold">{d.nameLabel}</span>
            <Field
              ref={nameRef}
              name="name"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={d.namePlaceholder}
              aria-invalid={error === d.nameRequired || undefined}
              disabled={saving}
            />
          </label>

          <label className="flex flex-col gap-2">
            <span className="flex items-baseline justify-between gap-2 text-ctl-sm font-semibold">
              {d.briefLabel}
              <span className="text-label font-normal text-muted">{d.briefHint}</span>
            </span>
            <FieldArea
              name="brief"
              rows={4}
              maxLength={MAX_PROJECT_BRIEF}
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              placeholder={d.briefPlaceholder}
              disabled={saving}
              className="h-32.5"
            />
          </label>

          <div className="flex flex-col gap-2">
            <span className="flex items-baseline justify-between gap-2 text-ctl-sm font-semibold">
              {d.refsLabel}
              <span className="text-label font-normal text-muted">{d.refsOptional}</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {refIds.map((assetId) => (
                <ReferencePicture
                  key={assetId}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  assetId={assetId}
                  removeLabel={d.removePicture}
                  onRemove={() => setRefIds((prev) => prev.filter((id) => id !== assetId))}
                  className="size-18"
                />
              ))}
              {refIds.length < MAX_PROJECT_ATTACHMENTS && (
                <AddPicture
                  label={uploading ? d.uploading : d.add}
                  disabled={busy}
                  onFiles={(files) => void handleFiles(files)}
                  className="size-18 text-micro"
                />
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-ctl-sm text-danger">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-line pt-4.5">
            <Button variant="secondary" size="lg" onClick={onClose} disabled={saving} className="text-ctl-sm">
              {d.cancel}
            </Button>
            <Button type="submit" variant="primary" size="lg" disabled={busy} data-testid="new-project-submit">
              {saving ? d.creating : d.create}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
