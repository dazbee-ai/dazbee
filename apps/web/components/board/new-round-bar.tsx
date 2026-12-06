'use client'

// The Board's `# New round` prompt (`mocks/04-board`): the words, the pictures attached, then
// attach, the round's one size, Fast or Precise and the cobalt send, which starts
// `POST .../boards/[boardId]/ai/jobs` (`kind: 'round'`) as a new section on the page showing.
import { type FormEvent, useRef, useState } from 'react'

import { AiJobRefused, type AiMode, type AssetSummary, type BoardPageId, MAX_REFERENCES } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import {
  ArrowUpIcon,
  AttachmentIcon,
  CaretDownIcon,
  CheckIcon,
  CircleNotchIcon,
  FrameCornersIcon,
  HashIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { MENU_HEADING, MENU_ITEM, MENU_ITEM_ON } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { SegmentedControl } from '@/components/ui/radio-group.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, brandPath } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords, STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { IMAGE_ACCEPT, sendAsset } from '@/lib/upload-asset.ts'

const MODES = ['fast', 'precise'] as const

export function NewRoundBar({
  workspaceId,
  brandId,
  boardId,
  activePageId,
  firstRound,
  onRoundStarted,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  activePageId: BoardPageId
  /** Whether the page is empty, so this is its first round. */
  firstRound: boolean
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
      const sectionId = crypto.randomUUID()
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
      className="pointer-events-auto absolute inset-x-4 bottom-16 z-20 mx-auto flex w-[min(45rem,calc(100%-2rem))] flex-col gap-1.5 lg:bottom-8.5"
    >
      <div className="flex items-baseline justify-between gap-2 px-1 text-micro leading-[0.875rem]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-text">
          <HashIcon size={12} aria-hidden />
          {a.newRoundEyebrow}
        </span>
        <span className="hidden font-mono text-muted sm:inline">{a.newRoundHint}</span>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-1.5 rounded-[1.25rem] border-[1.5px] border-accent bg-prompt-bg ps-4.5 pe-2.5 pt-3.5 pb-2.5"
      >
        {uploads.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {uploads.map((asset) => (
              <div
                key={asset.id}
                className="group relative size-10 overflow-hidden rounded-lg border border-line bg-surface"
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
                  className="absolute inset-e-0.5 top-0.5 grid size-4 cursor-pointer place-items-center rounded-full bg-bg text-text opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <XIcon size={10} />
                </button>
              </div>
            ))}
          </div>
        )}

        <label htmlFor="board-new-round-prompt" className="sr-only">
          {firstRound ? a.firstRoundPlaceholder : a.newRoundPlaceholder}
        </label>
        <textarea
          id="board-new-round-prompt"
          name="new-round-prompt"
          rows={1}
          maxLength={4000}
          value={words}
          onChange={(event) => {
            setWords(event.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder={firstRound ? a.firstRoundPlaceholder : a.newRoundPlaceholder}
          className="max-h-36 min-h-7 w-full resize-none overflow-y-auto bg-transparent text-ctl-lg leading-[1.5] text-text [field-sizing:content] placeholder:text-muted focus:outline-none"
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={uploading}
            aria-label={s.attach}
            onClick={() => fileRef.current?.click()}
            className={cn(buttonStyles({ variant: 'secondary', size: 'lg' }), 'size-11 bg-bg px-0')}
          >
            {uploading ? (
              <CircleNotchIcon size={16} className="animate-spin" aria-hidden />
            ) : (
              <AttachmentIcon size={16} aria-hidden />
            )}
          </button>

          <Popover
            open={sizeOpen}
            onOpenChange={setSizeOpen}
            label={s.sizeHeading}
            place={{ side: 'top', align: 'start', sideOffset: 8 }}
            className="flex w-67.5 flex-col gap-0.5 p-2"
            trigger={
              <button
                type="button"
                data-testid="board-new-round-size"
                className={cn(
                  buttonStyles({ variant: 'secondary', size: 'lg' }),
                  'min-w-0 gap-2 ps-3.5 pe-3 text-ctl-sm',
                )}
              >
                <FrameCornersIcon size={16} aria-hidden className="shrink-0" />
                <span className="truncate tabular-nums">{sizeLabel}</span>
                <CaretDownIcon size={14} aria-hidden className="shrink-0 text-muted" />
              </button>
            }
          >
            <p className={MENU_HEADING}>{s.sizeHeading}</p>
            {STUDIO_FORMATS.map((fmt) => {
              const picked = formatId === fmt.id
              return (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={picked}
                  autoFocus={picked}
                  onClick={() => {
                    setFormatId(fmt.id)
                    setSize({ width: fmt.width, height: fmt.height })
                    setSizeOpen(false)
                  }}
                  className={cn(MENU_ITEM, picked && MENU_ITEM_ON)}
                >
                  <span className="min-w-0 flex-1 truncate font-medium">{s.formats[fmt.id]}</span>
                  <span className="font-mono text-caption text-muted tabular-nums">
                    {fmt.id === 'print' ? s.printMeta : `${fmt.width}×${fmt.height}`}
                  </span>
                  {picked && <CheckIcon size={14} aria-hidden className="shrink-0 text-muted" />}
                </button>
              )
            })}
          </Popover>

          <span className="flex-1" />

          <SegmentedControl
            look="ink"
            label={s.mode.label}
            options={MODES}
            labels={{ fast: s.mode.fast, precise: s.mode.precise }}
            value={mode}
            onPick={setMode}
            testId="board-new-round-mode"
          />

          <button
            type="submit"
            disabled={submitting || uploading || !words.trim()}
            aria-label={a.startRound}
            data-testid="board-new-round-submit"
            className={cn(buttonStyles({ variant: 'accent', size: 'icon' }), 'size-12 border border-text')}
          >
            {submitting ? (
              <CircleNotchIcon size={18} className="animate-spin" aria-hidden />
            ) : (
              <ArrowUpIcon size={20} aria-hidden />
            )}
          </button>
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
