'use client'

// The Add a frame card. Picking the Frame tool opens it in the edit panel, and closing it, or picking
// another tool, puts the tool down. Custom W × H sits at the top, followed by compact single-line
// size preset rows grouped by channel (mini aspect-ratio outline, name, and tabular dimensions).
// A preset adds an empty frame named after it; Add adds one named after its size. A picked frame's
// Add size opens the same card, adding a linked copy of its layers under its name.
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'

import type { Editor, Tool } from '@dazbee/editor'
import { SIZE_CHANNELS, SIZE_LIMITS, SIZE_PRESETS } from '@dazbee/schema'

import { editState, setOpen, useEditState } from '@/components/editor/edit-store.ts'
import { usePickedFrame } from '@/components/editor/editor-hooks.ts'
import { NumberInput, useNumberInput } from '@/components/editor/number-input.tsx'
import { SizeText } from '@/components/editor/size-text.tsx'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { FOCUS_RING, TOUCH_FIELD, TOUCH_GAP } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { type SideIssue, sizeYouAreOn, typedSize } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { PanelFrame } from './edit-panel.tsx'

type Size = { width: number; height: number }

/** The picked frame Add size adds a size to: its id, name and size. */
interface PickedFrame extends Size {
  id: string
  name: string
}

/** The longest side of a row's proportional mini frame outline, in pixels. */
const ROW_SHAPE = 15
/**
 * A custom size field: its letter, then the number; its edge is the accent while typed in,
 * and the danger colour on a side past the limits.
 */
const SIZE_FIELD = `flex h-8 ${TOUCH_FIELD} min-w-0 flex-1 cursor-text items-center gap-1.5 overflow-hidden rounded-lg border border-line bg-bg px-2 data-typing:border-accent has-[[aria-invalid=true]]:border-danger`

/** A size's outline, scaled to `ROW_SHAPE` on its long side and never thinner than a hairline box. */
const shapeStyle = ({ width, height }: Size): CSSProperties => {
  const k = ROW_SHAPE / Math.max(width, height)
  return { width: Math.max(4, Math.round(width * k)), height: Math.max(3, Math.round(height * k)) }
}

/** Why a side of a size can't be a frame's, in the app's words. */
const issueText = (t: Messages, { side, issue }: SideIssue) =>
  format(t.editor.addFrame.issue[side][issue], {
    n: issue === 'short' ? SIZE_LIMITS.minSide : issue === 'long' ? SIZE_LIMITS.maxSide : SIZE_LIMITS.maxRatio,
  })

/**
 * Keeps the Add a frame card open while the Frame tool is: picking the tool opens it, putting the
 * tool down closes it, and closing the card, or opening another panel or pop-up over it, puts the
 * tool down.
 */
export function useFrameToolCard(editor: Editor | null, tool: Tool) {
  const cardOpen = useEditState((s) => s.open === 'addFrame')
  const frameTool = tool === 'frame'
  useEffect(() => {
    if (frameTool) setOpen('addFrame')
    else if (editState().open === 'addFrame') setOpen(null)
  }, [frameTool])
  const wasOpen = useRef(cardOpen)
  useEffect(() => {
    if (wasOpen.current && !cardOpen && editor?.tool() === 'frame') editor.setTool('select')
    wasOpen.current = cardOpen
  }, [cardOpen, editor])
}

/** Headless sync keeping the Add a frame card and the Frame tool in step without subscribing EditorStage to edit-store. */
export function FrameToolSync({ editor, tool }: { editor: Editor | null; tool: Tool }) {
  useFrameToolCard(editor, tool)
  return null
}

/** The Add a frame card while the Frame tool is picked, or the Add size card for the picked frame. */
export function AddFramePanel({ editor }: { editor: Editor }) {
  const open = useEditState((s) => (s.open === 'addFrame' || s.open === 'addSize' ? s.open : null))
  const picked = usePickedFrame(editor)
  if (open === 'addFrame') return <SizesCard editor={editor} picked={null} />
  if (open !== 'addSize' || !picked) return null
  return <AddSize key={picked} editor={editor} frameId={picked} />
}

/**
 * The card: compact custom W × H row at top, followed by single-line preset rows grouped by channel.
 * Opened by F on the stage, it leaves focus there so tool keys still work; from the dock's Frame
 * button or a menu, it takes focus as every edit panel does.
 */
function SizesCard({ editor, picked }: { editor: Editor; picked: PickedFrame | null }) {
  const t = useMessages()
  const a = t.editor.addFrame
  const [focus] = useState(() => {
    const at = document.activeElement
    return picked !== null || (at instanceof HTMLElement && at.dataset.opens === 'addFrame')
  })
  // Add a frame is the only edit panel while it is open: as it opens, after its custom size reads
  // the frame they are on, the layers selected are let go, with their switcher tabs and small menu.
  const addingFrame = picked === null
  useEffect(() => {
    if (addingFrame && editor.selection().length > 0) editor.select([])
  }, [editor, addingFrame])
  /** Adds a frame of the size: under the preset's name when a preset gives one, else its size's. */
  const add = (size: Size, name?: string) => {
    const added = picked ? editor.addSize(picked.id, size) : editor.addFrame(size, name)
    if (added !== null) setOpen(null)
  }
  const design = editor.design()
  const pageId = picked ? design.frames[picked.id]?.pageId : undefined
  const existingSizes = new Set(
    pageId
      ? Object.values(design.frames)
          .filter((f) => f.pageId === pageId)
          .map((f) => `${f.width}x${f.height}`)
      : [],
  )
  return (
    <PanelFrame
      id={picked ? 'addSize' : 'addFrame'}
      title={picked ? format(a.addSizeTitle, { name: picked.name }) : a.title}
      focus={focus}
    >
      <div className="border-b border-line pb-2.5">
        <OwnSize start={picked ?? sizeYouAreOn(editor, design)} onAdd={add} />
      </div>
      <div className="flex flex-col gap-2.5">
        {SIZE_CHANNELS.map((channel) => (
          <section key={channel} aria-label={t.editor.sizes.channel[channel]} className="flex flex-col gap-0.5">
            <h3 className="px-1.5 pb-0.5 text-micro font-medium text-subtle">{t.editor.sizes.channel[channel]}</h3>
            <div className="flex flex-col gap-0.5" data-testid={`sizes-${channel}`}>
              {SIZE_PRESETS.filter((preset) => preset.channel === channel).map((preset) => (
                <SizeRow
                  key={preset.id}
                  size={preset}
                  name={t.editor.sizes.preset[preset.id]}
                  existing={existingSizes.has(`${preset.width}x${preset.height}`)}
                  onAdd={add}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </PanelFrame>
  )
}

/** One compact preset row: proportional mini frame outline, single-line name, and tabular dimensions. */
function SizeRow({
  size,
  name,
  existing,
  onAdd,
}: {
  size: Size & { id: string }
  name: string
  existing?: boolean
  onAdd: (size: Size, name: string) => void
}) {
  return (
    <button
      type="button"
      data-preset={size.id}
      data-existing={existing ? '' : undefined}
      onClick={() => onAdd({ width: size.width, height: size.height }, name)}
      className={cn(
        'group flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-start text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed',
        TOUCH_FIELD,
        existing && 'opacity-45 hover:opacity-80',
        FOCUS_RING,
      )}
    >
      <span aria-hidden className="grid size-4.5 shrink-0 place-items-center">
        <span
          style={shapeStyle(size)}
          className="block rounded-[2px] border-[1.5px] border-subtle transition-colors duration-[var(--chrome-fast)] group-hover:border-accent group-focus-visible:border-accent"
        />
      </span>
      <span className="min-w-0 flex-1 truncate text-caption font-medium">{name}</span>
      <SizeText size={size} short className="shrink-0 font-mono text-micro text-muted tabular-nums" />
    </button>
  )
}

/**
 * A size of your own: W × H and Add, starting at `start`. Past the limits, the side at fault has
 * the danger outline and a line under the fields names it and says why as it is typed.
 */
function OwnSize({ start, onAdd }: { start: Size; onAdd: (size: Size) => void }) {
  const t = useMessages()
  const a = t.editor.addFrame
  const [width, setWidth] = useState(() => String(start.width))
  const [height, setHeight] = useState(() => String(start.height))
  const typed = typedSize(width, height)
  const issues = typed?.issues ?? []
  const issueId = useId()
  const issueLines = useRef<HTMLDivElement>(null)
  const said = issues.map(({ side, issue }) => `${side} ${issue}`).join()
  useEffect(() => {
    if (said) issueLines.current?.scrollIntoView({ block: 'nearest' })
  }, [said])
  const field = (axis: 'width' | 'height', value: string, set: (to: string) => void) => {
    const wrong = issues.some(({ side }) => side === axis)
    return (
      <OwnSide
        axis={axis}
        value={value}
        wrong={wrong}
        describedBy={wrong ? `${issueId}-${axis}` : undefined}
        onChange={set}
      />
    )
  }
  return (
    <form
      aria-label={a.ownSize}
      data-testid="own-size"
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (typed && typed.issues.length === 0) onAdd({ width: typed.width, height: typed.height })
      }}
    >
      <div className={cn('flex items-center gap-1.5', TOUCH_GAP)}>
        {field('width', width, setWidth)}
        {field('height', height, setHeight)}
        <button
          type="submit"
          disabled={!typed || issues.length > 0}
          className={cn(
            'h-8 shrink-0 cursor-pointer rounded-lg bg-accent-solid px-3 text-caption font-semibold text-on-accent transition-colors duration-[var(--chrome-fast)] hover:bg-accent-solid-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-45',
            TOUCH_FIELD,
            FOCUS_RING,
          )}
        >
          {a.add}
        </button>
      </div>
      {issues.length > 0 && (
        <div
          ref={issueLines}
          role="alert"
          data-testid="own-size-issue"
          className="flex scroll-mb-4 flex-col gap-0.5 text-tiny text-danger"
        >
          {issues.map((at) => (
            <p key={at.side} id={`${issueId}-${at.side}`}>
              {issueText(t, at)}
            </p>
          ))}
        </div>
      )}
    </form>
  )
}

/**
 * One side of a size of your own: its letter, then the side as a number input. What is typed is
 * marked as a draft while it differs from the side as the field took the focus, so Esc throws it
 * away, back to that side, and keeps the field; with nothing typed, Esc goes on to the card.
 */
function OwnSide({
  axis,
  value,
  wrong,
  describedBy,
  onChange,
}: {
  axis: 'width' | 'height'
  value: string
  wrong: boolean
  describedBy: string | undefined
  onChange: (to: string) => void
}) {
  const a = useMessages().editor.addFrame
  const entry = useNumberInput()
  /** The side as the field took the focus; null while it doesn't have it. */
  const [atFocus, setAtFocus] = useState<string | null>(null)
  const typed = atFocus !== null && value !== atFocus
  return (
    <div {...entry.knob} className={SIZE_FIELD}>
      <span aria-hidden className="text-caption font-semibold text-subtle">
        {axis === 'width' ? a.w : a.h}
      </span>
      <NumberInput
        entry={entry}
        text={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setAtFocus(value)}
        onBlur={() => setAtFocus(null)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !typed) return
          e.stopPropagation()
          onChange(atFocus)
          entry.reselect()
        }}
        inputMode="numeric"
        autoComplete="off"
        aria-label={a[axis]}
        aria-invalid={wrong}
        aria-describedby={describedBy}
        name={axis}
        data-testid={`own-${axis}`}
        data-draft={typed ? '' : undefined}
      />
    </div>
  )
}

/** The Add size card for one frame, under its name as it is now; none once the frame is gone. */
function AddSize({ editor, frameId }: { editor: Editor; frameId: string }) {
  const { design } = useLiveDesign(editor)
  const frame = design.frames[frameId]
  if (!frame) return null
  return (
    <SizesCard editor={editor} picked={{ id: frameId, name: frame.name, width: frame.width, height: frame.height }} />
  )
}
