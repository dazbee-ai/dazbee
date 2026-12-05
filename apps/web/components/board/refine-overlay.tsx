'use client'

// Board-dimmed Refine overlay (`mocks/05-refine`): opens over the live Board without moving the
// camera, pairs `RefineCanvas` + bottom cobalt Message composer (with mark count chip & Fast/Precise
// toggle) + right `RefineVersions` card. Sends mask PNG to `POST .../ai/parts` and starts `kind: 'refine'`.
import { type FormEvent, useEffect, useState } from 'react'

import { AiJobRefused, type AiMode, AssetSummary, type BoardTake } from '@dazbee/schema'

import { ArrowUpIcon, CircleNotchIcon, MagicWandIcon, XIcon } from '@/components/ui/icons.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { countBrushMarks, exportMarksPng, type RefineStroke } from '@/lib/board/refine-marks.ts'
import { boardPath, brandPath, readJson } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { RefineCanvas } from './refine-canvas.tsx'
import { RefineVersions } from './refine-versions.tsx'

export function RefineOverlay({
  workspaceId,
  brandId,
  boardId,
  takeId,
  take,
  generating,
  onSelectVersion,
  onMakeNewTake,
  onRefineStarted,
  onClose,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  takeId: string
  take: BoardTake
  generating: boolean
  onSelectVersion: (assetId: string) => void
  onMakeNewTake: (assetId: string, versionNumber: number) => void
  onRefineStarted: () => void
  onClose: () => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const r = t.board.refine
  const s = t.home.studio

  const [strokes, setStrokes] = useState<RefineStroke[]>([])
  const [message, setMessage] = useState('')
  const [mode, setMode] = useState<AiMode>('precise')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  if (!take.assetId) return null

  const versions = take.versions ?? []
  const versionCount = Math.max(1, versions.length)
  const activeIdx = versions.findIndex((v) => v.assetId === take.assetId)
  const shownVersionNumber = activeIdx >= 0 ? activeIdx + 1 : versionCount
  const markCount = countBrushMarks(strokes)

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    const trimmed = message.trim()
    if (!trimmed || sending || !take.assetId) return
    setSending(true)
    setError(null)
    try {
      let marksAssetId: string | undefined
      if (markCount > 0) {
        const png = await exportMarksPng(strokes, take.width, take.height)
        if (png) {
          const uploadRes = await fetch(brandPath(workspaceId, brandId, 'ai', 'parts'), {
            method: 'POST',
            headers: { 'content-type': 'image/png' },
            body: png,
          })
          const uploaded = AssetSummary.parse(await readJson(uploadRes))
          marksAssetId = uploaded.id
        }
      }

      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'refine',
          takeId,
          pictureAssetId: take.assetId,
          message: trimmed,
          ...(marksAssetId ? { marksAssetId } : {}),
          size: { width: take.width, height: take.height },
          mode,
        }),
      })

      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setError(refusedWords(refusalKey(refusal), t) ?? t.board.ai.startedError)
        setSending(false)
        return
      }

      setMessage('')
      setStrokes([])
      aiJobStarted()
      onRefineStarted()
    } catch {
      setError(t.board.ai.startedError)
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={r.title}
      data-testid="board-refine-overlay"
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto absolute inset-0 z-30 flex flex-col justify-between bg-bg/85 p-6 backdrop-blur-[3px]"
    >
      {/* Top heading */}
      <div className="flex items-baseline gap-2.5 ps-4 pt-2">
        <h2 className="text-[18px] font-semibold tracking-tight text-text">{r.title}</h2>
        <span className="truncate text-small text-muted">{take.name}</span>
      </div>

      {/* Main area: RefineCanvas + right Versions card */}
      <div className="flex min-h-0 flex-1 flex-wrap items-center justify-center gap-8 py-4 lg:flex-nowrap">
        <RefineCanvas
          imageUrl={brandPath(workspaceId, brandId, 'assets', take.assetId)}
          width={take.width}
          height={take.height}
          versionNumber={shownVersionNumber}
          strokes={strokes}
          onStrokesChange={setStrokes}
        />

        <RefineVersions
          workspaceId={workspaceId}
          brandId={brandId}
          take={take}
          generating={generating || sending}
          onSelectVersion={onSelectVersion}
          onMakeNewTake={onMakeNewTake}
          onClose={onClose}
        />
      </div>

      {/* Bottom cobalt Message composer */}
      <div className="mx-auto w-full max-w-[36rem]">
        <div className="mb-1 flex items-center justify-between gap-2 px-1 font-mono text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-text">
            <MagicWandIcon size={12} aria-hidden className="text-muted" />
            <span>{r.messageLabel}</span>
          </span>
          <span className="text-subtle">{format(r.becomesHint, { next: versionCount + 1, prev: versionCount })}</span>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-[8px] rounded-[20px] border-[1.5px] border-accent bg-prompt-bg ps-[18px] pe-[10px] pt-[14px] pb-[10px]"
        >
          <textarea
            id="board-refine-message"
            name="refine-message"
            rows={2}
            maxLength={4000}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value)
              if (error) setError(null)
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void handleSubmit()
              }
            }}
            placeholder={r.placeholder}
            className="w-full resize-none bg-transparent text-[16px] leading-[1.5] text-text placeholder:text-muted focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <div>
              {markCount > 0 && (
                <span className="inline-flex h-[36px] items-center gap-[6px] rounded-full bg-hlc ps-[12px] pe-[8px] text-[13px] font-medium text-text">
                  <MagicWandIcon size={15} aria-hidden />
                  <span>{counted(locale, r.markCount, markCount)}</span>
                  <button
                    type="button"
                    aria-label={r.clearMarks}
                    onClick={() => setStrokes([])}
                    className="studio-ghost grid size-[26px] cursor-pointer place-items-center rounded-full"
                  >
                    <XIcon size={13} />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-[8px]">
              <div
                role="radiogroup"
                aria-label={s.mode.label}
                className="inline-flex items-center gap-[2px] rounded-full bg-surface p-[3px]"
              >
                {(['fast', 'precise'] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    role="radio"
                    aria-checked={mode === choice}
                    onClick={() => setMode(choice)}
                    className={cn(
                      'h-[38px] cursor-pointer rounded-full px-[18px] text-[14px] font-medium transition-colors duration-150',
                      mode === choice ? 'bg-text text-bg' : 'text-muted hover:text-text',
                    )}
                  >
                    {s.mode[choice]}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={sending || !message.trim()}
                aria-label={sending ? r.sending : r.send}
                data-testid="refine-submit"
                className="studio-btn grid size-[48px] shrink-0 cursor-pointer place-items-center rounded-full border border-text bg-accent-solid text-on-accent disabled:opacity-50"
              >
                {sending ? (
                  <CircleNotchIcon size={18} className="animate-spin" aria-hidden />
                ) : (
                  <ArrowUpIcon size={20} weight="bold" aria-hidden />
                )}
              </button>
            </div>
          </div>
        </form>

        {error && (
          <p role="alert" className="mt-1.5 text-center text-caption text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
