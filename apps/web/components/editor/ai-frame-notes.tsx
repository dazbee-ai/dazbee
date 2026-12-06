'use client'

// What the stage shows of the design's AI frames over the canvas, in a tab that may change the design: on each frame
// of the shown page whose picture didn't come out, a small note centred on it, "Didn't come out", with a line saying
// what wasn't charged, or, on a frame too small on screen for it, its sign alone, which names both; and just after each
// brief's section title, the brief's pictures as small square chips. Both follow the view as it moves.
import { useEffect, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { useDesignAi } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { WarningCircleIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { briefChips, type FailedNote, failedNotes } from '@/lib/editor/ai-frame-notes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** The side of a brief's picture chip, in pixels. */
const CHIP = 22
/** Pixels between a section's title and its chips. */
const CHIP_GAP = 8
/** The narrowest a failed frame is on screen, in pixels, for its whole note; narrower, it shows its sign alone. */
const NOTE_WIDTH = 220

/**
 * A number that changes each time the stage is drawn again while `following`, so what follows the view is placed
 * again; with nothing to follow, the stage's draws render nothing here.
 */
function useMoved(editor: Editor, following: boolean): number {
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    if (!following) return
    const stop = editor.onShown(() => setMoved((n) => n + 1))
    return () => {
      stop()
    }
  }, [editor, following])
  return moved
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
  const { design } = useLiveDesign(editor)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const page = editor.shownPage()
  const notes = viewOnly ? [] : failedNotes(ai, design, page)
  const chips = briefChips(ai, design, page)
  const moved = useMoved(editor, notes.length > 0 || chips.length > 0)
  const origin = stage?.getBoundingClientRect()
  return (
    <div ref={(el) => setStage(el?.parentElement ?? null)} data-moved={moved} className="contents">
      {origin && notes.map((note) => <Note key={note.frameId} editor={editor} note={note} origin={origin} />)}
      {origin &&
        chips.map(({ sectionId, assetIds }) => {
          const title = editor.titleRect(sectionId)
          if (!title) return null
          // Just after the title's words, which may be shorter than the room the title has.
          const words = stage?.querySelector(`.stage-overlay .section-title[data-section="${CSS.escape(sectionId)}"]`)
          const end = words ? words.getBoundingClientRect().right - origin.left : title.x
          return (
            <ul
              key={sectionId}
              data-testid="brief-chips"
              data-section={sectionId}
              className="pointer-events-none absolute z-10 flex gap-1"
              style={{ left: end + CHIP_GAP, top: title.y + (title.height - CHIP) / 2 }}
            >
              {assetIds.map((id) => (
                <li
                  key={id}
                  className="overflow-hidden rounded-[0.375rem] bg-hover"
                  style={{ width: CHIP, height: CHIP }}
                >
                  <img
                    src={brandPath(workspaceId, brandId, 'assets', id, 'thumbnail')}
                    alt=""
                    className="size-full object-cover"
                  />
                </li>
              ))}
            </ul>
          )
        })}
    </div>
  )
}

/** A failed frame's note, centred on the frame as it is on the stage now; none for a frame off the stage. */
function Note({ editor, note, origin }: { editor: Editor; note: FailedNote; origin: DOMRect }) {
  const n = useMessages().editor.aiFrames
  const frame = editor.design().frames[note.frameId]
  if (!frame) return null
  const start = editor.screenPoint(0, 0, note.frameId)
  const end = editor.screenPoint(frame.width, frame.height, note.frameId)
  const centre = { x: (start.x + end.x) / 2 - origin.left, y: (start.y + end.y) / 2 - origin.top }
  if (centre.x < 0 || centre.y < 0 || centre.x > origin.width || centre.y > origin.height) return null
  const whole = Math.abs(end.x - start.x) >= NOTE_WIDTH
  const words = `${n.didntComeOut} · ${n.notCharged[note.notCharged]}`
  if (!whole)
    return (
      <span
        role="img"
        data-testid="ai-failed"
        data-frame={note.frameId}
        aria-label={words}
        title={words}
        className="absolute z-10 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full surface-frost text-text"
        style={{ left: centre.x, top: centre.y }}
      >
        <WarningCircleIcon size={14} aria-hidden />
      </span>
    )
  return (
    <div
      role="status"
      data-testid="ai-failed"
      data-frame={note.frameId}
      className="absolute z-10 flex w-max max-w-64 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 rounded-[1rem] surface-frost px-3.5 py-2.5 text-center font-sans"
      style={{ left: centre.x, top: centre.y }}
    >
      <span className="flex items-center gap-1.5 text-small text-text">
        <WarningCircleIcon size={14} aria-hidden className="shrink-0" />
        {n.didntComeOut}
      </span>
      <span className="text-tiny text-muted">{n.notCharged[note.notCharged]}</span>
    </div>
  )
}
