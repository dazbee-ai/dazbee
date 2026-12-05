'use client'

// Vertical floating tool rail on the start edge of the Board canvas (`mocks/04-board`):
// Select, Hand, Sticky note, Section, Connector, Reference picture, and Comment.
// Reviewers see only Select and Hand.
import type { BoardTool } from '@dazbee/editor/board'

import {
  ArrowUpRightIcon,
  ChatBubbleIcon,
  CursorIcon,
  FrameCornersIcon,
  HandIcon,
  type Icon,
  ImageIcon,
  PageIcon,
} from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'

const TOOL_SPECS: { id: BoardTool; icon: Icon; keyHint: string; editOnly: boolean }[] = [
  { id: 'select', icon: CursorIcon, keyHint: 'V', editOnly: false },
  { id: 'hand', icon: HandIcon, keyHint: 'H', editOnly: false },
  { id: 'note', icon: PageIcon, keyHint: 'N', editOnly: true },
  { id: 'section', icon: FrameCornersIcon, keyHint: 'S', editOnly: true },
  { id: 'connector', icon: ArrowUpRightIcon, keyHint: 'C', editOnly: true },
  { id: 'ref', icon: ImageIcon, keyHint: 'I', editOnly: true },
  { id: 'comment', icon: ChatBubbleIcon, keyHint: 'M', editOnly: true },
]

export function BoardToolRail({
  tool,
  canEdit,
  onPick,
}: {
  tool: BoardTool
  canEdit: boolean
  onPick: (tool: BoardTool) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const tooltipSide = dirOf(locale) === 'rtl' ? 'left' : 'right'
  const tools = t.board.tools
  const shown = canEdit ? TOOL_SPECS : TOOL_SPECS.filter((item) => !item.editOnly)

  return (
    <div
      role="toolbar"
      aria-label={tools.bar}
      aria-orientation="vertical"
      data-testid="board-tool-rail"
      className="pointer-events-auto absolute inset-s-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1 rounded-full border border-line bg-bg/92 p-1.5 shadow-panel backdrop-blur-md"
    >
      {shown.map(({ id, icon: Glyph, keyHint }) => {
        const active = tool === id
        const label = tools[id]
        return (
          <Tooltip key={id} label={`${label} (${keyHint})`} side={tooltipSide}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={active}
              data-testid={`board-tool-${id}`}
              onClick={() => onPick(id)}
              className={cn(
                'grid size-9 cursor-pointer place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                active ? 'bg-text text-bg' : 'text-muted hover:bg-hover hover:text-text',
              )}
            >
              <Glyph size={17} aria-hidden />
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}
