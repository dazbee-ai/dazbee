'use client'

// Floating bottom `# New round` prompt bar on the Board (`mocks/04-board`): paperclip reference
// uploads, single Size picker, Fast/Precise segmented toggle, and cobalt send button starting
// `POST .../boards/[boardId]/ai/jobs` (`kind: 'round'`) on the active Board page.
import * as Popover from '@radix-ui/react-popover'
import { type FormEvent, useRef, useState } from 'react'

import { AiJobRefused, type AiMode, type AssetSummary, type BoardPageId, MAX_REFERENCES } from '@dazbee/schema'

import {
  ArrowUpIcon,
  AttachmentIcon,
  CaretDownIcon,
  CheckIcon,
  CircleNotchIcon,
  FrameCornersIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords, STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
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
  const [formatId, setFormatId] = useState<StudioFormatId>('social')
  const [size, setSize] = useState({ width: 1080, height: 1350 })
  const [sizeOpen, setSizeOpen] = useState(false)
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
          size,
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

  const sizeLabel = format(s.sizeLabel, {
    name: s.formats[formatId],
    dims: formatId === 'print' ? s.printMeta : `${size.width}×${size.height}`,
  })

  return (
    <div
      data-testid="board-new-round-bar"
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto absolute inset-x-4 bottom-16 z-20 mx-auto flex w-[min(640px,calc(100%-32px))] flex-col gap-1.25 lg:bottom-4.5 lg:w-[min(640px,calc(100%-280px))]"
    >
      <div className="flex items-baseline justify-between gap-2 px-1 text-[0.65625rem] leading-[0.8125rem]">
        <span className="font-semibold text-text">{a.newRoundEyebrow}</span>
        <span className="hidden font-mono text-muted sm:inline">
          {pickedSection ? format(a.newRoundInSection, { title: pickedSection.title }) : a.newRoundHint}
        </span>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-1.5 rounded-[1rem] border-[1.5px] border-accent bg-prompt-bg ps-3.5 pe-2 pt-2.5 pb-2"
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
          className="h-6 w-full bg-transparent text-[0.90625rem] leading-[1.45] text-text placeholder:text-muted focus:outline-none"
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
              className="studio-btn grid size-9 shrink-0 cursor-pointer place-items-center rounded-full border border-line bg-bg text-text disabled:opacity-50"
            >
              {uploading ? (
                <CircleNotchIcon size={16} className="animate-spin" aria-hidden />
              ) : (
                <AttachmentIcon size={16} aria-hidden />
              )}
            </button>

            <Popover.Root open={sizeOpen} onOpenChange={setSizeOpen}>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="studio-ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-transparent ps-2.5 pe-2 text-[0.78125rem] font-medium whitespace-nowrap text-text"
                >
                  <FrameCornersIcon size={14} aria-hidden />
                  <span className="tabular-nums">{sizeLabel}</span>
                  <CaretDownIcon size={12} aria-hidden className="text-muted" />
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="top"
                  align="start"
                  sideOffset={8}
                  className="pop-in z-40 w-60 rounded-[0.875rem] border border-line-strong bg-bg p-1.5 outline-none"
                >
                  {STUDIO_FORMATS.map((fmt) => {
                    const picked = formatId === fmt.id
                    const dims = fmt.id === 'print' ? s.printMeta : `${fmt.width}×${fmt.height}`
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => {
                          setFormatId(fmt.id)
                          setSize({ width: fmt.width, height: fmt.height })
                          setSizeOpen(false)
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-row px-2.5 py-1.5 text-start text-small text-text hover:bg-hover"
                      >
                        <span
                          className={cn(
                            'grid size-3.5 shrink-0 place-items-center rounded-full border',
                            picked ? 'border-accent bg-accent-solid text-on-accent' : 'border-line-strong',
                          )}
                        >
                          {picked && <CheckIcon size={9} weight="bold" aria-hidden />}
                        </span>
                        <span className="flex-1 font-medium">{s.formats[fmt.id]}</span>
                        <span className="font-mono text-caption text-subtle tabular-nums">{dims}</span>
                      </button>
                    )
                  })}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>

          <div className="flex items-center gap-1.5">
            <div
              role="radiogroup"
              aria-label={s.mode.label}
              className="inline-flex items-center gap-0.5 rounded-full bg-surface p-0.75"
            >
              {(['fast', 'precise'] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  role="radio"
                  aria-checked={mode === choice}
                  onClick={() => setMode(choice)}
                  className={cn(
                    'h-7.5 cursor-pointer rounded-full px-3 text-[0.78125rem] font-medium transition-colors duration-150',
                    mode === choice ? 'bg-text text-bg' : 'text-muted hover:text-text',
                  )}
                >
                  {s.mode[choice]}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting || uploading || !words.trim()}
              aria-label={a.startRound}
              data-testid="board-new-round-submit"
              className="studio-btn grid size-9.5 shrink-0 cursor-pointer place-items-center rounded-full border border-text bg-accent-solid text-on-accent disabled:opacity-50"
            >
              {submitting ? (
                <CircleNotchIcon size={16} className="animate-spin" aria-hidden />
              ) : (
                <ArrowUpIcon size={17} weight="bold" aria-hidden />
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
