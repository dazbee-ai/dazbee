'use client'

// The Add a frame card. Picking the Frame tool opens it in the edit panel, and closing it, or picking
// another tool, puts the tool down. It shows the sizes as tiles three across, grouped by channel,
// each with its outlined shape, name and pixels, then W × H and Add for a size of your own, checked
// against the size limits as it is typed. A tile adds an empty frame to the shown page named after
// the tile (a TikTok video tile makes "TikTok video", though its size is a Story and Reel's), and
// Add one named after its size. A picked frame's Add size opens the same card, titled for that
// frame, where they add a frame of the size holding linked copies of its layers, under its name.
// Either is one undo step; the new frame is picked and shown, and the card closes.
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'

import type { Editor, Tool } from '@dazbee/editor'
import { SIZE_CHANNELS, SIZE_LIMITS, SIZE_PRESETS } from '@dazbee/schema'

import { editState, setOpen, useEditState } from '@/components/editor/edit-store.ts'
import { usePickedFrame } from '@/components/editor/editor-hooks.ts'
import { NumberInput, useNumberInput } from '@/components/editor/number-input.tsx'
import { SizeText } from '@/components/editor/size-text.tsx'
import { PANEL_HEADING } from '@/components/editor/styles.ts'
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

/** The longest side of a tile's outlined shape, in pixels. */
const TILE_SHAPE = 26
/**
 * A size of your own's field: its letter, then the number; its edge is the accent while it is typed
 * in, and the danger colour on a side past the limits.
 */
const SIZE_FIELD = `flex h-9.5 ${TOUCH_FIELD} min-w-0 flex-1 cursor-text items-center gap-1.5 overflow-hidden rounded-[0.625rem] border border-line bg-bg px-2.5 data-typing:border-accent has-[[aria-invalid=true]]:border-danger`

/** A size's outline, as long as a tile's shape on its long side and never thinner than a hairline box. */
const shapeStyle = ({ width, height }: Size): CSSProperties => {
  const k = TILE_SHAPE / Math.max(width, height)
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
  const { open } = useEditState()
  const frameTool = tool === 'frame'
  useEffect(() => {
    if (frameTool) setOpen('addFrame')
    else if (editState().open === 'addFrame') setOpen(null)
  }, [frameTool])
  const cardOpen = open === 'addFrame'
  const wasOpen = useRef(cardOpen)
  useEffect(() => {
    if (wasOpen.current && !cardOpen && editor?.tool() === 'frame') editor.setTool('select')
    wasOpen.current = cardOpen
  }, [cardOpen, editor])
}

/** The Add a frame card while the Frame tool is picked, or the Add size card for the picked frame. */
export function AddFramePanel({ editor }: { editor: Editor }) {
  const { open } = useEditState()
  const picked = usePickedFrame(editor)
  if (open === 'addFrame') return <SizesCard editor={editor} picked={null} />
  if (open !== 'addSize' || !picked) return null
  return <AddSize key={picked} editor={editor} frameId={picked} />
}

/**
 * The card: a note, the tiles by channel, then a size of your own, the words and fields 8 px in from
 * the title as the mock sets them. Opened by F on the stage, it leaves the focus there, so the tool
 * keys still work; from the dock's Frame button or a menu, it takes the focus as every edit panel
 * does.
 */
function SizesCard({ editor, picked }: { editor: Editor; picked: PickedFrame | null }) {
  const t = useMessages()
  const a = t.editor.addFrame
  const [focus] = useState(() => {
    const at = document.activeElement
    return picked !== null || (at instanceof HTMLElement && at.dataset.opens === 'addFrame')
  })
  // Add a frame is the only edit panel while it is open: as it opens, after its size of your own has
  // read the frame they are in, the layers selected are let go, with their switcher tabs and small menu.
  const addingFrame = picked === null
  useEffect(() => {
    if (addingFrame && editor.selection().length > 0) editor.select([])
  }, [editor, addingFrame])
  /** Adds a frame of the size: under the tile's name when a tile gives one, else its size's. */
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
      {!picked && (
        <p data-testid="add-frame-note" className="text-caption leading-[1.4] text-muted">
          {a.note}
        </p>
      )}
      {SIZE_CHANNELS.map((channel) => (
        <section key={channel} aria-label={t.editor.sizes.channel[channel]} className="flex flex-col gap-2">
          <h3 className={PANEL_HEADING}>{t.editor.sizes.channel[channel]}</h3>
          <div className="grid grid-cols-3 gap-1.5" data-testid={`sizes-${channel}`}>
            {SIZE_PRESETS.filter((preset) => preset.channel === channel).map((preset) => (
              <SizeTile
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
      <div className="border-t border-line pt-3">
        <OwnSize start={picked ?? sizeYouAreOn(editor, design)} onAdd={add} />
      </div>
    </PanelFrame>
  )
}

/** One size to add: its outlined shape, its name and its pixels. Sizes already on the page are faded. */
function SizeTile({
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
        'group flex min-h-21 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-line bg-bg px-1.5 py-2 text-center text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover active:bg-pressed',
        existing && 'opacity-45 hover:opacity-80',
        FOCUS_RING,
      )}
    >
      <span aria-hidden className="grid h-7 place-items-center">
        <span
          style={shapeStyle(size)}
          className="block rounded-[3px] border-[1.5px] border-muted transition-colors duration-[var(--chrome-fast)] group-hover:border-accent group-focus-visible:border-accent"
        />
      </span>
      <span className="max-w-full text-caption leading-[1.15] font-medium">{name}</span>
      <SizeText size={size} className="font-mono text-micro leading-none text-muted tabular-nums" />
    </button>
  )
}

/**
 * A size of your own: W × H and Add, starting at `start`. Past the limits, the side at fault has
 * the danger outline and a line under the fields names it and says why as it is typed, scrolled
 * into view, while a side within them stays plain; Add waits. Enter in a field adds as Add does.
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
  // The lines saying why come into view as they show, past the body's padding and its faded edge:
  // on a phone the sheet may end at the fields.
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
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (typed && typed.issues.length === 0) onAdd({ width: typed.width, height: typed.height })
      }}
    >
      <h3 className={PANEL_HEADING}>{a.ownSize}</h3>
      <div className={cn('flex items-center gap-2', TOUCH_GAP)}>
        {field('width', width, setWidth)}
        {field('height', height, setHeight)}
        <button
          type="submit"
          disabled={!typed || issues.length > 0}
          className={cn(
            'h-9.5 shrink-0 cursor-pointer rounded-full bg-accent-solid px-4 text-small font-semibold text-on-accent transition-colors duration-[var(--chrome-fast)] hover:bg-accent-solid-hover disabled:cursor-not-allowed disabled:opacity-45',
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
