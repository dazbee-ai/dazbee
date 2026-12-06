'use client'

// Modal dialog for creating a new Project with a name, optional brief, and optional reference
// pictures (uploaded via `sendAsset` so they immediately attach to the new project).
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

import { ProjectSummary } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { DIALOG_BACKDROP } from '@/components/ui/looks.ts'
import { brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { sendAsset } from '@/lib/upload-asset.ts'

const MAX_REFS = 20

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
  onCreated?: (project: ProjectSummary) => void
  /** Whether making the project keeps the page open, as Home does, rather than opening the project. */
  stay?: boolean
}) {
  const t = useMessages()
  const d = t.projects.dialog
  const router = useRouter()
  const titleId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [name, setName] = useState('')
  const [brief, setBrief] = useState('')
  const [refIds, setRefIds] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    const id = requestAnimationFrame(() => nameRef.current?.focus())
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, saving, onClose])

  if (!open) return null

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setError(null)
    setUploading(true)
    try {
      const remaining = Math.max(0, MAX_REFS - refIds.length)
      const picked = [...files].slice(0, remaining)
      const uploaded: string[] = []
      for (const file of picked) {
        const asset = await sendAsset(workspaceId, brandId, file, () => {})
        uploaded.push(asset.id)
      }
      setRefIds((prev) => [...prev, ...uploaded])
    } catch {
      setError(d.uploadFailed)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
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
        body: JSON.stringify({
          name: trimmed,
          brief: brief.trim(),
          attachmentAssetIds: refIds,
        }),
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
      className={`fixed inset-0 z-50 grid place-items-center p-4 ${DIALOG_BACKDROP}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="new-project-dialog"
        className="w-full max-w-[32rem] rounded-[1.25rem] border border-line-strong bg-bg p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[1.25rem] font-semibold tracking-tight text-text">
              {d.title}
            </h2>
            <p className="mt-1 text-small leading-relaxed text-muted">{d.subtitle}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={d.close}
            onClick={onClose}
            disabled={saving}
            className="shrink-0 rounded-full"
          >
            <XIcon size={16} />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="new-project-name" className="text-small font-medium text-text">
              {d.nameLabel}
            </label>
            <input
              ref={nameRef}
              id="new-project-name"
              name="name"
              type="text"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={d.namePlaceholder}
              disabled={saving}
              className="h-10 w-full rounded-[0.625rem] border border-line-strong bg-surface px-3 text-label text-text placeholder:text-subtle focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="new-project-brief" className="text-small font-medium text-text">
              {d.briefLabel}
            </label>
            <textarea
              id="new-project-brief"
              name="brief"
              rows={4}
              maxLength={8000}
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              placeholder={d.briefPlaceholder}
              disabled={saving}
              className="w-full resize-y rounded-[0.625rem] border border-line-strong bg-surface px-3 py-2.5 text-label text-text placeholder:text-subtle focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-small font-medium text-text">{d.refsLabel}</span>
              <span className="font-mono text-caption text-subtle">{d.refsOptional}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {refIds.map((assetId) => (
                <div
                  key={assetId}
                  className="group relative size-14 overflow-hidden rounded-[0.5rem] border border-line bg-raised"
                >
                  <img
                    src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
                    alt=""
                    className="size-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={d.removePicture}
                    onClick={() => setRefIds((prev) => prev.filter((id) => id !== assetId))}
                    className="absolute inset-e-1 top-1 grid size-5 place-items-center rounded-full bg-bg/90 text-text opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <XIcon size={11} />
                  </button>
                </div>
              ))}
              {refIds.length < MAX_REFS && (
                <label
                  htmlFor="new-project-refs"
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[0.625rem] border border-dashed border-line-strong px-3 text-small font-medium text-muted transition-colors hover:border-accent hover:text-text"
                >
                  <PlusIcon size={14} aria-hidden />
                  <span>{uploading ? d.uploading : d.addPictures}</span>
                  <input
                    ref={fileRef}
                    id="new-project-refs"
                    name="references"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    disabled={uploading || saving}
                    onChange={(event) => void handleFiles(event.target.files)}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}

          <div className="mt-2 flex items-center justify-end gap-2">
            <Button variant="ghost" size="lg" onClick={onClose} disabled={saving} className="rounded-full">
              {d.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={saving || uploading}
              data-testid="new-project-submit"
              className="rounded-full px-5"
            >
              {saving ? d.creating : d.create}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
