'use client'

// Frame-level one-click Choreography section in the picked frame's inspector panel.
import { useEffect, useState } from 'react'

import { linkedFrames } from '@dazbee/doc'
import { CHOREOGRAPHY_STYLES } from '@dazbee/renderer'
import { type ChoreographyStyleId, frameIdOf, hasLayerMotion, isFrameAnimated } from '@dazbee/schema'

import { PanelPart } from '@/components/editor/edit-panel/fields.tsx'
import type { FrameSectionProps } from '@/components/editor/edit-panel/frame/types.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { CopyIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { ChoreographyGlyph } from './motion-glyphs.tsx'

export function FrameMotionSection({ editor, design, frameId }: FrameSectionProps) {
  const f = useMessages().editor.animate.frame
  const viewOnly = useViewOnly()
  const frame = design.frames[frameId]
  const [appliedStyle, setAppliedStyle] = useState<ChoreographyStyleId | null>(null)
  useEffect(() => {
    setAppliedStyle(null)
  }, [frameId])
  if (!frame) return null

  const linkedCount = linkedFrames(design, frameId).length
  const animated = isFrameAnimated(design, frameId)
  const clearableLayerIds = Object.entries(design.nodes)
    .filter(([id, node]) => frameIdOf(design, id) === frameId && !node.lock?.style && hasLayerMotion(node.props.motion))
    .map(([id]) => id)
  const shownApplied = animated ? appliedStyle : null

  const applyChoreography = (style: ChoreographyStyleId) => {
    if (viewOnly) return
    editor.session.run('frame.applyChoreography', { frameId, style })
    setAppliedStyle(style)
    editor.playback.setActiveFrame(frameId)
    editor.playback.jumpStart()
    editor.playback.play('frame')
  }

  const clearFrameAnimation = () => {
    if (viewOnly || clearableLayerIds.length === 0) return
    editor.playback.stop()
    editor.session.run('node.setMotion', { ids: clearableLayerIds, motion: null })
    setAppliedStyle(null)
  }

  return (
    <PanelPart id="frame-motion" title={f.title}>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-2">
          <span className="text-caption font-medium text-muted">{f.choreograph}</span>
          <div className="grid grid-cols-2 gap-2" data-testid="frame-choreography-grid">
            {CHOREOGRAPHY_STYLES.map((meta) => {
              const active = shownApplied === meta.id
              return (
                <button
                  key={meta.id}
                  type="button"
                  disabled={viewOnly}
                  data-choreography={meta.id}
                  aria-pressed={active}
                  onClick={() => applyChoreography(meta.id)}
                  className={cn(
                    'preset-tile group/card flex h-16 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border px-2 transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45',
                    active
                      ? 'border-accent bg-accent-soft text-accent-text'
                      : 'border-transparent bg-field text-muted hover:border-line-strong hover:bg-hover hover:text-text',
                    FOCUS_RING,
                  )}
                >
                  <ChoreographyGlyph styleId={meta.id} active={active} />
                  <span className="max-w-full truncate text-caption font-medium">{f.styles[meta.id]}</span>
                </button>
              )
            })}
          </div>
        </div>

        {!viewOnly && (linkedCount > 0 || clearableLayerIds.length > 0) && (
          <div className="flex flex-col gap-1.5 pt-0.5">
            {linkedCount > 0 && (
              <button
                type="button"
                data-testid="frame-copy-motion-linked"
                onClick={() => editor.session.run('frame.copyTimelineToLinked', { frameId })}
                className={cn(
                  'flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-transparent bg-field text-caption font-medium text-text transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-line-strong hover:bg-hover active:scale-[0.98]',
                  FOCUS_RING,
                )}
              >
                <CopyIcon size={13} aria-hidden />
                <span>{f.copyToSizes}</span>
              </button>
            )}
            {clearableLayerIds.length > 0 && (
              <button
                type="button"
                data-testid="frame-clear-motion"
                onClick={clearFrameAnimation}
                className={cn(
                  'flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md text-caption font-medium text-muted transition-[color,background-color,transform] duration-150 hover:bg-hover hover:text-danger active:scale-[0.98]',
                  FOCUS_RING,
                )}
              >
                <TrashIcon size={13} aria-hidden />
                <span>{f.clearAnimation}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </PanelPart>
  )
}
