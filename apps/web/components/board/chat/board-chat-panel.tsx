'use client'

// Right-docked Board chat panel (`360px`, pen.dev C1–C4): flex sibling beside the canvas so the
// canvas shrinks rather than sitting underneath. Includes header (New chat, history switcher,
// collapse), message thread (Read pill, Ideas cards, live Job cards, action logs, next steps),
// Refine helper guidance, and bottom composer.
import { useEffect, useRef, useState } from 'react'

import type {
  BoardAi,
  BoardChatMessageView,
  BoardChatSummary,
  BoardContent,
  ChatNextStep,
  IdeaAngle,
  PickedFeedProduct,
} from '@dazbee/schema'

import {
  ArrowsClockwiseIcon,
  ChatBubbleIcon,
  ClockIcon,
  CopyIcon,
  MagicWandIcon,
  PageIcon,
  PlusIcon,
  RowsIcon,
  SidebarCollapseIcon,
  SparksIcon,
} from '@/components/ui/icons.tsx'
import { overlayScroll, useOverlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { ChatComposer, type ChatComposerSubmit, type MentionOption, type RefineChipInfo } from './chat-composer.tsx'
import { ChatIdeaCards } from './chat-idea-cards.tsx'
import { ChatJobCard } from './chat-job-card.tsx'
import type { BrandFeedProduct } from './use-brand-products.ts'

export function BoardChatPanel({
  workspaceId,
  brandId,
  brandName,
  boardId,
  projectName,
  canEdit,
  content,
  boardAi,
  selectedIds,
  chats,
  activeChatId,
  messages,
  sending,
  error,
  retryingTakeId,
  refineChip,
  products = [],
  extraMentionOptions = [],
  highlightedSectionId = null,
  onCollapse,
  onNewChat,
  onSelectChat,
  onSendMessage,
  onMakeFromIdea,
  onPutIdeaOnBoard,
  onIdeasFromBrief,
  onQuickPrompt,
  onTryAgain,
  onStopJob,
  onClearRefine,
  onFocusSection,
  onHoverSection,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  boardId: string
  projectName: string | null
  canEdit: boolean
  content: BoardContent
  boardAi: BoardAi | null
  selectedIds: readonly string[]
  chats: readonly BoardChatSummary[]
  activeChatId: string | null
  messages: readonly BoardChatMessageView[]
  sending: boolean
  error: string | null
  retryingTakeId: string | null
  refineChip: RefineChipInfo | null
  products?: readonly BrandFeedProduct[] | undefined
  extraMentionOptions?: readonly MentionOption[] | undefined
  highlightedSectionId?: string | null | undefined
  onCollapse: () => void
  onNewChat: () => void
  onSelectChat: (chatId: string) => void
  onSendMessage: (payload: ChatComposerSubmit) => Promise<boolean>
  onMakeFromIdea: (angle: IdeaAngle, product?: PickedFeedProduct) => void
  onPutIdeaOnBoard: (angle: IdeaAngle) => void
  onIdeasFromBrief?: (() => void) | undefined
  onQuickPrompt: (prompt: string, step?: ChatNextStep, product?: PickedFeedProduct) => void
  onTryAgain: (takeId: string) => void
  onStopJob: (jobId: string) => void
  onClearRefine?: (() => void) | undefined
  onFocusSection?: ((sectionId: string) => void) | undefined
  onHoverSection?: ((sectionId: string | null) => void) | undefined
}) {
  const c = useMessages().board.chat
  const [historyOpen, setHistoryOpen] = useState(false)
  const [productPickerSignal, setProductPickerSignal] = useState(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const scrollOverlayRef = useOverlayScroll(scrollRef)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages.length, sending, refineChip?.takeId])

  // Find the index of the latest message with ideas; older ones collapse by default (C2).
  let latestIdeasIdx = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.payload.ideas?.length) {
      latestIdeasIdx = i
      break
    }
  }
  const hasJobAfterLatestIdeas =
    latestIdeasIdx >= 0 && messages.slice(latestIdeasIdx + 1).some((m) => Boolean(m.payload.job))

  const subtitle = projectName ? `${brandName} · ${projectName}` : brandName

  return (
    <aside
      aria-label={c.title}
      data-testid="board-chat-panel"
      style={{ inlineSize: 'clamp(312px, 28vw, 368px)' }}
      className="relative z-20 flex h-full w-90 min-w-0 shrink-0 flex-col overflow-hidden border-s border-line bg-bg text-text"
    >
      {/* Header: Chat + Brand · Project + New chat / History / Collapse */}
      <header className="relative flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-small font-semibold text-text">{c.title}</h2>
          <p className="truncate text-caption text-muted">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canEdit && (
            <button
              type="button"
              aria-label={c.newChat}
              title={c.newChat}
              data-testid="board-chat-new"
              onClick={() => {
                setHistoryOpen(false)
                onNewChat()
              }}
              className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-[0.5rem] text-muted hover:text-text"
            >
              <PlusIcon size={15} aria-hidden />
            </button>
          )}

          <button
            type="button"
            aria-label={c.history}
            title={c.history}
            aria-expanded={historyOpen}
            data-testid="board-chat-history"
            onClick={() => setHistoryOpen((prev) => !prev)}
            className={cn(
              'studio-ghost grid size-8 cursor-pointer place-items-center rounded-[0.5rem] text-muted hover:text-text',
              historyOpen && 'bg-surface text-text',
            )}
          >
            <ClockIcon size={15} aria-hidden />
          </button>

          <button
            type="button"
            aria-label={c.collapseChat}
            title={c.collapseChat}
            data-testid="board-chat-collapse"
            onClick={onCollapse}
            className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-[0.5rem] text-muted hover:text-text"
          >
            <SidebarCollapseIcon size={15} aria-hidden />
          </button>
        </div>

        {/* History switcher popover */}
        {historyOpen && (
          <div
            ref={overlayScroll}
            data-testid="board-chat-history-menu"
            className="absolute inset-e-3 top-full z-30 mt-1 max-h-72 w-72 overflow-y-auto rounded-[0.875rem] border border-line-strong bg-bg p-1.5 shadow-panel"
          >
            {chats.length === 0 ? (
              <p className="px-2.5 py-2 text-caption text-muted">{c.historyEmpty}</p>
            ) : (
              chats.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectChat(item.id)
                    setHistoryOpen(false)
                  }}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[0.5rem] px-2.5 py-2 text-start text-caption transition-colors',
                    item.id === activeChatId
                      ? 'bg-accent-soft text-accent-text font-medium'
                      : 'text-text hover:bg-hover',
                  )}
                >
                  <span className="truncate">{item.title}</span>
                  <span className="shrink-0 font-mono text-micro text-muted tabular-nums">{item.messageCount}</span>
                </button>
              ))
            )}
          </div>
        )}
      </header>

      {/* Scrollable thread with slim OverlayScrollbars and generous breathing room */}
      <div
        ref={scrollOverlayRef}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 && !sending && (
          <div className="my-auto flex flex-col items-start gap-3 px-1 py-6">
            <p className="text-small leading-[1.5] text-muted">{c.emptyThreadHint}</p>
            {canEdit && onIdeasFromBrief && (
              <button
                type="button"
                data-testid="chat-empty-ideas-btn"
                onClick={onIdeasFromBrief}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-3 text-caption font-medium text-accent-text transition-colors hover:bg-accent/20 active:scale-[0.97]"
              >
                <SparksIcon size={13} aria-hidden />
                <span>{c.getSixIdeas}</span>
              </button>
            )}
          </div>
        )}

        {messages.map((msg, idx) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex flex-col items-end gap-1">
                {msg.payload.context && msg.payload.context.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-1">
                    {msg.payload.context.map((chip, cIdx) => (
                      <span
                        key={cIdx}
                        className="rounded-full border border-line bg-surface px-2 py-0.5 text-micro text-muted"
                      >
                        {chip.label}
                      </span>
                    ))}
                  </div>
                )}
                <div className="max-w-[85%] rounded-[0.875rem] bg-surface px-3.5 py-2.5 text-small leading-[1.45] text-text">
                  {msg.text}
                </div>
              </div>
            )
          }

          if (msg.role === 'log') {
            return (
              <div key={msg.id} data-testid="chat-action-log" className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-caption text-muted">
                  <LogIcon action={msg.payload.logAction} />
                  <span className="truncate">{msg.text}</span>
                </div>
                {msg.payload.job && (
                  <ChatJobCard
                    job={msg.payload.job}
                    boardAi={boardAi}
                    content={content}
                    retryingTakeId={retryingTakeId}
                    highlighted={Boolean(highlightedSectionId && msg.payload.job.sectionId === highlightedSectionId)}
                    onTryAgain={onTryAgain}
                    onStopJob={onStopJob}
                    onFocusSection={onFocusSection}
                    onHoverSection={onHoverSection}
                  />
                )}
              </div>
            )
          }

          // Assistant turn
          const isLatest = idx === messages.length - 1
          const ideasCollapsed = idx !== latestIdeasIdx || hasJobAfterLatestIdeas
          const showAssistantText = Boolean(msg.text) && !msg.payload.job
          return (
            <div key={msg.id} className="flex flex-col gap-3">
              {msg.payload.readSources && msg.payload.readSources.length > 0 && !msg.payload.job && (
                <div className="inline-flex w-fit items-center gap-1.5 rounded-[0.5rem] border border-line bg-surface/60 px-2.5 py-1 text-micro text-muted">
                  <PageIcon size={12} aria-hidden className="shrink-0" />
                  <span>{format(c.readPrefix, { sources: msg.payload.readSources.join(', ') })}</span>
                </div>
              )}

              {showAssistantText && <p className="text-small leading-[1.5] text-text">{msg.text}</p>}

              {msg.payload.ideas && msg.payload.ideas.length > 0 && (
                <ChatIdeaCards
                  angles={msg.payload.ideas}
                  defaultCollapsed={ideasCollapsed}
                  busy={sending || !canEdit}
                  onMakeFour={(angle) => onMakeFromIdea(angle, msg.payload.product)}
                  onPutOnBoard={onPutIdeaOnBoard}
                />
              )}

              {msg.payload.job && (
                <ChatJobCard
                  job={msg.payload.job}
                  boardAi={boardAi}
                  content={content}
                  retryingTakeId={retryingTakeId}
                  highlighted={Boolean(highlightedSectionId && msg.payload.job.sectionId === highlightedSectionId)}
                  onTryAgain={onTryAgain}
                  onStopJob={onStopJob}
                  onFocusSection={onFocusSection}
                  onHoverSection={onHoverSection}
                />
              )}

              {canEdit && msg.payload.clarificationOptions && msg.payload.clarificationOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.payload.clarificationOptions.map((option) => (
                    <button
                      key={option}
                      type="button"
                      disabled={sending}
                      onClick={() => onQuickPrompt(option)}
                      className="cursor-pointer rounded-full border border-line-strong bg-surface px-3 py-1 text-caption font-medium text-text transition-colors hover:border-accent hover:text-accent-text active:scale-[0.97] disabled:opacity-50"
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}

              {canEdit && msg.payload.suggestPickProduct && products.length > 0 && (
                <button
                  type="button"
                  data-testid="chat-suggest-pick-product"
                  onClick={() => setProductPickerSignal((n) => n + 1)}
                  className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-caption font-medium text-accent-text transition-colors hover:bg-accent/20 active:scale-[0.97]"
                >
                  <RowsIcon size={12} aria-hidden />
                  <span>{c.suggestPickProduct}</span>
                </button>
              )}

              {canEdit && isLatest && msg.payload.nextSteps && msg.payload.nextSteps.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {msg.payload.nextSteps.slice(0, 3).map((step) => (
                    <button
                      key={`${step.tool}-${step.label}`}
                      type="button"
                      disabled={sending}
                      onClick={() => onQuickPrompt(step.prompt, step, msg.payload.product)}
                      className="cursor-pointer rounded-full border border-line bg-bg px-2.5 py-1 text-caption text-muted transition-colors hover:border-line-strong hover:text-text active:scale-[0.97] disabled:opacity-50"
                    >
                      {step.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {refineChip && (
          <p data-testid="chat-refine-helper" className="text-small leading-[1.5] text-text">
            {c.refineHelper}
          </p>
        )}

        {sending && (
          <div className="flex items-center gap-2 text-caption text-muted">
            <SparksIcon size={13} aria-hidden className="animate-pulse text-accent-text" />
            <span>{c.sending}</span>
          </div>
        )}
      </div>

      {/* Bottom composer */}
      {canEdit && (
        <div className="border-t border-line p-3">
          {error && (
            <p role="alert" className="mb-2 text-caption text-danger">
              {error}
            </p>
          )}
          <ChatComposer
            workspaceId={workspaceId}
            brandId={brandId}
            boardId={boardId}
            content={content}
            selectedIds={selectedIds}
            refineChip={refineChip}
            sending={sending}
            products={products}
            extraMentionOptions={extraMentionOptions}
            openProductPickerSignal={productPickerSignal}
            onClearRefine={onClearRefine}
            onSubmit={onSendMessage}
          />
        </div>
      )}
    </aside>
  )
}

/** Floating pill shown when the Board chat panel is collapsed, positioned cleanly below BoardTopBar. */
export function BoardChatCollapsedPill({ onOpen }: { onOpen: () => void }) {
  const c = useMessages().board.chat
  return (
    <button
      type="button"
      data-testid="board-chat-open-pill"
      onClick={onOpen}
      className="pointer-events-auto absolute inset-e-4 top-16 z-25 inline-flex h-9.5 cursor-pointer items-center gap-2 rounded-full border border-line-strong bg-bg px-3.5 text-small font-medium text-text shadow-panel transition-transform duration-150 hover:bg-hover active:scale-[0.97]"
    >
      <ChatBubbleIcon size={15} aria-hidden className="text-accent-text" />
      <span>{c.title}</span>
    </button>
  )
}

function LogIcon({ action }: { action?: BoardChatMessageView['payload']['logAction'] }) {
  switch (action) {
    case 'more_like_this':
      return <CopyIcon size={13} aria-hidden className="shrink-0" />
    case 'refine_opened':
      return <MagicWandIcon size={13} aria-hidden className="shrink-0" />
    case 'try_again':
      return <ArrowsClockwiseIcon size={13} aria-hidden className="shrink-0" />
    case 'picked_idea':
      return <SparksIcon size={13} aria-hidden className="shrink-0" />
    default:
      return <PageIcon size={13} aria-hidden className="shrink-0" />
  }
}
