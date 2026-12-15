'use client'

// Board chat composer (pen.dev C1–C4, Fast/Precise removed): auto-selection context chips,
// Refine painted-area chip, `@` board item picker (takes, sections, notes, brand assets),
// picture upload button, single size picker, and cobalt send button.
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'

import { type AiSize, AssetSummary, type BoardContent, type ChatContextItem } from '@dazbee/schema'

import {
  ArrowUpIcon,
  AttachmentIcon,
  CircleNotchIcon,
  FrameCornersIcon,
  HashIcon,
  ImageIcon,
  MagicWandIcon,
  PageIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { RoundSizePopover, useRoundSize } from '@/components/ui/round-size-popover.tsx'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { IMAGE_ACCEPT, sendAsset } from '@/lib/upload-asset.ts'

export interface RefineChipInfo {
  takeId: string
  takeName: string
  markCount: number
}

export interface MentionOption {
  key: string
  group: 'takes' | 'sections' | 'notes' | 'assets' | 'products'
  label: string
  subtitle?: string
  item: ChatContextItem
}

export function ChatComposer({
  workspaceId,
  brandId,
  boardId,
  content,
  selectedIds,
  refineChip,
  sending,
  placeholder,
  autoFocus = false,
  extraMentionOptions = [],
  onClearRefine,
  onSubmit,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  content: BoardContent
  selectedIds: readonly string[]
  refineChip: RefineChipInfo | null
  sending: boolean
  placeholder?: string | undefined
  autoFocus?: boolean | undefined
  extraMentionOptions?: readonly MentionOption[] | undefined
  onClearRefine?: (() => void) | undefined
  onSubmit: (payload: {
    text: string
    size: AiSize
    context: ChatContextItem[]
    pictures: string[]
  }) => Promise<boolean>
}) {
  const t = useMessages()
  const c = t.board.chat
  const roundSize = useRoundSize()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const [text, setText] = useState('')
  const [manualChips, setManualChips] = useState<ChatContextItem[]>([])
  const [dismissedSelectionKey, setDismissedSelectionKey] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [brandAssets, setBrandAssets] = useState<AssetSummary[]>([])

  // Derive auto-selection context chip from active board selection.
  const selectionKey = selectedIds.join(',')
  const selectionChip = useMemo<ChatContextItem | null>(() => {
    if (selectedIds.length !== 1 || dismissedSelectionKey === selectionKey) return null
    const id = selectedIds[0]
    if (!id) return null
    const pic = content.pictures[id]
    if (pic) {
      if (refineChip && refineChip.takeId === id) return null
      return {
        kind: 'take',
        id,
        label: pic.name,
        ...(pic.assetId ? { assetId: pic.assetId } : {}),
        width: pic.width,
        height: pic.height,
        ...(pic.sectionId ? { sectionId: pic.sectionId } : {}),
      }
    }
    const sec = content.sections[id]
    if (sec) return { kind: 'section', id, label: sec.title }
    const note = content.notes[id]
    if (note) {
      const firstLine = note.text.split('\n')[0]?.trim() || 'Note'
      return { kind: 'note', id, label: firstLine.slice(0, 48), text: note.text }
    }
    return null
  }, [selectedIds, selectionKey, dismissedSelectionKey, content, refineChip])

  // Load brand assets lazily when `@` picker opens.
  useEffect(() => {
    if (mentionQuery === null || brandAssets.length > 0) return
    let active = true
    void fetch(brandPath(workspaceId, brandId, 'assets'))
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => {
        if (!active || !data) return
        const parsed = AssetSummary.array().safeParse(data)
        if (parsed.success) setBrandAssets(parsed.data.slice(0, 20))
      })
      .catch(() => null)
    return () => {
      active = false
    }
  }, [mentionQuery, brandAssets.length, workspaceId, brandId])

  const mentionOptions = useMemo<MentionOption[]>(() => {
    const out: MentionOption[] = [...extraMentionOptions]
    for (const [id, pic] of Object.entries(content.pictures)) {
      const secTitle = pic.sectionId ? content.sections[pic.sectionId]?.title : undefined
      out.push({
        key: `take:${id}`,
        group: 'takes',
        label: pic.name,
        ...(secTitle ? { subtitle: secTitle } : {}),
        item: {
          kind: 'take',
          id,
          label: pic.name,
          ...(pic.assetId ? { assetId: pic.assetId } : {}),
          width: pic.width,
          height: pic.height,
          ...(pic.sectionId ? { sectionId: pic.sectionId } : {}),
        },
      })
    }
    for (const [id, sec] of Object.entries(content.sections)) {
      out.push({
        key: `section:${id}`,
        group: 'sections',
        label: sec.title,
        item: { kind: 'section', id, label: sec.title },
      })
    }
    for (const [id, note] of Object.entries(content.notes)) {
      if (note.kind === 'swatch') continue
      const label = note.text.split('\n')[0]?.trim().slice(0, 48) || 'Note'
      out.push({
        key: `note:${id}`,
        group: 'notes',
        label,
        item: { kind: 'note', id, label, text: note.text },
      })
    }
    for (const asset of brandAssets) {
      out.push({
        key: `asset:${asset.id}`,
        group: 'assets',
        label: asset.name || 'Picture',
        item: { kind: 'asset', assetId: asset.id, label: asset.name || 'Picture' },
      })
    }
    return out
  }, [content, brandAssets, extraMentionOptions])

  const filteredMentions = useMemo(() => {
    if (mentionQuery === null) return []
    const q = mentionQuery.trim().toLowerCase()
    if (!q) return mentionOptions.slice(0, 12)
    return mentionOptions
      .filter((opt) => opt.label.toLowerCase().includes(q) || opt.subtitle?.toLowerCase().includes(q))
      .slice(0, 12)
  }, [mentionQuery, mentionOptions])

  const updateText = (next: string) => {
    setText(next)
    const match = /(?:^|\s)@([^\s@]*)$/.exec(next)
    if (match) {
      setMentionQuery(match[1] ?? '')
      setMentionIndex(0)
    } else if (mentionQuery !== null) {
      setMentionQuery(null)
    }
  }

  const pickMention = (opt: MentionOption) => {
    setManualChips((prev) => {
      const exists = prev.some((chip) => chipKey(chip) === chipKey(opt.item))
      return exists ? prev : [...prev, opt.item]
    })
    setText((prev) => prev.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(' ') ? ' ' : '')))
    setMentionQuery(null)
    textareaRef.current?.focus()
  }

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploading) return
    setUploading(true)
    try {
      for (const file of Array.from(files).slice(0, 4)) {
        const asset = await sendAsset(workspaceId, brandId, file, () => {}, { boardId })
        setManualChips((prev) => [
          ...prev,
          { kind: 'asset', assetId: asset.id, label: asset.name || file.name || 'Picture' },
        ])
      }
    } finally {
      setUploading(false)
    }
  }

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || sending || uploading) return
    const allContext: ChatContextItem[] = [...(selectionChip ? [selectionChip] : []), ...manualChips]
    const pictures = manualChips.filter((item) => item.kind === 'asset').map((item) => item.assetId)
    const ok = await onSubmit({
      text: trimmed,
      size: roundSize.size,
      context: allContext,
      pictures,
    })
    if (ok !== false) {
      setText('')
      setManualChips([])
      setMentionQuery(null)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && filteredMentions.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMentionIndex((i) => (i + 1) % filteredMentions.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setMentionIndex((i) => (i - 1 + filteredMentions.length) % filteredMentions.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        const opt = filteredMentions[mentionIndex]
        if (opt) pickMention(opt)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setMentionQuery(null)
        return
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit()
    }
  }

  const hasChips = Boolean(refineChip || selectionChip || manualChips.length > 0)
  const resolvedPlaceholder = refineChip
    ? format(c.refinePlaceholder, { name: refineChip.takeName })
    : (placeholder ?? c.placeholder)

  return (
    <div className="relative">
      {/* Inline `@` picker popover above composer */}
      {mentionQuery !== null && (
        <div
          role="listbox"
          aria-label={c.mentionTrigger}
          data-testid="chat-mention-picker"
          className="absolute inset-x-0 bottom-full z-30 mb-1.5 max-h-56 overflow-y-auto rounded-[0.875rem] border border-line-strong bg-bg p-1.5 shadow-panel"
        >
          {filteredMentions.length === 0 ? (
            <p className="px-2.5 py-2 text-caption text-muted">{c.mentionEmpty}</p>
          ) : (
            filteredMentions.map((opt, idx) => (
              <button
                key={opt.key}
                type="button"
                role="option"
                aria-selected={idx === mentionIndex}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pickMention(opt)
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[0.5rem] px-2.5 py-1.5 text-start text-caption',
                  idx === mentionIndex ? 'bg-accent-soft text-accent-text' : 'text-text hover:bg-hover',
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <MentionIcon group={opt.group} />
                  <span className="truncate font-medium">{opt.label}</span>
                </span>
                {opt.subtitle && <span className="shrink-0 truncate text-micro text-muted">{opt.subtitle}</span>}
              </button>
            ))
          )}
        </div>
      )}

      <form
        onSubmit={(e) => void submit(e)}
        className="flex flex-col gap-2 rounded-[1rem] border border-line-strong bg-prompt-bg p-2.5 transition-colors focus-within:border-accent"
      >
        {/* Active context chips (Refine painted area, board selection, @ mentions, uploads) */}
        {hasChips && (
          <div className="flex flex-wrap items-center gap-1.5 px-1 pt-0.5">
            {refineChip && (
              <span
                data-testid="chat-chip-painted"
                className="inline-flex h-6.5 items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 text-caption font-medium text-accent-text"
              >
                <MagicWandIcon size={12} aria-hidden />
                <span>{format(c.paintedArea, { name: refineChip.takeName })}</span>
                {onClearRefine && (
                  <button
                    type="button"
                    aria-label={t.board.refine.close}
                    onClick={onClearRefine}
                    className="grid size-4 cursor-pointer place-items-center rounded-full hover:bg-accent/20"
                  >
                    <XIcon size={11} />
                  </button>
                )}
              </span>
            )}

            {selectionChip && (
              <span
                data-testid="chat-chip-selection"
                className="inline-flex h-6.5 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-caption text-text"
              >
                <span className="truncate max-w-[14rem]">{format(c.pickedPrefix, { label: selectionChip.label })}</span>
                <button
                  type="button"
                  aria-label="Remove selection chip"
                  onClick={() => setDismissedSelectionKey(selectionKey)}
                  className="grid size-4 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
                >
                  <XIcon size={11} />
                </button>
              </span>
            )}

            {manualChips.map((chip) => {
              const key = chipKey(chip)
              return (
                <span
                  key={key}
                  className="inline-flex h-6.5 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-caption text-text"
                >
                  <span className="truncate max-w-[12rem]">{chip.label}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${chip.label}`}
                    onClick={() => setManualChips((prev) => prev.filter((item) => chipKey(item) !== key))}
                    className="grid size-4 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
                  >
                    <XIcon size={11} />
                  </button>
                </span>
              )
            })}
          </div>
        )}

        <textarea
          ref={textareaRef}
          name="board-chat-input"
          data-testid="board-chat-input"
          rows={2}
          maxLength={4000}
          autoFocus={autoFocus}
          value={text}
          onChange={(e) => updateText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={resolvedPlaceholder}
          className="w-full resize-none bg-transparent px-1.5 py-0.5 text-small leading-[1.45] text-text placeholder:text-muted focus:outline-none"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <input
              ref={fileRef}
              name="board-chat-attachment"
              type="file"
              accept={IMAGE_ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                void handleUploadFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              aria-label={c.attachPicture}
              title={c.attachPicture}
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text disabled:opacity-50"
            >
              {uploading ? <CircleNotchIcon size={15} className="animate-spin" /> : <AttachmentIcon size={15} />}
            </button>

            <button
              type="button"
              aria-label={c.mentionTrigger}
              title={c.mentionTrigger}
              onClick={() => {
                setMentionQuery(mentionQuery === null ? '' : null)
                setMentionIndex(0)
              }}
              className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
            >
              <HashIcon size={14} aria-hidden />
            </button>

            <RoundSizePopover compact {...roundSize} />
          </div>

          <button
            type="submit"
            disabled={sending || uploading || !text.trim()}
            aria-label={sending ? c.sending : c.send}
            data-testid="board-chat-send"
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[0.5rem] bg-accent-solid text-on-accent transition-transform duration-150 hover:bg-accent-solid-hover active:scale-[0.97] disabled:opacity-40"
          >
            {sending ? (
              <CircleNotchIcon size={15} className="animate-spin" aria-hidden />
            ) : (
              <ArrowUpIcon size={16} weight="bold" aria-hidden />
            )}
          </button>
        </div>
      </form>
    </div>
  )
}

function MentionIcon({ group }: { group: MentionOption['group'] }) {
  switch (group) {
    case 'takes':
    case 'assets':
      return <ImageIcon size={13} aria-hidden className="shrink-0 text-muted" />
    case 'sections':
      return <FrameCornersIcon size={13} aria-hidden className="shrink-0 text-muted" />
    case 'notes':
    case 'products':
      return <PageIcon size={13} aria-hidden className="shrink-0 text-muted" />
  }
}

function chipKey(item: ChatContextItem): string {
  switch (item.kind) {
    case 'take':
    case 'section':
    case 'note':
      return `${item.kind}:${item.id}`
    case 'asset':
      return `asset:${item.assetId}`
    case 'marks':
      return `marks:${item.takeId}:${item.marksAssetId}`
    case 'product':
      return `product:${item.feedId}:${item.rowId}`
  }
}
