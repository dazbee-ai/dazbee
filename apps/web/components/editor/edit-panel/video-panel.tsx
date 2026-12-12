'use client'

// The Video section on the Design tab for layers with a VideoPaint fill:
// live frame/poster preview thumbnail, Fit mode, Playback speed & loop, Audio mute & volume, and Source trim In/Out.
import type { ImageFit, Paint, VideoPaint } from '@dazbee/schema'

import { FillsCard } from '@/components/editor/edit-panel/colour-panel.tsx'
import { PanelPart, Segments, SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp, NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import type { SectionProps } from '@/components/editor/edit-panel/tabs/tabs.ts'
import { factsOf, num, setVideo, videoFillOf } from '@/components/editor/edit-panel/target.ts'
import { SizeText } from '@/components/editor/size-text.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { MediaVideoIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

const FITS: readonly ImageFit[] = ['fill', 'fit', 'crop', 'tile']
const SPEEDS = ['0.5', '1', '1.5', '2'] as const
const SPEED_LABELS: Record<(typeof SPEEDS)[number], string> = {
  '0.5': '0.5×',
  '1': '1×',
  '1.5': '1.5×',
  '2': '2×',
}

/** Unified Video section: live poster/video preview, fit, playback rate, loop, audio mute/volume, and source trim. */
export function VideoSection({ target, design, workspaceId, brandId }: SectionProps) {
  const t = useMessages()
  const p = t.editor.props
  const a = t.editor.animate
  const v = a.video
  const locked = factsOf(target, design).locked.length > 0
  const video = videoFillOf(target)
  if (!video) return null

  const { paint } = video
  const name = target.names[0] || v.title
  const width = Math.round(num(target.props[0], 'width') ?? 0)
  const height = Math.round(num(target.props[0], 'height') ?? 0)
  const fills = (target.props[0]?.fills ?? []) as Paint[]
  const muted = paint.muted === true
  const rateKey = String(paint.playbackRate ?? 1) as (typeof SPEEDS)[number]
  const activeSpeed = SPEEDS.includes(rateKey) ? rateKey : '1'
  const update = (change: (now: VideoPaint) => Partial<VideoPaint>) => setVideo(target, change)
  const posterUrl = paint.posterAssetId
    ? brandPath(workspaceId, brandId, 'assets', paint.posterAssetId, 'thumbnail')
    : null
  const videoPreviewUrl = `${brandPath(workspaceId, brandId, 'assets', paint.assetId)}#t=${Math.max(0.05, paint.sourceStart ?? 0).toFixed(2)}`

  return (
    <PanelPart id="video-section" title={v.title}>
      <div className="flex flex-col gap-3" data-testid="video-section">
        <div className="flex items-center gap-3">
          <div className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface text-accent">
            {posterUrl ? (
              <img src={posterUrl} alt="" className="size-full object-cover" />
            ) : (
              <video
                src={videoPreviewUrl}
                muted
                playsInline
                preload="metadata"
                aria-hidden
                className="pointer-events-none size-full object-cover"
              />
            )}
            <span className="pointer-events-none absolute end-1 bottom-1 grid size-4 place-items-center rounded bg-media-badge text-on-media">
              <MediaVideoIcon size={10} aria-hidden />
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-small font-medium text-text">{name}</div>
            {width > 0 && height > 0 && (
              <SizeText size={{ width, height }} className="font-mono text-caption text-muted tabular-nums" />
            )}
          </div>
        </div>

        <ViewOnlyFieldset off={locked}>
          <div className={cn('flex flex-col gap-3', locked && 'opacity-40')}>
            <Segments
              name={v.fit}
              testId="video-fit"
              value={paint.fit}
              options={FITS}
              labels={v.fits}
              onSet={(fit) => update(() => ({ fit }))}
            />

            <Segments
              name={v.speed}
              testId="video-speed"
              value={activeSpeed}
              options={SPEEDS}
              labels={SPEED_LABELS}
              onSet={(next) => update(() => ({ playbackRate: Number(next) }))}
            />

            <SwitchRow name={v.loop} on={paint.loop !== false} onSet={(loop) => update(() => ({ loop }))} />

            <div className="flex flex-col gap-2.5 border-t border-line pt-2.5">
              <SwitchRow name={v.mute} on={muted} onSet={(next) => update(() => ({ muted: next }))} />
              {!muted && (
                <SliderField
                  label={v.volume}
                  name="video-volume"
                  testId="video-volume"
                  editor={target.editor}
                  value={Math.round((paint.volume ?? 1) * 100)}
                  min={0}
                  max={200}
                  step={5}
                  unit="%"
                  onSet={(val) => update(() => ({ volume: tidy(clamp(val / 100, 0, 2)) }))}
                  onEach={(fn) => update((now) => ({ volume: tidy(clamp(fn((now.volume ?? 1) * 100) / 100, 0, 2)) }))}
                />
              )}
            </div>

            <div className="flex flex-col gap-2 border-t border-line pt-2.5">
              <span className="text-micro font-medium text-muted">{v.trim}</span>
              <div className="grid grid-cols-2 gap-2">
                <NumberField
                  label={v.trimIn}
                  name="video-source-start"
                  editor={target.editor}
                  value={tidy(paint.sourceStart ?? 0)}
                  unit={a.seconds}
                  min={0}
                  max={paint.sourceEnd !== undefined ? Math.max(0, paint.sourceEnd - 0.05) : 3600}
                  step={0.1}
                  showFill={false}
                  onSet={(val) => update(() => ({ sourceStart: tidy(Math.max(0, val)) }))}
                  onEach={(fn) => update((now) => ({ sourceStart: tidy(Math.max(0, fn(now.sourceStart ?? 0))) }))}
                />
                <NumberField
                  label={v.trimOut}
                  name="video-source-end"
                  editor={target.editor}
                  value={paint.sourceEnd !== undefined ? tidy(paint.sourceEnd) : undefined}
                  placeholder={v.autoEnd}
                  unit={a.seconds}
                  min={tidy((paint.sourceStart ?? 0) + 0.05)}
                  max={3600}
                  step={0.1}
                  showFill={false}
                  onSet={(val) =>
                    update((now) => ({
                      sourceEnd: val <= (now.sourceStart ?? 0) + 0.01 ? undefined : tidy(val),
                    }))
                  }
                  onEach={(fn) =>
                    update((now) => ({
                      sourceEnd: tidy(Math.max((now.sourceStart ?? 0) + 0.05, fn(now.sourceEnd ?? 5))),
                    }))
                  }
                />
              </div>
            </div>

            {fills.length > 1 && (
              <FillsCard target={target} workspaceId={workspaceId} brandId={brandId} p={p} b={t.editor.bar} />
            )}
          </div>
        </ViewOnlyFieldset>
      </div>
    </PanelPart>
  )
}
