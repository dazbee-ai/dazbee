'use client'

// What the stage shows of the design's AI frames over the canvas, in a tab that may change the design: on each frame
// of the shown page whose picture didn't come out, a small note centred on it, "Didn't come out", with a line saying
// what wasn't charged, or, on a frame too small on screen for it, its sign alone, which names both; and just after each
// brief's section title, the brief's pictures as small square chips. Both follow the view as it moves.
import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { useDesignAi, useShownPage } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { WarningCircleIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { briefChips, type FailedNote, failedNotes } from '@/lib/editor/ai-frame-notes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

type NoteMode = 'hidden' | 'compact' | 'whole'
type Point = { x: number; y: number }

/** The side of a brief's picture chip, in pixels. */
const CHIP = 22
/** Pixels between a section's title and its chips. */
const CHIP_GAP = 8
/** The narrowest a failed frame is on screen, in pixels, for its whole note; narrower, it shows its sign alone. */
const NOTE_WIDTH = 220

function noteTransform(at: Point | null): CSSProperties {
  return at
    ? { left: 0, top: 0, transform: `translate3d(${at.x}px, ${at.y}px, 0) translate(-50%, -50%)` }
    : { left: 0, top: 0, visibility: 'hidden' }
}

function chipsTransform(at: Point | null): CSSProperties {
  return at
    ? { left: 0, top: 0, transform: `translate3d(${at.x}px, ${at.y}px, 0)`, visibility: 'visible' }
    : { left: 0, top: 0, visibility: 'hidden' }
}

export function AiFrameNotes({
  workspaceId,
  brandId,
  editor,
}: {
  workspaceId: string
  brandId: string
  editor: Editor
}) {
  const viewOnly = useViewOnly()
  const ai = useDesignAi(editor)
  const { design } = useLiveDesign(editor, 'held places')
  const page = useShownPage(editor)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const notes = viewOnly ? [] : failedNotes(ai, design, page)
  const chips = briefChips(ai, design, page)
  return (
    <div ref={(el) => setStage(el?.parentElement ?? null)} className="contents">
      {stage && notes.map((note) => <Note key={note.frameId} editor={editor} stage={stage} note={note} />)}
      {stage &&
        chips.map(({ sectionId, assetIds }) => (
          <BriefChips
            key={sectionId}
            editor={editor}
            stage={stage}
            workspaceId={workspaceId}
            brandId={brandId}
            sectionId={sectionId}
            assetIds={assetIds}
          />
        ))}
    </div>
  )
}

/** A failed frame's note, centred on the frame imperatively as the view moves; none for a frame off the stage. */
function Note({ editor, stage, note }: { editor: Editor; stage: HTMLElement; note: FailedNote }) {
  const n = useMessages().editor.aiFrames
  const [mode, setMode] = useState<NoteMode>('hidden')
  const elRef = useRef<HTMLElement | null>(null)
  const posRef = useRef<Point | null>(null)

  useLayoutEffect(() => {
    const update = () => {
      const frame = editor.design().frames[note.frameId]
      if (!frame) {
        posRef.current = null
        setMode('hidden')
        return
      }
      const origin = stage.getBoundingClientRect()
      const start = editor.screenPoint(0, 0, note.frameId)
      const end = editor.screenPoint(frame.width, frame.height, note.frameId)
      const centre = { x: (start.x + end.x) / 2 - origin.left, y: (start.y + end.y) / 2 - origin.top }
      if (centre.x < 0 || centre.y < 0 || centre.x > origin.width || centre.y > origin.height) {
        posRef.current = null
        setMode('hidden')
        return
      }
      posRef.current = centre
      const nextMode: NoteMode = Math.abs(end.x - start.x) >= NOTE_WIDTH ? 'whole' : 'compact'
      setMode((prev) => (prev === nextMode ? prev : nextMode))
      const el = elRef.current
      if (el) {
        el.style.transform = `translate3d(${centre.x}px, ${centre.y}px, 0) translate(-50%, -50%)`
        el.style.visibility = 'visible'
      }
    }
    update()
    const stop = editor.onShown(update)
    return () => {
      stop()
    }
  }, [editor, stage, note.frameId])

  if (mode === 'hidden') return null
  const words = `${n.didntComeOut} · ${n.notCharged[note.notCharged]}`
  if (mode === 'compact')
    return (
      <span
        ref={(el) => {
          elRef.current = el
        }}
        role="img"
        data-testid="ai-failed"
        data-frame={note.frameId}
        aria-label={words}
        title={words}
        className="absolute z-10 grid size-8 place-items-center rounded-full surface-frost text-text"
        style={noteTransform(posRef.current)}
      >
        <WarningCircleIcon size={14} aria-hidden />
      </span>
    )
  return (
    <div
      ref={(el) => {
        elRef.current = el
      }}
      role="status"
      data-testid="ai-failed"
      data-frame={note.frameId}
      className="absolute z-10 flex w-max max-w-64 flex-col items-center gap-1.5 rounded-[1rem] surface-frost px-3.5 py-2.5 text-center font-sans"
      style={noteTransform(posRef.current)}
    >
      <span className="flex items-center gap-1.5 text-small text-text">
        <WarningCircleIcon size={14} aria-hidden className="shrink-0" />
        {n.didntComeOut}
      </span>
      <span className="text-tiny text-muted">{n.notCharged[note.notCharged]}</span>
    </div>
  )
}

/** A brief's picture chips beside its section title, positioned imperatively on pan/zoom without re-renders. */
function BriefChips({
  editor,
  stage,
  workspaceId,
  brandId,
  sectionId,
  assetIds,
}: {
  editor: Editor
  stage: HTMLElement
  workspaceId: string
  brandId: string
  sectionId: string
  assetIds: readonly string[]
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const posRef = useRef<Point | null>(null)

  useLayoutEffect(() => {
    const update = () => {
      const el = listRef.current
      if (!el) return
      const title = editor.titleRect(sectionId)
      if (!title) {
        posRef.current = null
        el.style.visibility = 'hidden'
        return
      }
      const origin = stage.getBoundingClientRect()
      const words = stage.querySelector(`.stage-overlay .section-title[data-section="${CSS.escape(sectionId)}"]`)
      const end = words ? words.getBoundingClientRect().right - origin.left : title.x
      const next = { x: end + CHIP_GAP, y: title.y + (title.height - CHIP) / 2 }
      posRef.current = next
      el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`
      el.style.visibility = 'visible'
    }
    update()
    const stop = editor.onShown(update)
    return () => {
      stop()
    }
  }, [editor, stage, sectionId])

  return (
    <ul
      ref={listRef}
      data-testid="brief-chips"
      data-section={sectionId}
      className="pointer-events-none absolute z-10 flex gap-1"
      style={chipsTransform(posRef.current)}
    >
      {assetIds.map((id) => (
        <li key={id} className="overflow-hidden rounded-[0.375rem] bg-hover" style={{ width: CHIP, height: CHIP }}>
          <img
            src={brandPath(workspaceId, brandId, 'assets', id, 'thumbnail')}
            alt=""
            className="size-full object-cover"
          />
        </li>
      ))}
    </ul>
  )
}
