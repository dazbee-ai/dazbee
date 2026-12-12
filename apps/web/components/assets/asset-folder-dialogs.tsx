'use client'

// Modal dialogs for creating, renaming, moving, and safely deleting user asset folders.
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { AssetFolderSummary, AssetFolderTree } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { FolderIcon, XIcon } from '@/components/ui/icons.tsx'
import { DANGER_SOLID, DIALOG_BACKDROP, FOCUS_RING, SECTION_TITLE } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { canMoveFolderTo, flattenedFolderTargets, type FolderDropTarget } from './asset-folders-model.ts'

/** Dialog for creating a new folder or renaming an existing folder. */
export function FolderNameDialog({
  mode,
  initialName = '',
  open,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'rename'
  initialName?: string
  open: boolean
  onClose: () => void
  onSubmit: (name: string) => Promise<void>
}) {
  const f = useMessages().editor.assetLibrary.folders
  const titleId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initialName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName(initialName)
    setError(null)
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [open, initialName])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, saving, onClose])

  if (!open) return null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError(f.nameRequired)
      inputRef.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSubmit(trimmed)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className={cn('backdrop-in fixed inset-0 z-50 grid place-items-center p-4', DIALOG_BACKDROP)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-in w-full max-w-105 rounded-[1.25rem] border border-line-strong bg-bg px-6 pt-5 pb-5 text-text"
      >
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className={SECTION_TITLE}>
              {mode === 'create' ? f.createTitle : f.renameTitle}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label={f.cancel}
              onClick={onClose}
              disabled={saving}
              className="size-9"
            >
              <XIcon aria-hidden className="size-4" />
            </Button>
          </div>
          <Field
            ref={inputRef}
            name="folder-name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={f.namePlaceholder}
            disabled={saving}
          />
          {error && (
            <p role="alert" className="text-ctl-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
            <Button variant="secondary" size="md" onClick={onClose} disabled={saving}>
              {f.cancel}
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={saving}>
              {mode === 'create' ? (saving ? f.creating : f.create) : saving ? f.saving : f.save}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

/** Dialog for picking a destination folder when moving a user folder. */
export function MoveFolderDialog({
  folder,
  tree,
  onClose,
  onMove,
}: {
  folder: AssetFolderSummary | null
  tree: AssetFolderTree
  onClose: () => void
  onMove: (folderId: string, target: FolderDropTarget) => Promise<void>
}) {
  const f = useMessages().editor.assetLibrary.folders
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (folder) setError(null)
  }, [folder])

  useEffect(() => {
    if (!folder) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [folder, busy, onClose])

  if (!folder) return null

  const targets = flattenedFolderTargets(tree, { root: f.brandRoot }, { excludeFolderId: folder.id })

  const pick = async (target: FolderDropTarget) => {
    setBusy(true)
    setError(null)
    try {
      await onMove(folder.id, target)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className={cn('backdrop-in fixed inset-0 z-50 grid place-items-center p-4', DIALOG_BACKDROP)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-in flex max-h-[min(28rem,80dvh)] w-full max-w-105 flex-col rounded-[1.25rem] border border-line-strong bg-bg px-6 pt-5 pb-5 text-text"
      >
        <div className="flex items-center justify-between gap-3 pb-3">
          <h2 id={titleId} className={cn(SECTION_TITLE, 'truncate')}>
            {format(f.moveTitle, { name: folder.name })}
          </h2>
          <Button variant="ghost" size="icon" aria-label={f.cancel} onClick={onClose} disabled={busy} className="size-9">
            <XIcon aria-hidden className="size-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          <ul className="flex flex-col gap-0.5">
            {targets.map((entry) => {
              const allowed = canMoveFolderTo(tree, folder.id, entry.target)
              return (
                <li key={entry.key}>
                  <button
                    type="button"
                    disabled={busy || !allowed}
                    onClick={() => void pick(entry.target)}
                    style={{ paddingInlineStart: `${0.625 + entry.depth * 1}rem` }}
                    className={cn(
                      'flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg pe-3 text-start text-small transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-40',
                      FOCUS_RING,
                    )}
                  >
                    <FolderIcon
                      aria-hidden
                      className={cn('size-4 shrink-0', entry.isProject ? 'text-accent-text' : 'text-muted')}
                    />
                    <span className="truncate">{entry.label}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
        {error && (
          <p role="alert" className="pt-2 text-ctl-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** Safe delete confirmation dialog: reminds the user that contained assets move up and are never deleted. */
export function DeleteFolderDialog({
  folder,
  onClose,
  onConfirm,
}: {
  folder: AssetFolderSummary | null
  onClose: () => void
  onConfirm: (folderId: string) => Promise<void>
}) {
  const f = useMessages().editor.assetLibrary.folders
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (folder) setError(null)
  }, [folder])

  useEffect(() => {
    if (!folder) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [folder, busy, onClose])

  if (!folder) return null

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await onConfirm(folder.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className={cn('backdrop-in fixed inset-0 z-50 grid place-items-center p-4', DIALOG_BACKDROP)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-in flex w-full max-w-105 flex-col gap-3 rounded-[1.25rem] border border-line-strong bg-bg px-6 pt-5 pb-5 text-text"
      >
        <h2 id={titleId} className={SECTION_TITLE}>
          {format(f.deleteTitle, { name: folder.name })}
        </h2>
        <p className="text-body text-muted">{f.deleteNote}</p>
        {error && (
          <p role="alert" className="text-ctl-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <Button variant="secondary" size="md" onClick={onClose} disabled={busy}>
            {f.cancel}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className={cn(
              DANGER_SOLID,
              'h-9 cursor-pointer rounded-full px-4 text-ctl-sm font-semibold disabled:opacity-50',
              FOCUS_RING,
            )}
          >
            {busy ? f.deleting : f.delete}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
