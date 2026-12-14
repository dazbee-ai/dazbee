'use client'

// Floating bottom `# New round` prompt bar on the Board (`mocks/04-board`): paperclip reference
// uploads, single Size picker, Fast/Precise segmented toggle, and send button starting
// `POST .../boards/[boardId]/ai/jobs` (`kind: 'round'`) on the active Board page.
import { type FormEvent, useRef, useState } from 'react'

import { AiJobRefused, type AiMode, type AssetSummary, type BoardPageId, MAX_REFERENCES } from '@dazbee/schema'

import { ArrowUpIcon, AttachmentIcon, CircleNotchIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { SegmentedControl } from '@/components/ui/radio-group.tsx'
import { RoundSizePopover, useRoundSize } from '@/components/ui/round-size-popover.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { IMAGE_ACCEPT, sendAsset } from '@/lib/upload-asset.ts'

export function NewRoundBar({
  workspaceId,
  brandId,
  boardId,
  activePageId,
  pickedSection,
  onRoundStarted,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  activePageId: BoardPageId
  /** The section picked on the Board, which the round's pictures go into; null makes a new section. */
  pickedSection: { id: string; title: string } | null
  onRoundStarted: (sectionId: string) => void
}) {
  const t = useMessages()
  const a = t.board.ai
  const s = t.home.studio

  const fileRef = useRef<HTMLInputElement>(null)
  const [words, setWords] = useState('')
  const roundSize = useRoundSize()
  const [mode, setMode] = useState<AiMode>('fast')
  const [uploads, setUploads] = useState<AssetSummary[]>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleFiles = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return
    setUploading(true)
    setError(null)
    try {
      const room = Math.max(0, MAX_REFERENCES - uploads.length)
      const added: AssetSummary[] = []
      for (const file of [...picked].slice(0, room)) {
        added.push(await sendAsset(workspaceId, brandId, file, () => {}))
      }
      setUploads((prev) => [...prev, ...added])
    } catch {
      setError(t.board.items.uploadFailed)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    const trimmed = words.trim()
    if (!trimmed || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const sectionId = pickedSection?.id ?? crypto.randomUUID()
      const takeIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'round',
          pageId: activePageId,
          sectionId,
          takeIds,
          words: trimmed,
          pictures: uploads.map((u) => u.id),
          size: roundSize.size,
          mode,
        }),
      })
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setError(refusedWords(refusalKey(refusal), t) ?? a.startedError)
        setSubmitting(false)
        return
      }
      setWords('')
      setUploads([])
      aiJobStarted()
      onRoundStarted(sectionId)
    } catch {
      setError(a.startedError)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      data-testid="board-new-round-bar"
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto absolute inset-x-4 bottom-16 z-20 mx-auto flex w-[min(640px,calc(100%-32px))] flex-col gap-1.25 lg:bottom-4.5 lg:w-[min(640px,calc(100%-380px))]"
    >
      <div className="flex items-baseline justify-between gap-2 px-1 text-micro leading-[0.8125rem]">
        <span className="font-semibold text-text">{a.newRoundEyebrow}</span>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="relative flex flex-col gap-2 rounded-[0.75rem] border border-line bg-side px-3.5 py-2.5 shadow-panel transition-colors duration-[var(--chrome-fast)] focus-within:border-accent"
      >
        {uploads.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {uploads.map((asset) => (
              <div
                key={asset.id}
                className="group relative size-10 overflow-hidden rounded-[0.4375rem] border border-line bg-raised"
              >
                <img
                  src={brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')}
                  alt=""
                  className="size-full object-cover"
                />
                <button
                  type="button"
                  aria-label={t.board.items.delete}
                  onClick={() => setUploads((prev) => prev.filter((item) => item.id !== asset.id))}
                  className="absolute inset-e-0.5 top-0.5 grid size-4 cursor-pointer place-items-center rounded-full bg-bg/90 text-text opacity-0 group-hover:opacity-100"
                >
                  <XIcon size={10} />
                </button>
              </div>
            ))}
          </div>
        )}

        <input
          id="board-new-round-prompt"
          name="new-round-prompt"
          type="text"
          maxLength={4000}
          value={words}
          onChange={(event) => {
            setWords(event.target.value)
            if (error) setError(null)
          }}
          placeholder={a.newRoundPlaceholder}
          className="h-6 w-full bg-transparent text-small leading-[1.45] text-text placeholder:text-muted focus:outline-none"
        />

        <input
          ref={fileRef}
          id="board-new-round-files"
          name="new-round-files"
          type="file"
          tabIndex={-1}
          accept={IMAGE_ACCEPT}
          multiple
          onChange={(event) => void handleFiles(event.target.files)}
          className="sr-only"
        />

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={uploading}
              aria-label={s.attach}
              onClick={() => fileRef.current?.click()}
              className={cn(
                'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md bg-surface text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed disabled:opacity-50',
                FOCUS_RING,
              )}
            >
              {uploading ? (
                <CircleNotchIcon size={14} className="animate-spin" aria-hidden />
              ) : (
                <AttachmentIcon size={14} aria-hidden />
              )}
            </button>

            <div className="[&_[data-testid=board-size-picker]]:h-7 [&_[data-testid=board-size-picker]]:gap-1.5 [&_[data-testid=board-size-picker]]:rounded-md [&_[data-testid=board-size-picker]]:bg-surface [&_[data-testid=board-size-picker]]:px-2 [&_[data-testid=board-size-picker]]:text-caption [&_[data-testid=board-size-picker]]:text-text [&_[data-testid=board-size-picker]]:hover:bg-hover">
              <RoundSizePopover compact {...roundSize} />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <SegmentedControl
              label={s.mode.label}
              options={['fast', 'precise'] as const}
              value={mode}
              onPick={setMode}
              labels={{ fast: s.mode.fast, precise: s.mode.precise }}
              look="track"
              className="h-7 items-center rounded-md border-transparent bg-surface p-0.5 [&_[role=radio]]:h-6 [&_[role=radio]]:rounded-[0.3125rem] [&_[role=radio]]:px-2 [&_[role=radio]]:text-caption"
            />

            <button
              type="submit"
              disabled={submitting || uploading || !words.trim()}
              aria-label={a.startRound}
              data-testid="board-new-round-submit"
              className={cn(
                'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md bg-accent-solid text-on-accent transition-colors duration-[var(--chrome-fast)] hover:bg-accent-solid-hover active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45',
                FOCUS_RING,
              )}
            >
              {submitting ? (
                <CircleNotchIcon size={14} className="animate-spin" aria-hidden />
              ) : (
                <ArrowUpIcon size={14} weight="bold" aria-hidden />
              )}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <p role="alert" className="px-2 text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
