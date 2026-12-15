'use client'

// Board chat composer (pen.dev C1–C4, #491, #492): auto-selection context chips, Refine painted-area
// chip, product chip with its photo and name, searchable Products feed picker, `@` board item picker
// (with the feed's products after the board's items), picture upload button, single size picker, and
// cobalt send button.
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'

import {
  type AiSize,
  AssetSummary,
  type BoardContent,
  type ChatContextItem,
  type PickedFeedProduct,
} from '@dazbee/schema'

import { ArrowUpIcon, AttachmentIcon, CircleNotchIcon, HashIcon, RowsIcon } from '@/components/ui/icons.tsx'
import { ProductPickerPopover } from '@/components/ui/product-picker.tsx'
import { RoundSizePopover, useRoundSize } from '@/components/ui/round-size-popover.tsx'
import {
  type BrandFeedProduct,
  matchProducts,
  pickedProductOf,
  productChipOf,
  productKey,
} from '@/lib/brand-products.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { IMAGE_ACCEPT, sendAsset } from '@/lib/upload-asset.ts'

import { ChatComposerChips, ChatMentionPickerPopover, chipKey } from './chat-composer-popovers.tsx'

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
  thumbnailAssetId?: string
  item: ChatContextItem
}

export interface ChatComposerSubmit {
  text: string
  size: AiSize
  context: ChatContextItem[]
  pictures: string[]
  product?: PickedFeedProduct | undefined
}

/** A feed product as an `@` option, after the board's own items. */
function productMentionOption(product: BrandFeedProduct): MentionOption {
  return {
    key: `product:${productKey(product)}`,
    group: 'products',
    label: product.option ? `${product.name} (${product.option})` : product.name,
    subtitle: product.price || product.feedName,
    ...(product.photoAssetId ? { thumbnailAssetId: product.photoAssetId } : {}),
    item: productChipOf(product),
  }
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
  products = [],
  openProductPickerSignal = 0,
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
  products?: readonly BrandFeedProduct[] | undefined
  openProductPickerSignal?: number | undefined
  onClearRefine?: (() => void) | undefined
  onSubmit: (payload: ChatComposerSubmit) => Promise<boolean>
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
  const [productPickerOpen, setProductPickerOpen] = useState(false)
  const [productQuery, setProductQuery] = useState('')
  const [brandAssets, setBrandAssets] = useState<AssetSummary[]>([])

  // Imperatively open the product picker when the user clicks an F7 suggestion chip in chat.
  useEffect(() => {
    if (openProductPickerSignal > 0 && products.length > 0) {
      setMentionQuery(null)
      setProductPickerOpen(true)
      setProductQuery('')
    }
  }, [openProductPickerSignal, products.length])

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
    const out: MentionOption[] = []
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
    // Board items appear first when clicking `#`; feed products follow and remain searchable via `@query`.
    out.push(...products.map(productMentionOption))
    return out
  }, [content, brandAssets, products])

  const filteredMentions = useMemo(() => {
    if (mentionQuery === null) return []
    const q = mentionQuery.trim().toLowerCase()
    if (!q) return mentionOptions.slice(0, 14)
    return mentionOptions
      .filter((opt) => opt.label.toLowerCase().includes(q) || opt.subtitle?.toLowerCase().includes(q))
      .slice(0, 14)
  }, [mentionQuery, mentionOptions])

  const filteredProducts = useMemo(() => matchProducts(products, productQuery), [products, productQuery])

  const updateText = (next: string) => {
    setText(next)
    const match = /(?:^|\s)@([^\s@]*)$/.exec(next)
    if (match) {
      setProductPickerOpen(false)
      setMentionQuery(match[1] ?? '')
      setMentionIndex(0)
    } else if (mentionQuery !== null) {
      setMentionQuery(null)
    }
  }

  const attachChip = (item: ChatContextItem) => {
    setManualChips((prev) => {
      // Only keep one picked product chip at a time; replacing swaps cleanly.
      const base = item.kind === 'product' ? prev.filter((chip) => chip.kind !== 'product') : prev
      const exists = base.some((chip) => chipKey(chip) === chipKey(item))
      return exists ? base : [...base, item]
    })
  }

  const pickMention = (opt: MentionOption) => {
    attachChip(opt.item)
    setText((prev) => prev.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(' ') ? ' ' : '')))
    setMentionQuery(null)
    textareaRef.current?.focus()
  }

  const pickProduct = (product: BrandFeedProduct) => {
    attachChip(productChipOf(product))
    setProductPickerOpen(false)
    textareaRef.current?.focus()
  }

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploading) return
    setUploading(true)
    try {
      for (const file of Array.from(files).slice(0, 4)) {
        const asset = await sendAsset(workspaceId, brandId, file, () => {}, { boardId })
        attachChip({ kind: 'asset', assetId: asset.id, label: asset.name || file.name || 'Picture' })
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
    const productChip = manualChips.find((item) => item.kind === 'product')
    const ok = await onSubmit({
      text: trimmed,
      size: roundSize.size,
      context: allContext,
      pictures,
      ...(productChip ? { product: pickedProductOf(productChip) } : {}),
    })
    if (ok !== false) {
      setText('')
      setManualChips([])
      setMentionQuery(null)
      setProductPickerOpen(false)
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
    if (event.key === 'Escape' && productPickerOpen) {
      event.preventDefault()
      setProductPickerOpen(false)
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit()
    }
  }

  const pickedProduct = manualChips.find((item) => item.kind === 'product') ?? null
  const hasChips = Boolean(refineChip || selectionChip || manualChips.length > 0)
  const resolvedPlaceholder = refineChip
    ? format(c.refinePlaceholder, { name: refineChip.takeName })
    : (placeholder ?? c.placeholder)

  return (
    <div className="relative">
      {productPickerOpen && products.length > 0 && (
        <ProductPickerPopover
          workspaceId={workspaceId}
          brandId={brandId}
          products={filteredProducts}
          query={productQuery}
          pickedKey={pickedProduct ? productKey(pickedProduct) : null}
          className="absolute inset-x-0 bottom-full mb-1.5"
          onQueryChange={setProductQuery}
          onPick={pickProduct}
        />
      )}

      {mentionQuery !== null && (
        <ChatMentionPickerPopover
          workspaceId={workspaceId}
          brandId={brandId}
          options={filteredMentions}
          activeIndex={mentionIndex}
          onPick={pickMention}
        />
      )}

      <form
        onSubmit={(e) => void submit(e)}
        className="flex flex-col gap-2 rounded-[1rem] border border-line-strong bg-prompt-bg p-2.5 transition-colors focus-within:border-accent"
      >
        {hasChips && (
          <ChatComposerChips
            workspaceId={workspaceId}
            brandId={brandId}
            refineChip={refineChip}
            selectionChip={selectionChip}
            manualChips={manualChips}
            onClearRefine={onClearRefine}
            onDismissSelection={() => setDismissedSelectionKey(selectionKey)}
            onRemoveManual={(key) => setManualChips((prev) => prev.filter((item) => chipKey(item) !== key))}
          />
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

            {products.length > 0 && (
              <button
                type="button"
                aria-label={c.pickProduct}
                title={c.pickProduct}
                aria-expanded={productPickerOpen}
                data-testid="chat-pick-product-btn"
                onClick={() => {
                  setMentionQuery(null)
                  setProductPickerOpen((prev) => !prev)
                  setProductQuery('')
                }}
                className={cn(
                  'studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text',
                  productPickerOpen && 'bg-surface text-text',
                  pickedProduct && 'text-accent-text',
                )}
              >
                <RowsIcon size={14} aria-hidden />
              </button>
            )}

            <button
              type="button"
              aria-label={c.mentionTrigger}
              title={c.mentionTrigger}
              onClick={() => {
                setProductPickerOpen(false)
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
