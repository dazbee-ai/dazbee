'use client'

// The tool dock, in the mocks' order: Select with its menu of Select and Hand, Frame, Text, the shape tool with its
// menu of shapes, the pen, and Image, the tool in use lit, then after a divider Undo and the zoom.
import type { ReactNode, RefObject } from 'react'

import { type ShapeMenuTool, type ShortcutAction, VIEW_TOOLS } from '@dazbee/editor'

import { type SelectTool, SelectTools } from '@/components/editor/menus/select-menu.tsx'
import { ShapeTools } from '@/components/editor/menus/shape-menu.tsx'
import {
  CursorIcon,
  FrameCornersIcon,
  type Icon,
  ImagesIcon,
  PenNibIcon,
  ShapesIcon,
  TextTIcon,
} from '@/components/ui/icons.tsx'
import { Tooltip, withShortcut } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { Messages } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

import { BAR_DIVIDER, dockTool } from './styles.ts'

export type Tool = 'select' | 'frame' | 'shape' | 'text' | 'pen' | 'hand'

const TOOLS: { id: Tool; icon: Icon }[] = [
  { id: 'select', icon: CursorIcon },
  { id: 'frame', icon: FrameCornersIcon },
  { id: 'text', icon: TextTIcon },
  { id: 'shape', icon: ShapesIcon },
  { id: 'pen', icon: PenNibIcon },
]
/** The action that picks each tool, its name and its key; the shape tool's shape picks its own. */
const TOOL_ACTIONS = {
  select: 'toolSelect',
  frame: 'toolFrame',
  text: 'toolText',
  pen: 'toolPen',
  hand: 'toolHand',
} as const satisfies Record<Exclude<Tool, 'shape'>, ShortcutAction>

/** A tool's name; the shape tool's is the name of the shape it draws. */
const toolName = (t: Messages, tool: Tool, shape: ShapeMenuTool) =>
  tool === 'shape' ? t.editor.shapes[shape] : t.editor.actions[TOOL_ACTIONS[tool]]
/** The tools a tab that may only view keeps (C35): Select's button, with Hand in its menu, the editor's `VIEW_TOOLS`. */
const viewTools = (viewOnly: boolean) =>
  viewOnly ? TOOLS.filter(({ id }) => (VIEW_TOOLS as ReadonlySet<string>).has(id)) : TOOLS

export function ToolDock({
  box,
  tool,
  shape,
  selectTool = 'select',
  viewOnly = false,
  end,
  onImage,
  onPick,
}: {
  /** The dock's element, which the shell measures. */
  box: RefObject<HTMLDivElement | null>
  tool: Tool
  shape: ShapeMenuTool
  /** The tool the Select button picks: the last of Select and Hand picked. */
  selectTool?: SelectTool
  /** The tab may only view: the dock holds Select and Hand alone. */
  viewOnly?: boolean
  /** Undo and the zoom at the dock's end, after a divider. */
  end?: ReactNode
  /** Image opens Assets, to place a picture; left out in a tab that may only view. */
  onImage?: () => void
  onPick: (tool: Tool, shape: ShapeMenuTool) => void
}) {
  const t = useMessages()
  return (
    <div
      ref={box}
      id="editor-tools"
      role="toolbar"
      aria-label={t.editor.tools}
      data-dock
      className="absolute inset-x-0 bottom-6 z-10 mx-auto flex w-max items-center gap-0.5 rounded-full border border-line bg-bg p-1 shadow-panel"
    >
      {viewTools(viewOnly).map(({ id, icon: ToolIcon }) => {
        if (id === 'select') {
          return (
            <SelectTools
              key={id}
              active={tool === 'select' || tool === 'hand'}
              tool={selectTool}
              onPick={(picked) => onPick(picked, shape)}
            />
          )
        }
        if (id === 'shape') {
          return (
            <ShapeTools
              key={id}
              active={tool === 'shape'}
              shape={shape}
              onPick={(picked) => {
                onPick('shape', picked)
              }}
            />
          )
        }
        const label = toolName(t, id, shape)
        const on = tool === id
        return (
          <Tooltip key={id} label={withShortcut(label, keyOf(TOOL_ACTIONS[id]))}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={on}
              data-tool={id}
              // The Frame tool opens Add a frame, which gives the focus back here as it closes.
              data-opens={id === 'frame' ? 'addFrame' : undefined}
              onClick={() => {
                onPick(id, shape)
              }}
              className={dockTool(on)}
            >
              <ToolIcon size={20} weight={on ? 'fill' : 'regular'} aria-hidden />
            </button>
          </Tooltip>
        )
      })}
      {onImage && !viewOnly && (
        <Tooltip label={t.editor.image}>
          <button
            type="button"
            aria-label={t.editor.image}
            data-tool="image"
            onClick={onImage}
            className={dockTool(false)}
          >
            <ImagesIcon size={20} aria-hidden />
          </button>
        </Tooltip>
      )}
      {end && (
        <>
          <span aria-hidden className={cn(BAR_DIVIDER, 'mx-1 h-5.5')} />
          {end}
        </>
      )}
    </div>
  )
}
