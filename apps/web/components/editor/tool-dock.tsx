'use client'

// The unified bottom tool dock: Create tools (Select/Hand, Frame, Text, Shape, Pen) plus
// Reset/Play with circular progress ring and a Timeline toggle button that stays in place when expanded.
import type { RefObject } from 'react'

import { type Editor, type ShapeMenuTool, type ShortcutAction, VIEW_TOOLS } from '@dazbee/editor'

import { type SelectTool, SelectTools } from '@/components/editor/menus/select-menu.tsx'
import { ShapeTools } from '@/components/editor/menus/shape-menu.tsx'
import {
  CursorIcon,
  FrameCornersIcon,
  type Icon,
  PenNibIcon,
  ShapesIcon,
  TextTIcon,
  TimelineIcon,
} from '@/components/ui/icons.tsx'
import { Tooltip, withShortcut } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { Messages } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

import { DockShoulderFillets } from './dock-chrome.tsx'
import { DockPlayback } from './dock-playback.tsx'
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
  editor = null,
  tool,
  shape,
  selectTool = 'select',
  viewOnly = false,
  expanded = false,
  onToggleTimeline,
  onPick,
}: {
  /** The dock's element, which the shell measures. */
  box: RefObject<HTMLDivElement | null>
  /** Active editor instance for inline Reset / Play controls. */
  editor?: Editor | null
  tool: Tool
  shape: ShapeMenuTool
  /** The tool the Select button picks: the last of Select and Hand picked. */
  selectTool?: SelectTool
  /** The tab may only view: the dock holds Select and Hand alone. */
  viewOnly?: boolean
  /** Animated expanded visual state (synchronized to the drawer's compositor transition). */
  expanded?: boolean
  /** Toggles the bottom timeline drawer. */
  onToggleTimeline?: (() => void) | undefined
  onPick: (tool: Tool, shape: ShapeMenuTool) => void
}) {
  const t = useMessages()
  const timeline = t.editor.animate.timeline

  return (
    <div
      ref={box}
      id="editor-tools"
      role="toolbar"
      aria-label={t.editor.tools}
      data-dock
      style={{
        borderRadius: expanded ? 'var(--radius-card) var(--radius-card) 0 0' : 'var(--radius-card)',
        transition: expanded
          ? 'border-radius 170ms cubic-bezier(0.32, 0.72, 0, 1)'
          : 'border-radius 180ms cubic-bezier(0.32, 0.72, 0, 1) 60ms',
      }}
      className="pointer-events-auto relative z-20 flex w-max items-center gap-1 border border-line-strong bg-card p-1.5"
    >
      {/* Floating dock shadow, fading via compositor opacity as the pill merges into the drawer */}
      <span
        aria-hidden
        style={{
          opacity: expanded ? 0 : 1,
          transition: 'opacity 180ms ease-out',
        }}
        className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] shadow-panel"
      />

      {onToggleTimeline && <DockShoulderFillets expanded={expanded} />}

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

      {(editor || onToggleTimeline) && <span aria-hidden className={cn(BAR_DIVIDER, 'mx-1 h-5.5')} />}

      {editor && <DockPlayback editor={editor} />}

      {onToggleTimeline && (
        <Tooltip label={withShortcut(expanded ? timeline.close : timeline.open, keyOf('toggleTimeline'))}>
          <button
            type="button"
            aria-label={expanded ? timeline.close : timeline.open}
            aria-expanded={expanded}
            aria-pressed={expanded}
            data-tool="timeline"
            data-testid="timeline-toggle"
            onClick={onToggleTimeline}
            className={cn(dockTool(expanded), 'shrink-0 active:scale-95')}
          >
            <TimelineIcon size={19} aria-hidden />
          </button>
        </Tooltip>
      )}
    </div>
  )
}
