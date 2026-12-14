'use client'

// The 3rd inspector switcher tab ("Animate"): clean Jitter/Linear-style applied animations stack
// (with timing badges, single-shot preview, reorder, mute & remove), non-duplicated detail inspector,
// grouped preset picker, and quick timeline / linked-frames actions.
import { useEffect, useState } from 'react'

import {
  frameIdOf,
  type LayerMotion,
  type MotionClip,
  type MotionOrigin,
  type MotionPath,
  resolveFrameTimeline,
} from '@dazbee/schema'

import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf } from '@/components/editor/edit-panel/target.ts'
import { usePlayback } from '@/components/editor/timeline/use-playback.ts'
import { useViewOnly, ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretDownIcon, CaretUpIcon, CopyIcon, EyeIcon, EyeSlashIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { ClipInspector } from './clip-inspector.tsx'
import {
  buildMotionPathPreset,
  ClipPicker,
  defaultClipFor,
  type PathPresetId,
  type PickerCategory,
} from './clip-picker.tsx'
import { CLIP_TONE, ClipKindGlyph } from './motion-glyphs.tsx'
import { MotionPathInspector } from './motion-path-inspector.tsx'

type InspectTarget = { kind: 'clip'; id: string } | { kind: 'path' } | null

function clipLabel(clip: MotionClip, t: ReturnType<typeof useMessages>['editor']['animate']): string {
  if (clip.kind === 'enter') return t.enterStyles[clip.style]
  if (clip.kind === 'loop') return t.loopStyles[clip.style]
  if (clip.kind === 'exit') return t.exitStyles[clip.style]
  return t.transform
}

export function AnimateSection({ target, design }: SectionProps) {
  const t = useMessages()
  const a = t.editor.animate
  const viewOnly = useViewOnly()
  const locked = factsOf(target, design).locked.length > 0
  const disabled = viewOnly || locked
  const { editor, ids } = target
  const primaryId = ids[0]
  const primaryNode = primaryId ? design.nodes[primaryId] : undefined
  const frameId = primaryId ? frameIdOf(design, primaryId) : null
  const frame = frameId ? design.frames[frameId] : undefined
  const timeline = resolveFrameTimeline(frame?.timeline)
  const motion = primaryNode?.props.motion
  const clips = motion?.clips ?? []
  const path = motion?.path
  const isText = primaryNode?.type === 'text'

  const playback = usePlayback(editor)
  const [category, setCategory] = useState<PickerCategory>('enter')
  const [inspecting, setInspecting] = useState<InspectTarget>(null)

  // Synchronize with timeline clip selection when a user clicks a clip pill on the timeline.
  useEffect(() => {
    if (disabled) return
    const selId = playback.selectedClipId
    if (!selId) return
    if (selId === '__path__' && path) {
      setInspecting({ kind: 'path' })
      return
    }
    if (clips.some((c) => c.id === selId)) {
      setInspecting({ kind: 'clip', id: selId })
    }
  }, [disabled, playback.selectedClipId, clips, path])

  // Stop any hover preview when unmounting, switching layer, or pressing Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') editor.playback.stopHoverPreview()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      editor.playback.stopHoverPreview()
    }
  }, [editor, primaryId])

  if (!primaryId || !primaryNode || !frameId || !frame) return null

  const activeClip = inspecting?.kind === 'clip' ? (clips.find((c) => c.id === inspecting.id) ?? null) : null
  const inspectingPath = inspecting?.kind === 'path' && path !== undefined

  const runGrouped = (fn: () => void) => {
    const end = ids.length > 1 ? editor.beginGesture() : null
    try {
      fn()
    } finally {
      end?.()
    }
  }

  const openClip = (clipId: string) => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    setInspecting({ kind: 'clip', id: clipId })
    editor.playback.setSelectedClip(clipId)
  }

  const openPath = () => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    setInspecting({ kind: 'path' })
    editor.playback.setSelectedClip('__path__')
  }

  const closeInspect = () => {
    editor.playback.stopHoverPreview()
    setInspecting(null)
    editor.playback.setSelectedClip(null)
  }

  const previewClipOnce = (clip: MotionClip) => {
    editor.playback.startHoverPreview(frameId, primaryId, clip)
  }

  const upsertClip = (clip: MotionClip) => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    runGrouped(() => {
      for (const id of ids) {
        editor.session.run('node.upsertClip', { id, clip })
      }
    })
  }

  const deleteClip = (clipId: string) => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    const primaryClip = clips.find((c) => c.id === clipId)
    runGrouped(() => {
      for (const id of ids) {
        const layerClips = design.nodes[id]?.props.motion?.clips ?? []
        const match =
          layerClips.find((c) => c.id === clipId) ??
          (primaryClip && primaryClip.kind !== 'transform'
            ? layerClips.find((c) => c.kind === primaryClip.kind && c.style === primaryClip.style)
            : undefined)
        if (match) editor.session.run('node.deleteClip', { id, clipId: match.id })
      }
    })
    if (inspecting?.kind === 'clip' && inspecting.id === clipId) closeInspect()
  }

  const reorderClip = (index: number, delta: -1 | 1) => {
    if (disabled) return
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= clips.length) return
    const order = clips.map((c) => c.id)
    const [moved] = order.splice(index, 1)
    if (!moved) return
    order.splice(nextIdx, 0, moved)
    editor.session.run('node.reorderClips', { id: primaryId, clipIds: order })
  }

  const updateMotion = (mutate: (current: LayerMotion) => LayerMotion | null) => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    runGrouped(() => {
      for (const id of ids) {
        const node = design.nodes[id]
        if (!node) continue
        const current: LayerMotion = node.props.motion ?? { clips: [] }
        editor.session.run('node.setMotion', { ids: [id], motion: mutate(current) })
      }
    })
  }

  const addOrSwapStyle = (kind: 'enter' | 'loop' | 'exit', style: string) => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    const existing = clips.find((c) => c.kind === kind && c.style === style)
    if (existing) {
      openClip(existing.id)
      return
    }
    const id = `${kind}-${crypto.randomUUID().slice(0, 8)}`
    const next = defaultClipFor(kind, style, timeline.duration, id)
    upsertClip(next)
    openClip(id)
  }

  const addTransform = () => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    const id = `move-${crypto.randomUUID().slice(0, 8)}`
    const next = defaultClipFor('transform', 'transform', timeline.duration, id)
    upsertClip(next)
    openClip(id)
  }

  const addPath = (preset: PathPresetId) => {
    if (disabled) return
    editor.playback.stopHoverPreview()
    const span = Math.round(frame.width * 0.28)
    const nextPath = buildMotionPathPreset(preset, span, timeline.duration)
    updateMotion((cur) => ({ ...cur, path: nextPath }))
    openPath()
  }

  const linked = editor.linkedMenu()
  const showCopyLinked = !viewOnly && linked !== null && linked.frames > 0
  const copyLinkedReady = linked?.motion === 'ready'
  const copyLinkedWhy = linked && linked.motion !== 'ready' ? t.editor.bar.linked.why[linked.motion] : null
  const appliedCount = clips.length + (path ? 1 : 0)
  const hasAnyMotion = appliedCount > 0

  return (
    <ViewOnlyFieldset off={locked}>
      <div className="flex flex-col" data-testid="animate-tab">
        {ids.length > 1 && (
          <div className="border-b border-line px-3 py-2">
            <p className="rounded-md bg-field px-2.5 py-1.5 text-micro font-medium text-muted">
              {format(a.multiLayerNote, { n: ids.length })}
            </p>
          </div>
        )}

        {activeClip ? (
          <ClipInspector
            clip={activeClip}
            origin={motion?.origin}
            isText={isText}
            frameWidth={frame.width}
            frameHeight={frame.height}
            editor={editor}
            onBack={closeInspect}
            onPreview={() => previewClipOnce(activeClip)}
            onChange={upsertClip}
            onOriginChange={(origin: MotionOrigin | undefined) =>
              updateMotion((cur) => {
                const next = { ...cur }
                if (origin) next.origin = origin
                else delete next.origin
                return next
              })
            }
            onDelete={() => deleteClip(activeClip.id)}
          />
        ) : inspectingPath && path ? (
          <MotionPathInspector
            path={path}
            editor={editor}
            onBack={closeInspect}
            onChange={(nextPath: MotionPath) => updateMotion((cur) => ({ ...cur, path: nextPath }))}
            onDelete={() => {
              updateMotion((cur) => {
                const next = { ...cur }
                delete next.path
                return next
              })
              closeInspect()
            }}
          />
        ) : (
          <>
            {hasAnyMotion && (
              <div className="flex flex-col gap-3 border-b border-line ps-4 pe-3.5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-caption font-semibold text-text">{a.applied}</span>
                  <span className="font-mono text-micro text-muted tabular-nums">
                    {appliedCount === 1 ? '1 clip' : `${appliedCount} clips`}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5" role="list" aria-label={a.applied}>
                  {clips.map((clip, index) => {
                    const tone = CLIP_TONE[clip.kind]
                    const muted = clip.disabled === true
                    const range = format(a.timeRange, {
                      start: clip.start.toFixed(1),
                      end: Math.min(timeline.duration, clip.start + clip.duration).toFixed(1),
                    })
                    return (
                      <div
                        key={clip.id}
                        role="listitem"
                        className={cn(
                          'group/row flex h-9 items-center gap-2 rounded-md border border-transparent bg-field ps-2 pe-1.5 transition-colors duration-150 hover:border-line-strong hover:bg-hover',
                          muted && 'opacity-55',
                        )}
                      >
                        <button
                          type="button"
                          data-applied-clip={clip.id}
                          onClick={() => openClip(clip.id)}
                          className={cn(
                            'flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm py-0.5 text-start',
                            FOCUS_RING,
                          )}
                        >
                          <span
                            className={cn('grid size-5.5 shrink-0 place-items-center rounded-sm border', tone.chip)}
                          >
                            <ClipKindGlyph kind={clip.kind} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-caption font-medium text-text">
                            {clipLabel(clip, a)}
                          </span>
                          <span className="shrink-0 font-mono text-micro text-muted tabular-nums">{range}</span>
                        </button>

                        {!disabled && muted && (
                          <span
                            aria-hidden
                            className="grid size-6 shrink-0 place-items-center text-muted group-focus-within/row:hidden group-hover/row:hidden"
                          >
                            <EyeSlashIcon size={12} />
                          </span>
                        )}

                        {!disabled && (
                          <div className="flex max-w-0 shrink-0 items-center gap-0.5 overflow-hidden opacity-0 transition-opacity group-focus-within/row:max-w-28 group-focus-within/row:opacity-100 group-hover/row:max-w-28 group-hover/row:opacity-100 [@media(hover:none)]:max-w-none [@media(hover:none)]:opacity-100">
                            {clips.length > 1 && ids.length === 1 && (
                              <>
                                <Tooltip label={a.moveUp}>
                                  <button
                                    type="button"
                                    aria-label={a.moveUp}
                                    disabled={index === 0}
                                    onClick={() => reorderClip(index, -1)}
                                    className={cn(
                                      'grid size-5 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-30',
                                      FOCUS_RING,
                                    )}
                                  >
                                    <CaretUpIcon size={11} aria-hidden />
                                  </button>
                                </Tooltip>
                                <Tooltip label={a.moveDown}>
                                  <button
                                    type="button"
                                    aria-label={a.moveDown}
                                    disabled={index === clips.length - 1}
                                    onClick={() => reorderClip(index, 1)}
                                    className={cn(
                                      'grid size-5 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-30',
                                      FOCUS_RING,
                                    )}
                                  >
                                    <CaretDownIcon size={11} aria-hidden />
                                  </button>
                                </Tooltip>
                              </>
                            )}

                            <Tooltip label={muted ? a.unmuteClip : a.muteClip}>
                              <button
                                type="button"
                                aria-label={muted ? a.unmuteClip : a.muteClip}
                                aria-pressed={muted}
                                onClick={() =>
                                  upsertClip(muted ? { ...clip, disabled: undefined } : { ...clip, disabled: true })
                                }
                                className={cn(
                                  'grid size-6 cursor-pointer place-items-center rounded-md text-muted transition-[color,background-color,transform] duration-150 hover:bg-hover hover:text-text active:scale-95',
                                  FOCUS_RING,
                                )}
                              >
                                {muted ? <EyeSlashIcon size={12} aria-hidden /> : <EyeIcon size={12} aria-hidden />}
                              </button>
                            </Tooltip>

                            <Tooltip label={a.deleteClip}>
                              <button
                                type="button"
                                aria-label={a.deleteClip}
                                onClick={() => deleteClip(clip.id)}
                                className={cn(
                                  'grid size-6 cursor-pointer place-items-center rounded-md text-muted transition-[color,background-color,transform] duration-150 hover:bg-hover hover:text-danger active:scale-95',
                                  FOCUS_RING,
                                )}
                              >
                                <TrashIcon size={12} aria-hidden />
                              </button>
                            </Tooltip>
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {path && (
                    <div
                      role="listitem"
                      className="group/row flex h-9 items-center gap-2 rounded-md border border-transparent bg-field ps-2 pe-1.5 transition-colors duration-150 hover:border-line-strong hover:bg-hover"
                    >
                      <button
                        type="button"
                        data-applied-path
                        onClick={openPath}
                        className={cn(
                          'flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm py-0.5 text-start',
                          FOCUS_RING,
                        )}
                      >
                        <span
                          className={cn(
                            'grid size-5.5 shrink-0 place-items-center rounded-sm border',
                            CLIP_TONE.path.chip,
                          )}
                        >
                          <ClipKindGlyph kind="path" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-caption font-medium text-text">
                          {a.path.title}
                        </span>
                        <span className="shrink-0 font-mono text-micro text-muted tabular-nums">
                          {format(a.timeRange, {
                            start: path.start.toFixed(1),
                            end: Math.min(timeline.duration, path.start + path.duration).toFixed(1),
                          })}
                        </span>
                      </button>
                      {!disabled && (
                        <Tooltip label={a.path.remove}>
                          <button
                            type="button"
                            aria-label={a.path.remove}
                            onClick={() =>
                              updateMotion((cur) => {
                                const next = { ...cur }
                                delete next.path
                                return next
                              })
                            }
                            className={cn(
                              'grid max-w-0 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-md text-muted opacity-0 transition-[color,background-color,transform,opacity] duration-150 group-focus-within/row:size-6 group-focus-within/row:max-w-6 group-focus-within/row:opacity-100 group-hover/row:size-6 group-hover/row:max-w-6 group-hover/row:opacity-100 hover:bg-hover hover:text-danger active:scale-95 [@media(hover:none)]:size-6 [@media(hover:none)]:max-w-6 [@media(hover:none)]:opacity-100',
                              FOCUS_RING,
                            )}
                          >
                            <TrashIcon size={12} aria-hidden />
                          </button>
                        </Tooltip>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="ps-4 pe-3.5 py-4">
              <ClipPicker
                category={category}
                onCategoryChange={setCategory}
                isText={isText}
                viewOnly={disabled}
                motion={motion}
                frameDuration={timeline.duration}
                onAddStyle={addOrSwapStyle}
                onAddTransform={addTransform}
                onAddPath={addPath}
                onHoverPreview={(clip) => editor.playback.startHoverPreview(frameId, primaryId, clip)}
                onHoverEnd={() => editor.playback.stopHoverPreview()}
              />
            </div>
          </>
        )}

        {showCopyLinked && (
          <div className="flex flex-col gap-2 border-t border-line ps-4 pe-3.5 py-4">
            <Tooltip label={copyLinkedWhy ?? a.copyToLinked}>
              <button
                type="button"
                disabled={!copyLinkedReady}
                data-testid="animate-copy-linked"
                onClick={() => editor.perform('motionToLinked')}
                className={cn(
                  'flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-transparent bg-field text-caption font-medium text-text transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-line-strong hover:bg-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45',
                  FOCUS_RING,
                )}
              >
                <CopyIcon size={13} aria-hidden />
                <span>{a.copyToLinked}</span>
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </ViewOnlyFieldset>
  )
}
