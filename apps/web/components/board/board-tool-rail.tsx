'use client'

// Vertical floating tool rail on the start edge of the Board canvas (`mocks/04-board`): Select, Hand,
// Sticky note, Text, Section, Connector, Colour swatch, Comment and Add picture. Reviewers see only
// Select and Hand.
import { Fragment } from 'react'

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

const TOOL_GROUPS: readonly (readonly ToolSpec[])[] = [
  [
    { id: 'select', icon: CursorIcon, action: 'toolSelect', editOnly: false },
    { id: 'hand', icon: HandIcon, action: 'toolHand', editOnly: false },
  ],
  [
    { id: 'note', icon: PageIcon, action: 'toolNote', editOnly: true },
    { id: 'text', icon: TextTIcon, action: 'toolText', editOnly: true },
    { id: 'section', icon: HashIcon, action: 'toolSection', editOnly: true },
    { id: 'connector', icon: ArrowUpRightIcon, action: 'toolConnector', editOnly: true },
    { id: 'swatch', icon: PaletteIcon, editOnly: true },
  ],
  [
    { id: 'comment', icon: ChatBubbleIcon, action: 'toolComment', editOnly: true },
    { id: 'picture', icon: ImageIcon, action: 'assets', editOnly: true },
  ],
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
  const groups = TOOL_GROUPS.map((group) => (canEdit ? group : group.filter((item) => !item.editOnly))).filter(
    (group) => group.length > 0,
  )

  return (
    <div
      role="toolbar"
      aria-label={tools.bar}
      aria-orientation="vertical"
      data-testid="board-tool-rail"
      className="pointer-events-auto absolute inset-s-4 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-[0.625rem] border border-line bg-side p-1 shadow-panel md:inset-s-7"
    >
      {groups.map((group, groupIndex) => (
        <Fragment key={group[0]?.id ?? groupIndex}>
          {groupIndex > 0 && <span aria-hidden className="my-0.5 h-px w-5.5 bg-line" />}
          {group.map(({ id, icon: Glyph, action }) => {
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
                    'grid size-8 cursor-pointer place-items-center rounded-[0.4375rem] transition-colors duration-[var(--chrome-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    active
                      ? 'bg-accent-soft text-accent-text'
                      : 'text-muted hover:bg-hover hover:text-text active:bg-pressed',
                  )}
                >
                  <Glyph size={16} aria-hidden />
                </button>
              </Tooltip>
            )
          })}
        </Fragment>
      ))}
    </div>
  )
}
