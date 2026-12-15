'use client'

// Centred empty-board chat card (Spec B, #491): shown when the board is empty and has no chat
// messages yet. Sending transitions smoothly into the right-docked `360px` panel.
import type { BoardContent } from '@dazbee/schema'

import { ImageIcon, PageIcon, SparksIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { ChatComposer, type ChatComposerSubmit, type MentionOption } from './chat-composer.tsx'
import type { BrandFeedProduct } from './use-brand-products.ts'

export function BoardChatEmpty({
  workspaceId,
  brandId,
  brandName,
  boardId,
  projectName,
  projectHasBrief,
  canEdit,
  content,
  sending,
  error,
  products = [],
  extraMentionOptions = [],
  onSendMessage,
  onIdeasFromBrief,
  onAddPicture,
  onAddNote,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  boardId: string
  projectName: string | null
  projectHasBrief: boolean
  canEdit: boolean
  content: BoardContent
  sending: boolean
  error: string | null
  products?: readonly BrandFeedProduct[] | undefined
  extraMentionOptions?: readonly MentionOption[] | undefined
  onSendMessage: (payload: ChatComposerSubmit) => Promise<boolean>
  onIdeasFromBrief: () => void
  onAddPicture: () => void
  onAddNote: () => void
}) {
  const t = useMessages()
  const c = t.board.chat
  const subtitle = projectName ? `${brandName} · ${projectName}` : brandName

  if (!canEdit) {
    return (
      <div
        data-testid="board-empty-page"
        className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
      >
        <p className="text-small text-muted">{t.board.empty.reviewerLine}</p>
      </div>
    )
  }

  return (
    <div
      data-testid="board-chat-empty"
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6"
    >
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto flex w-full max-w-[36rem] flex-col gap-4 rounded-[1.25rem] border border-line-strong bg-bg/95 p-5 shadow-panel backdrop-blur-sm"
      >
        <div className="flex flex-col gap-0.5">
          <h2 className="text-lead font-semibold tracking-tight text-text">{c.emptyTitle}</h2>
          <p className="text-caption text-muted">{subtitle}</p>
        </div>

        {error && (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        )}

        <ChatComposer
          workspaceId={workspaceId}
          brandId={brandId}
          boardId={boardId}
          content={content}
          selectedIds={[]}
          refineChip={null}
          sending={sending}
          placeholder={c.emptyPlaceholder}
          autoFocus
          products={products}
          extraMentionOptions={extraMentionOptions}
          onSubmit={onSendMessage}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={sending}
            data-testid="board-chat-empty-ideas"
            onClick={onIdeasFromBrief}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-3 text-caption font-medium text-accent-text transition-transform duration-150 hover:bg-accent/20 active:scale-[0.97] disabled:opacity-50"
          >
            <SparksIcon size={13} aria-hidden />
            <span>{projectHasBrief ? c.ideasFromBrief : c.getSixIdeas}</span>
          </button>

          <button
            type="button"
            onClick={onAddPicture}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-caption text-text transition-colors hover:border-line-strong hover:bg-hover active:scale-[0.97]"
          >
            <ImageIcon size={13} aria-hidden className="text-muted" />
            <span>{t.board.tools.picture}</span>
          </button>

          <button
            type="button"
            onClick={onAddNote}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-caption text-text transition-colors hover:border-line-strong hover:bg-hover active:scale-[0.97]"
          >
            <PageIcon size={13} aria-hidden className="text-muted" />
            <span>{t.board.tools.note}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
