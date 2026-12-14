'use client'

// Floating right Resize panel (`mocks/06-resize`): lets a designer pick up to 20 AI-compatible
// sizes (1:3..3:1) via quick-pick groups, checkboxes, or custom W×H, previews aspect ratios in a
// proportional strip, and starts a `kind: 'resize'` Board AI job landing in a new section.
import { type FormEvent, useEffect, useMemo, useState } from 'react'

import { AiJobRefused, type BoardPageId, type BoardPicture, isAiSize } from '@dazbee/schema'

import { CheckIcon, CircleNotchIcon, CornersOutIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

const MAX_RESIZE_PICKS = 20
const TIMES = '×'

type ResizePresetKey =
  | 'social'
  | 'square'
  | 'story'
  | 'landscape'
  | 'pin'
  | 'linkedin'
  | 'xPost'
  | 'mediumRect'
  | 'largeRect'
  | 'halfPage'
  | 'wideBanner'
  | 'emailHeader'

interface ResizePreset {
  id: ResizePresetKey
  width: number
  height: number
  ratioTag: string
  groups: readonly ('social' | 'meta' | 'google')[]
}

const RESIZE_PRESETS: readonly ResizePreset[] = [
  { id: 'social', width: 1080, height: 1350, ratioTag: '4:5', groups: ['social', 'meta'] },
  { id: 'square', width: 1080, height: 1080, ratioTag: '1:1', groups: ['social', 'meta'] },
  { id: 'story', width: 1080, height: 1920, ratioTag: '9:16', groups: ['social', 'meta'] },
  { id: 'landscape', width: 1920, height: 1080, ratioTag: '16:9', groups: ['social'] },
  { id: 'pin', width: 1000, height: 1500, ratioTag: '2:3', groups: ['social'] },
  { id: 'linkedin', width: 1200, height: 628, ratioTag: '1.9:1', groups: ['social'] },
  { id: 'xPost', width: 1600, height: 900, ratioTag: '16:9', groups: ['social'] },
  { id: 'mediumRect', width: 300, height: 250, ratioTag: '300×250', groups: ['google'] },
  { id: 'largeRect', width: 336, height: 280, ratioTag: '336×280', groups: ['google'] },
  { id: 'halfPage', width: 300, height: 600, ratioTag: '1:2', groups: ['google'] },
  { id: 'wideBanner', width: 1200, height: 400, ratioTag: '3:1', groups: ['google'] },
  { id: 'emailHeader', width: 600, height: 200, ratioTag: '3:1', groups: [] },
]

interface CustomSize {
  key: string
  width: number
  height: number
}

function sizeKey(w: number, h: number): string {
  return `${w}x${h}`
}

function previewBox(w: number, h: number): { pw: number; ph: number } {
  const maxW = 54
  const maxH = 42
  const scale = Math.min(maxW / w, maxH / h)
  return { pw: Math.max(14, Math.round(w * scale)), ph: Math.max(12, Math.round(h * scale)) }
}

export function ResizePanel({
  workspaceId,
  brandId,
  boardId,
  activePageId,
  takeId,
  take,
  onResizeStarted,
  onClose,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  activePageId: BoardPageId
  takeId: string
  take: BoardPicture
  onResizeStarted: (sectionId: string) => void
  onClose: () => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const rz = t.board.resize

  const currentKey = sizeKey(take.width, take.height)
  const [pickedKeys, setPickedKeys] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    for (const key of ['1080x1080', '1080x1920', '1920x1080']) {
      if (key !== currentKey) initial.add(key)
    }
    return initial
  })
  const [customs, setCustoms] = useState<CustomSize[]>([])
  const [customOpen, setCustomOpen] = useState(false)
  const [customW, setCustomW] = useState('1200')
  const [customH, setCustomH] = useState('1200')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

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

  const selectedSizes = useMemo(() => {
    const list: { key: string; width: number; height: number; tag: string }[] = []
    for (const preset of RESIZE_PRESETS) {
      const k = sizeKey(preset.width, preset.height)
      if (pickedKeys.has(k) && k !== currentKey) {
        list.push({ key: k, width: preset.width, height: preset.height, tag: preset.ratioTag })
      }
    }
    for (const c of customs) {
      if (pickedKeys.has(c.key) && c.key !== currentKey) {
        list.push({ key: c.key, width: c.width, height: c.height, tag: `${c.width}×${c.height}` })
      }
    }
    return list
  }, [pickedKeys, customs, currentKey])

  const toggleKey = (key: string) => {
    if (key === currentKey) return
    setError(null)
    setPickedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
        return next
      }
      if (next.size >= MAX_RESIZE_PICKS) {
        setError(rz.limitReached)
        return prev
      }
      next.add(key)
      return next
    })
  }

  const applyGroup = (group: 'social' | 'meta' | 'google') => {
    setError(null)
    const next = new Set<string>()
    for (const p of RESIZE_PRESETS) {
      const k = sizeKey(p.width, p.height)
      if (p.groups.includes(group) && k !== currentKey && next.size < MAX_RESIZE_PICKS) next.add(k)
    }
    setPickedKeys(next)
  }

  const handleAddCustom = (event: FormEvent) => {
    event.preventDefault()
    const w = Math.round(Number(customW))
    const h = Math.round(Number(customH))
    if (
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      w < 50 ||
      h < 50 ||
      w > 8000 ||
      h > 8000 ||
      !isAiSize({ width: w, height: h })
    ) {
      setError(rz.invalidSize)
      return
    }
    const key = sizeKey(w, h)
    if (key === currentKey) {
      setError(null)
      setCustomOpen(false)
      return
    }
    if (!pickedKeys.has(key) && selectedSizes.length >= MAX_RESIZE_PICKS) {
      setError(rz.limitReached)
      return
    }
    const inPresets = RESIZE_PRESETS.some((p) => sizeKey(p.width, p.height) === key)
    if (!inPresets && !customs.some((c) => c.key === key)) {
      setCustoms((prev) => [...prev, { key, width: w, height: h }])
    }
    setPickedKeys((prev) => new Set(prev).add(key))
    setError(null)
    setCustomOpen(false)
  }

  const handleSubmit = async () => {
    if (sending || selectedSizes.length === 0 || !take.assetId) return
    setSending(true)
    setError(null)
    try {
      const sectionId = crypto.randomUUID()
      const sizes = selectedSizes.map((s) => ({
        takeId: crypto.randomUUID(),
        width: s.width,
        height: s.height,
      }))
      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'resize',
          takeId,
          pictureAssetId: take.assetId,
          pageId: take.pageId ?? activePageId,
          sectionId,
          sizes,
        }),
      })
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setError(refusedWords(refusalKey(refusal), t) ?? t.board.ai.startedError)
        setSending(false)
        return
      }
      aiJobStarted()
      onResizeStarted(sectionId)
      onClose()
    } catch {
      setError(t.board.ai.startedError)
      setSending(false)
    }
  }

  const count = selectedSizes.length
  const makeLabel = sending ? rz.making : counted(locale, rz.makeSizes, count)

  return (
    <aside
      role="dialog"
      aria-label={rz.title}
      data-testid="board-resize-panel"
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto absolute inset-e-4 top-16 z-40 flex max-h-[calc(100%-5rem)] w-[min(360px,calc(100%-32px))] flex-col overflow-hidden rounded-[0.75rem] border border-line bg-side shadow-panel md:inset-e-0 md:top-0 md:bottom-0 md:max-h-none md:w-[264px] md:rounded-none md:border-0 md:border-s md:border-line md:shadow-none"
    >
      {/* Header */}
      <div className="flex h-[46px] shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-label font-semibold text-text">
            <CornersOutIcon size={14} aria-hidden className="shrink-0 text-muted" />
            <span className="truncate">{rz.title}</span>
          </div>
          <p className="mt-0.5 truncate text-micro text-muted">{format(rz.subtitle, { name: take.name })}</p>
        </div>
        <button
          type="button"
          aria-label={rz.close}
          onClick={onClose}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed"
        >
          <XIcon size={14} />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-2.5">
        {/* Quick-pack chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'social', label: rz.quickAllSocial },
              { id: 'meta', label: rz.quickMeta },
              { id: 'google', label: rz.quickGoogle },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => applyGroup(pill.id)}
              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-transparent bg-surface px-2.5 text-caption font-medium whitespace-nowrap text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed"
            >
              {pill.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPickedKeys(new Set())
              setError(null)
            }}
            className="inline-flex h-7 cursor-pointer items-center rounded-md border border-transparent bg-surface px-2.5 text-caption font-medium whitespace-nowrap text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed"
          >
            {rz.quickClear}
          </button>
        </div>

        {/* 2-col AI-compatible size tiles */}
        <div className="grid grid-cols-2 gap-1.5">
          {RESIZE_PRESETS.map((preset) => {
            const key = sizeKey(preset.width, preset.height)
            const isCurrent = key === currentKey
            const checked = !isCurrent && pickedKeys.has(key)
            const dims = `${preset.width}×${preset.height}`
            return (
              <button
                key={preset.id}
                type="button"
                role="checkbox"
                aria-checked={checked}
                disabled={isCurrent}
                onClick={() => toggleKey(key)}
                className={cn(
                  'flex flex-col gap-1 rounded-md border px-2.5 py-2 text-start transition-colors duration-[var(--chrome-fast)]',
                  isCurrent
                    ? 'cursor-default border-transparent bg-surface opacity-45'
                    : checked
                      ? 'cursor-pointer border-accent bg-accent-soft'
                      : 'cursor-pointer border-transparent bg-surface hover:bg-hover active:bg-pressed',
                )}
              >
                <span className="flex w-full min-w-0 items-center justify-between gap-1.5">
                  <span className={cn('truncate text-caption font-medium', checked ? 'text-accent-text' : 'text-text')}>
                    {rz.presets[preset.id]}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-3.5 shrink-0 place-items-center rounded-[0.25rem] border transition-colors',
                      checked
                        ? 'border-accent bg-accent-solid text-on-accent'
                        : 'border-line-strong bg-side text-transparent',
                    )}
                  >
                    <CheckIcon size={10} weight="bold" />
                  </span>
                </span>
                <span className="truncate font-mono text-micro text-muted tabular-nums">
                  {isCurrent ? rz.thisOne : dims}
                </span>
              </button>
            )
          })}

          {customs.map((c) => {
            const checked = pickedKeys.has(c.key)
            const dims = `${c.width}×${c.height}`
            return (
              <button
                key={c.key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => toggleKey(c.key)}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-md border px-2.5 py-2 text-start transition-colors duration-[var(--chrome-fast)]',
                  checked
                    ? 'border-accent bg-accent-soft'
                    : 'border-transparent bg-surface hover:bg-hover active:bg-pressed',
                )}
              >
                <span className="flex w-full min-w-0 items-center justify-between gap-1.5">
                  <span className={cn('truncate text-caption font-medium', checked ? 'text-accent-text' : 'text-text')}>
                    {rz.customSize}
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-3.5 shrink-0 place-items-center rounded-[0.25rem] border transition-colors',
                      checked
                        ? 'border-accent bg-accent-solid text-on-accent'
                        : 'border-line-strong bg-side text-transparent',
                    )}
                  >
                    <CheckIcon size={10} weight="bold" />
                  </span>
                </span>
                <span className="truncate font-mono text-micro text-muted tabular-nums">{dims}</span>
              </button>
            )
          })}
        </div>

        {/* + Custom size */}
        {customOpen ? (
          <form onSubmit={handleAddCustom} className="flex items-center gap-1.5">
            <input
              id="board-resize-w"
              name="resize-width"
              type="number"
              min={50}
              max={8000}
              value={customW}
              onChange={(event) => setCustomW(event.target.value)}
              aria-label={rz.customWidth}
              className="h-7.5 min-w-0 flex-1 rounded-md border border-transparent bg-surface px-2 font-mono text-caption text-text tabular-nums transition-colors duration-[var(--chrome-fast)] hover:border-line-strong focus:border-accent focus:outline-none"
            />
            <span className="shrink-0 font-mono text-caption text-subtle">{TIMES}</span>
            <input
              id="board-resize-h"
              name="resize-height"
              type="number"
              min={50}
              max={8000}
              value={customH}
              onChange={(event) => setCustomH(event.target.value)}
              aria-label={rz.customHeight}
              className="h-7.5 min-w-0 flex-1 rounded-md border border-transparent bg-surface px-2 font-mono text-caption text-text tabular-nums transition-colors duration-[var(--chrome-fast)] hover:border-line-strong focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              className="h-7.5 shrink-0 cursor-pointer rounded-md bg-accent-solid px-2.5 text-caption font-semibold text-on-accent transition-colors duration-[var(--chrome-fast)] hover:bg-accent-solid-hover"
            >
              {rz.addCustom}
            </button>
            <button
              type="button"
              aria-label={rz.close}
              onClick={() => setCustomOpen(false)}
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
            >
              <XIcon size={12} />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCustomOpen(true)}
            className="inline-flex h-7 w-fit cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
          >
            <PlusIcon size={13} aria-hidden />
            <span>{rz.customSize}</span>
          </button>
        )}

        {/* Proportional preview strip */}
        {selectedSizes.length > 0 && (
          <div className="flex items-end gap-2.5 overflow-x-auto rounded-md bg-surface px-3 py-2.5">
            {selectedSizes.map((s) => {
              const { pw, ph } = previewBox(s.width, s.height)
              return (
                <div key={s.key} className="flex shrink-0 flex-col items-start gap-1">
                  <span className="font-mono text-micro leading-none text-muted">{s.tag}</span>
                  <div
                    className="rounded-[0.25rem] border border-accent bg-accent-soft"
                    style={{ width: pw, height: ph }}
                  />
                </div>
              )
            })}
          </div>
        )}

        {error && (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="flex shrink-0 flex-col gap-2.5 border-t border-line px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-caption font-semibold text-text tabular-nums">
            {format(rz.pickedCount, { n: count })}
          </span>
          <span className="truncate font-mono text-micro text-muted">{rz.landsSection}</span>
        </div>

        <button
          type="button"
          disabled={count === 0 || sending || !take.assetId}
          data-testid="resize-submit"
          onClick={() => void handleSubmit()}
          className="inline-flex h-8.5 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-accent-solid px-3.5 text-label font-semibold whitespace-nowrap text-on-accent transition-colors duration-[var(--chrome-fast)] hover:bg-accent-solid-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {sending && <CircleNotchIcon size={14} className="animate-spin" aria-hidden />}
          <span>{makeLabel}</span>
        </button>
      </div>
    </aside>
  )
}
