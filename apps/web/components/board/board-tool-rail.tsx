'use client'

// Vertical floating tool rail on the start edge of the Board canvas (`mocks/04-board`): Select, Hand,
// Sticky note, Text, Section, Connector, Colour swatch, Comment and Add picture. Text and Colour
// swatch are shown and off until their items can be made. Reviewers see only Select and Hand.
import { type BoardAction, boardKeyOf, type BoardTool } from '@dazbee/editor/board'

import {
  ArrowUpRightIcon,
  ChatBubbleIcon,
  CursorIcon,
  FrameCornersIcon,
  HandIcon,
  type Icon,
  ImageIcon,
  PageIcon,
  PaletteIcon,
  TextTIcon,
} from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf, format } from '@/lib/i18n/index.ts'
import { keyLabel } from '@/lib/shortcut-keys.ts'

/** A tool on the rail; one with no tool yet is shown and off. */
interface ToolSpec {
  id: BoardTool | 'text' | 'swatch'
  icon: Icon
  action?: BoardAction
  editOnly: boolean
}

const TOOL_SPECS: ToolSpec[] = [
  { id: 'select', icon: CursorIcon, action: 'toolSelect', editOnly: false },
  { id: 'hand', icon: HandIcon, action: 'toolHand', editOnly: false },
  { id: 'note', icon: PageIcon, action: 'toolNote', editOnly: true },
  { id: 'text', icon: TextTIcon, editOnly: true },
  { id: 'section', icon: FrameCornersIcon, action: 'toolSection', editOnly: true },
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
      className="pointer-events-auto absolute inset-s-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-0.5 rounded-full border border-line bg-bg p-1 md:inset-s-7"
    >
      {shown.map(({ id, icon: Glyph, action }) => {
        const active = tool === id
        const label = tools[id]
        const key = action && boardKeyOf(action)
        const hint = !action ? format(tools.soon, { tool: label }) : key ? `${label} (${keyLabel(key)})` : label
        return (
          <Tooltip key={id} label={hint} side={tooltipSide}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={action ? active : undefined}
              aria-disabled={!action || undefined}
              data-testid={`board-tool-${id}`}
              onClick={() => {
                if (id !== 'text' && id !== 'swatch') onPick(id)
              }}
              className={cn(
                'grid size-8.5 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                !action ? 'cursor-default text-muted opacity-40' : 'cursor-pointer',
                action && (active ? 'bg-text text-bg' : 'studio-ghost text-muted'),
              )}
            >
              <Glyph size={16} aria-hidden />
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}
