'use client'

// Confirm dialog for promoting 1..20 Board Takes into an editable multi-frame Design
// (`mocks/07-make-editable`): proportional take previews, editable design name, destination
// project note, 3 expectation bullets, and `POST .../boards/[boardId]/make-editable`.
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState } from 'react'

import { type BoardContent, MakeEditableResult } from '@dazbee/schema'

import {
  ArrowUpRightIcon,
  CircleNotchIcon,
  FolderIcon,
  FrameCornersIcon,
  StackIcon,
  WarningCircleIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { DIALOG_BACKDROP } from '@/components/ui/looks.ts'
import { boardPath, brandPath, readJson } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function MakeEditableDialog({
  workspaceId,
  brandId,
  boardId,
  projectName,
  content,
  takeIds,
  onClose,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  projectName: string | null
  content: BoardContent
  takeIds: readonly string[]
  onClose: () => void
}) {
  const t = useMessages()
  const m = t.board.makeEditable
  const router = useRouter()

  const takes = takeIds
    .map((id) => ({ id, take: content.pictures[id] }))
    .filter((entry): entry is { id: string; take: NonNullable<typeof entry.take> } => Boolean(entry.take))

  const firstTake = takes[0]?.take
  const firstSection = firstTake?.sectionId ? content.sections[firstTake.sectionId] : undefined
  const defaultName = firstTake?.name?.trim() || firstSection?.title?.trim() || t.library.untitled

  const [name, setName] = useState(defaultName)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, submitting])

  if (takes.length === 0) return null

  const distinctSections = new Set(takes.map((item) => item.take.sectionId ?? '__loose__'))
  const mixedSections = takes.length > 1 && distinctSections.size > 1

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const trimmed = name.trim()
      const response = await fetch(boardPath(workspaceId, brandId, boardId, 'make-editable'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          takeIds: takes.map((item) => item.id),
          ...(trimmed ? { name: trimmed } : {}),
        }),
      })
      const result = MakeEditableResult.parse(await readJson(response))
      const designUrl = `${brandPath(workspaceId, brandId, 'designs', result.design.id)}?layer=1&takes=${takes.length}`
      router.push(designUrl)
    } catch {
      setError(m.failed)
      setSubmitting(false)
    }
  }

  return (
    <div
      role="presentation"
      onPointerDown={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget && !submitting) onClose()
      }}
      className={`fixed inset-0 z-50 grid place-items-center p-4 ${DIALOG_BACKDROP}`}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="make-editable-title"
        data-testid="make-editable-dialog"
        onSubmit={(event) => void handleSubmit(event)}
        className="modal-in flex w-[min(520px,calc(100vw-32px))] flex-col gap-3.5 rounded-[1.125rem] border border-line-strong bg-bg p-5 text-text"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="make-editable-title" className="text-[1.125rem] font-medium tracking-[-0.02em] text-text">
            {takes.length === 1 ? m.titleSingle : m.titleMulti}
          </h2>
          <button
            type="button"
            disabled={submitting}
            aria-label={t.board.items.close}
            onClick={onClose}
            className="studio-ghost grid size-8.5 shrink-0 cursor-pointer place-items-center rounded-full text-text disabled:opacity-50"
          >
            <XIcon size={16} />
          </button>
        </div>

        {/* Proportional take thumbnail strip */}
        <div className="flex items-end gap-2.5 overflow-x-auto rounded-[0.75rem] bg-surface p-3">
          {takes.map(({ id, take }) => {
            const thumbH = 74
            const aspect = take.width > 0 && take.height > 0 ? take.width / take.height : 1
            const thumbW = Math.max(38, Math.min(140, Math.round(thumbH * aspect)))
            const dims = `${take.width}×${take.height}`
            return (
              <div key={id} className="flex shrink-0 flex-col gap-1">
                <span className="font-mono text-[0.625rem] text-muted tabular-nums">{dims}</span>
                <span
                  className="block overflow-hidden rounded-[0.4375rem] border border-line bg-bg"
                  style={{ width: thumbW, height: thumbH }}
                >
                  {take.assetId && (
                    <img
                      src={brandPath(workspaceId, brandId, 'assets', take.assetId, 'thumbnail')}
                      alt={take.name}
                      className="size-full object-cover"
                    />
                  )}
                </span>
              </div>
            )
          })}
        </div>

        {mixedSections && (
          <div className="flex items-start gap-2 rounded-[0.625rem] border border-line-strong bg-surface/60 px-3 py-2 text-[0.75rem] text-muted">
            <WarningCircleIcon size={15} aria-hidden className="mt-0.5 shrink-0 text-accent-text" />
            <span>{m.mixedSections}</span>
          </div>
        )}

        <label htmlFor="make-editable-name" className="flex flex-col gap-1.5">
          <span className="text-[0.78125rem] font-semibold text-text">{m.nameLabel}</span>
          <input
            id="make-editable-name"
            name="design-name"
            type="text"
            maxLength={120}
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={m.namePlaceholder}
            className="h-9.5 rounded-[0.625rem] border border-line bg-prompt-bg px-3 text-[0.875rem] text-text placeholder:text-subtle focus:border-accent focus:outline-none"
          />
        </label>

        <div className="flex items-center gap-2 text-[0.78125rem] text-muted">
          <FolderIcon size={15} aria-hidden className="shrink-0 text-text" />
          <span>{projectName ? format(m.goesIntoProject, { project: projectName }) : m.goesIntoDrafts}</span>
        </div>

        <ul className="flex flex-col gap-1.75 text-[0.78125rem] leading-[1.4] text-text">
          <li className="flex items-start gap-2">
            <StackIcon size={15} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            <span>{m.bulletSplit}</span>
          </li>
          <li className="flex items-start gap-2">
            <FrameCornersIcon size={15} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            <span>{m.bulletFrames}</span>
          </li>
          <li className="flex items-start gap-2">
            <ArrowUpRightIcon size={15} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            <span>{m.bulletLink}</span>
          </li>
        </ul>

        {error && (
          <p role="alert" className="text-[0.75rem] text-danger">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="studio-ghost inline-flex h-9 cursor-pointer items-center rounded-full border border-line px-3.5 text-[0.8125rem] font-medium text-text disabled:opacity-50"
          >
            {m.cancel}
          </button>
          <button
            type="submit"
            disabled={submitting}
            data-testid="make-editable-confirm"
            className="studio-btn inline-flex h-9 cursor-pointer items-center gap-1.75 rounded-full bg-accent-solid px-4 text-[0.8125rem] font-semibold text-on-accent hovered:bg-accent-solid-hover disabled:opacity-60"
          >
            {submitting && <CircleNotchIcon size={14} className="animate-spin" aria-hidden />}
            <span>{submitting ? m.making : m.confirm}</span>
          </button>
        </div>
      </form>
    </div>
  )
}
