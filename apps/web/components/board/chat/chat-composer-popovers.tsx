'use client'

// Popovers and chip bar for `ChatComposer`: searchable brand Products feed picker (#492),
// `@` board item mention picker (#491), and context/product/painted-area chips.
import type { ChatContextItem } from '@dazbee/schema'

import { FrameCornersIcon, ImageIcon, MagicWandIcon, PageIcon, RowsIcon, XIcon } from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { ProductThumb } from '@/components/ui/product-picker.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import type { MentionOption, RefineChipInfo } from './chat-composer.tsx'

export function chipKey(item: ChatContextItem): string {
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

export function ChatComposerChips({
  workspaceId,
  brandId,
  refineChip,
  selectionChip,
  manualChips,
  onClearRefine,
  onDismissSelection,
  onRemoveManual,
}: {
  workspaceId: string
  brandId: string
  refineChip: RefineChipInfo | null
  selectionChip: ChatContextItem | null
  manualChips: readonly ChatContextItem[]
  onClearRefine?: (() => void) | undefined
  onDismissSelection: () => void
  onRemoveManual: (key: string) => void
}) {
  const t = useMessages()
  const c = t.board.chat
  return (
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
          <span className="max-w-[14rem] truncate">{format(c.pickedPrefix, { label: selectionChip.label })}</span>
          <button
            type="button"
            aria-label="Remove selection chip"
            onClick={onDismissSelection}
            className="grid size-4 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
          >
            <XIcon size={11} />
          </button>
        </span>
      )}

      {manualChips.map((chip) => {
        const key = chipKey(chip)
        const label =
          chip.kind === 'product'
            ? chip.option
              ? format(c.productChipOption, { name: chip.label, option: chip.option })
              : format(c.productChip, { name: chip.label })
            : chip.label
        return (
          <span
            key={key}
            data-testid={chip.kind === 'product' ? 'chat-chip-product' : undefined}
            className="inline-flex h-6.5 items-center gap-1.5 rounded-full border border-line-strong bg-surface ps-1.5 pe-2 text-caption text-text"
          >
            {chip.kind === 'product' && chip.photoAssetId && (
              <ProductThumb
                src={brandPath(workspaceId, brandId, 'assets', chip.photoAssetId, 'thumbnail')}
                sizeClass="size-4 rounded-full"
              />
            )}
            <span className="max-w-[13rem] truncate">{label}</span>
            <button
              type="button"
              aria-label={`Remove ${chip.label}`}
              onClick={() => onRemoveManual(key)}
              className="grid size-4 cursor-pointer place-items-center rounded-full text-muted hover:text-text"
            >
              <XIcon size={11} />
            </button>
          </span>
        )
      })}
    </div>
  )
}

export function ChatMentionPickerPopover({
  workspaceId,
  brandId,
  options,
  activeIndex,
  onPick,
}: {
  workspaceId: string
  brandId: string
  options: readonly MentionOption[]
  activeIndex: number
  onPick: (opt: MentionOption) => void
}) {
  const c = useMessages().board.chat
  return (
    <div
      ref={overlayScroll}
      role="listbox"
      aria-label={c.mentionTrigger}
      data-testid="chat-mention-picker"
      className="absolute inset-x-0 bottom-full z-30 mb-1.5 max-h-56 overflow-y-auto rounded-[0.875rem] border border-line-strong bg-bg p-1.5 shadow-panel"
    >
      {options.length === 0 ? (
        <p className="px-2.5 py-2 text-caption text-muted">{c.mentionEmpty}</p>
      ) : (
        options.map((opt, idx) => (
          <button
            key={opt.key}
            type="button"
            role="option"
            aria-selected={idx === activeIndex}
            onMouseDown={(e) => {
              e.preventDefault()
              onPick(opt)
            }}
            className={cn(
              'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[0.5rem] px-2.5 py-1.5 text-start text-caption',
              idx === activeIndex ? 'bg-accent-soft text-accent-text' : 'text-text hover:bg-hover',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              {opt.thumbnailAssetId ? (
                <ProductThumb
                  src={brandPath(workspaceId, brandId, 'assets', opt.thumbnailAssetId, 'thumbnail')}
                  sizeClass="size-4 rounded-[0.25rem]"
                  iconSize={12}
                />
              ) : (
                <MentionIcon group={opt.group} />
              )}
              <span className="truncate font-medium">{opt.label}</span>
            </span>
            {opt.subtitle && <span className="shrink-0 truncate text-micro text-muted">{opt.subtitle}</span>}
          </button>
        ))
      )}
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
    case 'products':
      return <RowsIcon size={13} aria-hidden className="shrink-0 text-muted" />
    case 'notes':
      return <PageIcon size={13} aria-hidden className="shrink-0 text-muted" />
  }
}
