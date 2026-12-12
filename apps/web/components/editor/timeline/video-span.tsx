'use client'

// Video filmstrip preview overlay and inline mute toggle for timeline layer rows holding a VideoPaint fill.
import { useEffect, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import type { Design, Paint, VideoPaint } from '@dazbee/schema'

import { SoundHighIcon, SoundOffIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** Finds the topmost visible VideoPaint fill on a layer, or null if the layer has none. */
export function visibleVideoFillOf(node: Design['nodes'][string]): { index: number; paint: VideoPaint } | null {
  const fills = (node.props as { fills?: readonly Paint[] }).fills
  if (!fills) return null
  for (let i = fills.length - 1; i >= 0; i -= 1) {
    const fill = fills[i]
    if (fill?.type === 'video' && fill.visible !== false) return { index: i, paint: fill }
  }
  return null
}

/** Tiled cached JPEG filmstrip frames inside a video layer's active-span bar. */
export function VideoFilmstripOverlay({ editor, assetId }: { editor: Editor; assetId: string }) {
  const [frames, setFrames] = useState<readonly string[] | null>(() => editor.media?.filmstrip(assetId) ?? null)

  useEffect(() => {
    setFrames(editor.media?.filmstrip(assetId) ?? null)
    const off = editor.media?.onFilmstrip((id) => {
      if (id === assetId) setFrames(editor.media?.filmstrip(assetId) ?? null)
    })
    return () => off?.()
  }, [editor, assetId])

  if (!frames || frames.length === 0) return null

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex overflow-hidden rounded-[5px] opacity-45"
      data-timeline-filmstrip={assetId}
    >
      {frames.map((src, index) => (
        <img key={index} src={src} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />
      ))}
      <div className="absolute inset-0 bg-gradient-to-b from-bg/20 via-transparent to-bg/25" />
    </div>
  )
}

/** Inline track-header button toggling `VideoPaint.muted` on a video layer in one undo step. */
export function VideoMuteButton({
  editor,
  nodeId,
  fills,
  fillIndex,
  muted,
  viewOnly,
}: {
  editor: Editor
  nodeId: string
  fills: readonly Paint[]
  fillIndex: number
  muted: boolean
  viewOnly: boolean
}) {
  const t = useMessages().editor.animate.timeline
  const label = muted ? t.unmuteVideo : t.muteVideo

  const toggle = () => {
    if (viewOnly) return
    const next = fills.map((fill, i) => (i === fillIndex && fill.type === 'video' ? { ...fill, muted: !muted } : fill))
    editor.session.run('node.update', { ids: [nodeId], patch: { fills: next } })
  }

  return (
    <button
      type="button"
      disabled={viewOnly}
      aria-label={label}
      aria-pressed={muted}
      title={label}
      onClick={toggle}
      className={cn(
        'grid size-5 shrink-0 cursor-pointer place-items-center rounded transition-colors disabled:cursor-default disabled:opacity-40',
        muted ? 'text-subtle hover:text-text' : 'text-muted hover:text-text',
        FOCUS_RING,
      )}
    >
      {muted ? <SoundOffIcon size={12} aria-hidden /> : <SoundHighIcon size={12} aria-hidden />}
    </button>
  )
}
