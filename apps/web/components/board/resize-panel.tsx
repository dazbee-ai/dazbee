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
      className="pointer-events-auto absolute inset-e-6 top-24 z-30 flex max-h-[calc(100%-120px)] w-[min(412px,calc(100%-32px))] flex-col gap-2.5 overflow-y-auto rounded-[1.25rem] border border-line-strong bg-bg p-4"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-label font-semibold text-text">
            <CornersOutIcon size={15} aria-hidden className="text-muted" />
            <span>{rz.title}</span>
          </div>
          <p className="mt-0.5 truncate text-caption text-muted">{format(rz.subtitle, { name: take.name })}</p>
        </div>
        <button
          type="button"
          aria-label={rz.close}
          onClick={onClose}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
        >
          <XIcon size={14} />
        </button>
      </div>

      {/* Quick-pick pills */}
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
            className="studio-ghost h-8 cursor-pointer rounded-full border border-line bg-transparent px-3 text-[0.75rem] font-medium whitespace-nowrap text-text"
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
          className="studio-ghost h-8 cursor-pointer rounded-full border border-line bg-transparent px-3 text-[0.75rem] font-medium whitespace-nowrap text-muted"
        >
          {rz.quickClear}
        </button>
      </div>

      {/* 2-col AI-compatible size checkboxes */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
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
                'flex items-center justify-between gap-2 text-start text-small transition-opacity',
                isCurrent ? 'cursor-default opacity-45' : 'cursor-pointer',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded-[0.25rem] border transition-colors',
                    checked
                      ? 'border-accent bg-accent-solid text-on-accent'
                      : 'border-line-strong bg-bg text-transparent',
                  )}
                >
                  <CheckIcon size={11} weight="bold" />
                </span>
                <span className="truncate font-medium text-text">{rz.presets[preset.id]}</span>
              </span>
              <span className="shrink-0 font-mono text-[0.65625rem] text-subtle">{isCurrent ? rz.thisOne : dims}</span>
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
              className="flex cursor-pointer items-center justify-between gap-2 text-start text-small"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded-[0.25rem] border transition-colors',
                    checked
                      ? 'border-accent bg-accent-solid text-on-accent'
                      : 'border-line-strong bg-bg text-transparent',
                  )}
                >
                  <CheckIcon size={11} weight="bold" />
                </span>
                <span className="truncate font-medium text-text">{rz.customSize}</span>
              </span>
              <span className="shrink-0 font-mono text-[0.65625rem] text-subtle">{dims}</span>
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
            className="h-8 w-20 rounded-[0.5rem] border border-line-strong bg-surface px-2 font-mono text-caption text-text focus:border-accent focus:outline-none"
          />
          <span className="font-mono text-caption text-subtle">{TIMES}</span>
          <input
            id="board-resize-h"
            name="resize-height"
            type="number"
            min={50}
            max={8000}
            value={customH}
            onChange={(event) => setCustomH(event.target.value)}
            aria-label={rz.customHeight}
            className="h-8 w-20 rounded-[0.5rem] border border-line-strong bg-surface px-2 font-mono text-caption text-text focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="h-8 cursor-pointer rounded-full bg-accent-solid px-3 text-caption font-semibold text-on-accent hover:bg-accent-solid-hover"
          >
            {rz.addCustom}
          </button>
          <button
            type="button"
            aria-label={rz.close}
            onClick={() => setCustomOpen(false)}
            className="grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
          >
            <XIcon size={12} />
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setCustomOpen(true)}
          className="inline-flex w-fit cursor-pointer items-center gap-1.5 text-small font-medium text-muted transition-colors hover:text-text"
        >
          <PlusIcon size={13} aria-hidden />
          <span>{rz.customSize}</span>
        </button>
      )}

      {/* Proportional preview strip */}
      {selectedSizes.length > 0 && (
        <div className="flex items-end gap-2.5 overflow-x-auto rounded-[0.75rem] bg-surface px-3.5 py-3">
          {selectedSizes.map((s) => {
            const { pw, ph } = previewBox(s.width, s.height)
            return (
              <div key={s.key} className="flex shrink-0 flex-col items-start gap-1">
                <span className="font-mono text-[0.59375rem] leading-none text-muted">{s.tag}</span>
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

      {/* Footer */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex flex-col">
          <span className="text-small font-semibold text-text">{format(rz.pickedCount, { n: count })}</span>
          <span className="font-mono text-[0.65625rem] text-subtle">{rz.landsSection}</span>
        </div>

        <button
          type="button"
          disabled={count === 0 || sending || !take.assetId}
          data-testid="resize-submit"
          onClick={() => void handleSubmit()}
          className="studio-btn inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-accent-solid px-4.5 text-[0.875rem] font-semibold whitespace-nowrap text-on-accent hovered:bg-accent-solid-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {sending && <CircleNotchIcon size={14} className="animate-spin" aria-hidden />}
          <span>{makeLabel}</span>
        </button>
      </div>
    </aside>
  )
}
