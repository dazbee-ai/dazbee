'use client'

// Retry layers: layering an AI frame's picture again, whose new layers swap in for the earlier ones as one undo step;
// and the dark notice pill over the stage, "Layers didn't finish · Try again", while a frame of the design has layers
// that failed or were interrupted, which runs the same retry on each of them.
import { useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { useDesignAi } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { Button } from '@/components/ui/button.tsx'
import { CircleNotchIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { startSaid, unfinishedFrames } from '@/lib/editor/glass-bar.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** Retrying the layers of frames: whether one is starting, why the last one didn't start, and the retry itself. */
export function useRetryLayers(editor: Editor) {
  const g = useMessages().editor.glass
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  async function retry(frameIds: string[]) {
    setBusy(true)
    setSaid(null)
    try {
      const started = await editor.makeAllEditable(frameIds)
      if (!started.ok) setSaid(g[startSaid(started)])
    } catch {
      setSaid(g.unknown)
    } finally {
      setBusy(false)
    }
  }
  return { busy, said, retry }
}

/** The notice pill over the stage while frames of the design have layers that didn't finish; none in a view-only tab. */
export function UnfinishedPill({ editor }: { editor: Editor }) {
  const viewOnly = useViewOnly()
  const ai = useDesignAi(editor)
  const { design } = useLiveDesign(editor, 'held places')
  const frames = viewOnly ? [] : unfinishedFrames(ai, design)
  if (frames.length === 0) return null
  return <Pill editor={editor} frameIds={frames} />
}

function Pill({ editor, frameIds }: { editor: Editor; frameIds: string[] }) {
  const g = useMessages().editor.glass
  const { busy, said, retry } = useRetryLayers(editor)
  return (
    <div
      role="status"
      data-testid="layers-unfinished"
      className="absolute start-1/2 top-5.5 z-30 flex h-9.5 -translate-x-1/2 items-center gap-2.5 rounded-full bg-text ps-4 pe-1 font-sans text-small text-bg rtl:translate-x-1/2"
    >
      <WarningCircleIcon size={14} aria-hidden className="shrink-0" />
      <span className="whitespace-nowrap">{said ?? g.unfinished}</span>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => void retry(frameIds)}
        className="h-7.5 font-semibold text-bg hover:bg-bg/15 hover:text-bg active:bg-bg/25 active:text-bg"
      >
        {busy && <CircleNotchIcon size={14} aria-hidden className="animate-spin" />}
        {g.tryAgain}
      </Button>
    </div>
  )
}
