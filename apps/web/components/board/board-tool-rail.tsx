'use client'

// Vertical floating tool rail on the start edge of the Board canvas (`mocks/04-board`): Select, Hand,
// Sticky note, Text, Section, Connector, Colour swatch, Comment and Add picture. Reviewers see only
// Select and Hand.
import { type BoardAction, boardKeyOf, type BoardTool } from '@dazbee/editor/board'

import {
  ArrowUpRightIcon,
  ChatBubbleIcon,
  CursorIcon,
  HandIcon,
  HashIcon,
  type Icon,
  ImageIcon,
  PageIcon,
  PaletteIcon,
  TextTIcon,
} from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'
import { keyLabel } from '@/lib/shortcut-keys.ts'

/** A tool on the rail, and the action whose key picks it, if one does. */
interface ToolSpec {
  id: BoardTool
  icon: Icon
  action?: BoardAction
  editOnly: boolean
}

const TOOL_SPECS: ToolSpec[] = [
  { id: 'select', icon: CursorIcon, action: 'toolSelect', editOnly: false },
  { id: 'hand', icon: HandIcon, action: 'toolHand', editOnly: false },
  { id: 'note', icon: PageIcon, action: 'toolNote', editOnly: true },
  { id: 'text', icon: TextTIcon, action: 'toolText', editOnly: true },
  { id: 'section', icon: HashIcon, action: 'toolSection', editOnly: true },
  { id: 'connector', icon: ArrowUpRightIcon, action: 'toolConnector', editOnly: true },
  { id: 'swatch', icon: PaletteIcon, editOnly: true },
  { id: 'comment', icon: ChatBubbleIcon, action: 'toolComment', editOnly: true },
  { id: 'picture', icon: ImageIcon, action: 'assets', editOnly: true },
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
      className="pointer-events-auto absolute inset-s-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1.5 rounded-card border border-line-strong bg-card p-1.5 shadow-panel md:inset-s-7"
    >
      {shown.map(({ id, icon: Glyph, action }) => {
        const active = tool === id
        const label = tools[id]
        const key = action && boardKeyOf(action)
        const hint = key ? `${label} (${keyLabel(key)})` : label
        return (
          <Tooltip key={id} label={hint} side={tooltipSide}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={active}
              data-testid={`board-tool-${id}`}
              onClick={() => onPick(id)}
              className={cn(
                'grid size-9 place-items-center rounded-row focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                'cursor-pointer',
                active ? 'studio-current' : 'studio-ghost text-muted',
              )}
            >
              <Glyph size={18} aria-hidden />
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}
