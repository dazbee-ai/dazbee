'use client'

// Export: the frames of one page, each with a tick, the page's starred frames ticked at first, or
// every frame when none is starred, as PNG, JPG, WebP, PDF or SVG, the first three at 1x, 2x or 3x;
// the editor's export worker draws them while the stage stays responsive. The frames are listed
// under their sections' titles (`export-frame-list.tsx`), and the ticked ones export in that order.
// One file downloads as itself, more as one zip.
import { useEffect, useRef, useState } from 'react'

import type { Editor, SupportedVideoFormats } from '@dazbee/editor'
import {
  animatedExportFits,
  DEFAULT_EXPORT_NAME,
  type Design,
  EXPORT_SCALES,
  exportFits,
  type ExportScale,
  type ExportType,
  type Frame,
  inOrder,
  isAnimatedExport,
  isFrameAnimated,
  isRasterExport,
  numberedFrameNames,
  resolveFrameTimeline,
  type TimelineFps,
} from '@dazbee/schema'

import { NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { useDesignAi, useShownPage } from '@/components/editor/editor-hooks.ts'
import { ExportCheck } from '@/components/editor/menus/export-check.tsx'
import { ExportFrameList } from '@/components/editor/menus/export-frame-list.tsx'
import {
  type ExportKind,
  ExportKindRow,
  STILL_TYPES,
  type StillExportType,
  StillMomentRow,
  type VideoExportType,
  VideoSettingsRows,
  VideoTypeRow,
} from '@/components/editor/menus/export-motion-fields.tsx'
import { exportGroups, firstTicks, shownOrder, type Ticked } from '@/components/editor/menus/export-ticks.ts'
import { pageTitle } from '@/components/editor/page-title.ts'
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { Button } from '@/components/ui/button.tsx'
import { DownloadSimpleIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { Select } from '@/components/ui/select.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

/** The scales as the Scale row's choices. */
const SCALES = EXPORT_SCALES.map(String) as readonly `${ExportScale}`[]
/** Display casing for still export file types, matching the Studio mock. */
const STILL_LABELS: Record<StillExportType, string> = {
  png: 'PNG',
  jpg: 'JPG',
  webp: 'WebP',
  pdf: 'PDF',
  svg: 'SVG',
}
/** The most frames a tooltip names before "and N more". */
const NAMED = 3
/** A name kept whole in text of either direction. */
const isolated = (text: string) => `\u2068${text}\u2069`

/** Inline option label in the Export card. */
const ROW_LABEL = 'w-17.5 shrink-0 text-tiny text-muted'
/** Studio segmented choice bar inside the Export card. */
const GROUP = 'grid flex-1 auto-cols-fr grid-flow-col gap-0.5 rounded-[0.625rem] bg-surface p-0.75'
const GROUP_ITEM = `h-7.5 ${TOUCH_FIELD} min-w-0 cursor-pointer rounded-[0.4375rem] border border-transparent px-1.5 text-label font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:text-text aria-checked:border-line aria-checked:bg-card aria-checked:font-semibold aria-checked:text-text ${FOCUS_RING}`
const INPUT = `h-9 ${TOUCH_FIELD} min-w-0 flex-1 rounded-[0.625rem] border border-line bg-bg px-2.5 font-mono text-label text-text outline-none placeholder:text-subtle focus:border-accent focus-visible:outline-none!`

/** A button that applies but has nothing to do: faded and unlit, as a disabled one looks, yet it takes the pointer. */
const GREYED = 'cursor-not-allowed opacity-50 hover:translate-y-0 active:scale-100'

function download(name: string, type: string, bytes: Uint8Array<ArrayBuffer>) {
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The download has its own copy once it starts.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * The export form, opened from the Share menu with the shown page's first ticks (`firstTicks`), or
 * from a picked frame's ⋯ with `asked`, its frame, ticked alone. Another page, picked here or shown
 * on the canvas, starts with its own first ticks.
 */
export function ExportForm({
  id,
  editor,
  design,
  asked,
  onClose,
}: {
  id: string
  editor: Editor
  design: Design
  asked?: readonly string[] | undefined
  onClose?: () => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const pages = inOrder(design.pages)
  // The page: the one picked here, or the asked frames', while it exists; else the one the canvas shows.
  const shown = useShownPage(editor)
  const ai = useDesignAi(editor)
  const aiFrames = new Set(ai?.frames.map((f) => f.frameId))
  const [chosen, setChosen] = useState<string | null>(() => (asked?.[0] && design.frames[asked[0]]?.pageId) || null)
  const thisPage = chosen && Object.hasOwn(design.pages, chosen) ? chosen : shown
  const [ticks, setTicks] = useState<{ pageId: string; ticked: Ticked }>(() => ({
    pageId: thisPage,
    ticked: asked ? new Set(asked) : firstTicks(design, thisPage, aiFrames),
  }))
  // Another page, picked here or shown on the canvas, starts again from its own first ticks.
  if (ticks.pageId !== thisPage) setTicks({ pageId: thisPage, ticked: firstTicks(design, thisPage, aiFrames) })
  const ticked = ticks.pageId === thisPage ? ticks.ticked : firstTicks(design, thisPage, aiFrames)
  const [name, setName] = useState(DEFAULT_EXPORT_NAME)
  const [kind, setKind] = useState<ExportKind>('still')
  const [stillType, setStillType] = useState<StillExportType>('png')
  const [videoType, setVideoType] = useState<VideoExportType>('mp4')
  const [quality, setQuality] = useState(90)
  const [scale, setScale] = useState<ExportScale>(1)
  const [fps, setFps] = useState<TimelineFps>(30)
  const [loop, setLoop] = useState(true)
  const [momentMode, setMomentMode] = useState<'edit' | 'live'>(() => (editor.playback.isLive() ? 'live' : 'edit'))
  const [momentAt, setMomentAt] = useState(() => Number(editor.playback.time().toFixed(1)))
  const [formats, setFormats] = useState<SupportedVideoFormats | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    let alive = true
    void editor
      .supportedVideoFormats()
      .then((supported) => {
        if (!alive) return
        setFormats(supported)
        if (!supported.mp4 && supported.webm) setVideoType((cur) => (cur === 'mp4' ? 'webm' : cur))
        else if (!supported.mp4 && !supported.webm) setVideoType('gif')
      })
      .catch(() => {
        if (!alive) return
        setFormats({ mp4: null, webm: null, gif: true, aac: false, opus: false })
        setVideoType('gif')
      })
    return () => {
      alive = false
      abortRef.current?.abort()
    }
  }, [editor])

  // The page's frames as the list shows them, each by its numbered name; the ticked ones are exported, in that order.
  const groups = exportGroups(design, thisPage)
  const names = numberedFrameNames(design, thisPage)
  const isTicked = (frameId: string) => ticked === 'all' || ticked.has(frameId)
  const frameIds = shownOrder(groups).filter(isTicked)
  const count = frameIds.length
  const type: ExportType = kind === 'video' ? videoType : stillType
  const animated = isAnimatedExport(type)
  const raster = isRasterExport(type)
  const anyAnimated = frameIds.some((frameId) => isFrameAnimated(design, frameId))
  const maxDuration = Math.max(
    0.5,
    ...frameIds.map((frameId) => resolveFrameTimeline(design.frames[frameId]?.timeline).duration),
  )
  const clampedMomentAt = Math.min(maxDuration, Math.max(0, momentAt))
  // Ticked frames too big to draw as an image/video at this scale: Export waits until they fit.
  const tooBig = animated
    ? frameIds.filter((frameId) => !animatedExportFits(design.frames[frameId] as Frame, scale))
    : raster
      ? frameIds.filter((frameId) => !exportFits(design.frames[frameId] as Frame, scale))
      : []
  const neverFit = !animated ? tooBig.filter((frameId) => !exportFits(design.frames[frameId] as Frame, 1)) : []
  const words = t.editor.exports
  const listed = (ids: readonly string[]) => {
    const named = ids.slice(0, NAMED).map((frameId) => {
      const number = names.get(frameId)?.number ?? null
      const own = design.frames[frameId]?.name ?? frameId
      return isolated(number === null ? own : `${own} ${number}`)
    })
    if (ids.length > NAMED) named.push(counted(locale, words.check.more, ids.length - NAMED))
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(named)
  }
  const tooBigWords = () =>
    animated
      ? format(words.animatedTooBig, { frames: listed(tooBig), scale: isolated(format(words.scaleValue, { scale })) })
      : neverFit.length > 0
        ? format(words.tooBigForImage, { frames: listed(neverFit) })
        : format(words.tooBig, { frames: listed(tooBig), scale: isolated(format(words.scaleValue, { scale })) })
  const waitsFor = count === 0 ? words.tickOne : tooBig.length > 0 ? tooBigWords() : null

  const choosePage = (pageId: string) => setChosen(pageId)
  const tick = (ids: readonly string[], on: boolean) => {
    const next = new Set(frameIds)
    for (const frameId of ids) {
      if (on) next.add(frameId)
      else next.delete(frameId)
    }
    setTicks({ pageId: thisPage, ticked: next })
  }

  const run = async () => {
    setError(null)
    setCancelling(false)
    const controller = new AbortController()
    abortRef.current = controller
    setProgress({ done: 0, total: animated ? Math.max(1, Math.round(maxDuration * fps)) : count })
    try {
      const file = await editor.exportFiles(
        {
          frameIds,
          type,
          quality,
          scale,
          name: name.trim() || DEFAULT_EXPORT_NAME,
          ...(animated ? { fps, loop } : {}),
          ...(!animated && anyAnimated && momentMode === 'live'
            ? { at: clampedMomentAt, atMode: 'live' as const }
            : {}),
        },
        (done, total) => setProgress({ done, total }),
        controller.signal,
      )
      if (controller.signal.aborted) return
      download(file.name, file.type, file.bytes as Uint8Array<ArrayBuffer>)
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(format(t.editor.exports.failed, { reason: reason instanceof Error ? reason.message : String(reason) }))
    } finally {
      abortRef.current = null
      setProgress(null)
      setCancelling(false)
    }
  }

  const cancelExport = () => {
    setCancelling(true)
    abortRef.current?.abort()
  }

  return (
    <div
      id={id}
      role="dialog"
      aria-labelledby={`${id}-title`}
      data-testid="export"
      className={cn(
        POPOVER,
        'absolute end-0 top-full z-30 mt-2 flex max-h-[calc(100dvh-5.5rem)] w-[21.25rem] max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto overscroll-contain p-4',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="font-display text-ctl-lg font-semibold tracking-tight">
          {t.editor.exports.title}
        </h2>
        {onClose && (
          <button
            type="button"
            data-close
            aria-label={t.editor.closePanel}
            onClick={onClose}
            className={cn(ICON_BUTTON, 'rounded-full')}
          >
            <XIcon size={15} aria-hidden />
          </button>
        )}
      </div>

      {/* Another page's frames can be the ones. */}
      {pages.length > 1 && (
        <div className="flex items-center gap-2 rounded-[0.625rem] border border-line bg-bg ps-2.5 pe-1">
          <span className="shrink-0 text-label text-muted">{t.editor.exports.page}</span>
          <Select
            name="page"
            label={t.editor.exports.page}
            value={thisPage}
            options={pages.map(([pageId, p], i) => ({
              value: pageId,
              label: pageTitle(t.editor.pages, i + 1, p.name),
            }))}
            onChange={choosePage}
            testId="export-page"
            className="h-9 min-w-0 flex-1 border-0 bg-transparent px-1 text-small font-medium"
          />
        </div>
      )}

      <div role="group" aria-label={t.editor.exports.frames} className="flex flex-col">
        <ExportFrameList
          editor={editor}
          groups={groups}
          names={names}
          isTicked={isTicked}
          onTickAll={(on) => setTicks({ pageId: thisPage, ticked: on ? 'all' : new Set() })}
          onTick={tick}
        />
      </div>

      <div className="border-t border-line" />

      <ExportKindRow kind={kind} onPick={setKind} rowLabel={ROW_LABEL} groupClass={GROUP} itemClass={GROUP_ITEM} />

      {kind === 'still' ? (
        <div className="flex items-center gap-2">
          <span className={ROW_LABEL}>{t.editor.exports.type}</span>
          <RadioGroup
            label={t.editor.exports.type}
            options={STILL_TYPES}
            value={stillType}
            onPick={setStillType}
            className={GROUP}
          >
            {STILL_TYPES.map((value) => (
              <Radio key={value} value={value} data-type={value} className={GROUP_ITEM}>
                {STILL_LABELS[value]}
              </Radio>
            ))}
          </RadioGroup>
        </div>
      ) : (
        <VideoTypeRow
          type={videoType}
          formats={formats}
          onPick={setVideoType}
          rowLabel={ROW_LABEL}
          groupClass={GROUP}
          itemClass={GROUP_ITEM}
        />
      )}

      {/* PDF and SVG are vectors, drawn at any size, so only images and videos take a scale. */}
      {(raster || animated) && (
        <div className="flex items-center gap-2">
          <span className={ROW_LABEL}>{words.scale}</span>
          <RadioGroup
            label={words.scale}
            options={SCALES}
            value={`${scale}`}
            onPick={(to) => setScale(Number(to) as ExportScale)}
            className={GROUP}
          >
            {SCALES.map((value) => (
              <Radio key={value} value={value} data-scale={value} className={GROUP_ITEM}>
                <span dir="ltr">{format(words.scaleValue, { scale: value })}</span>
              </Radio>
            ))}
          </RadioGroup>
        </div>
      )}

      {animated && (
        <VideoSettingsRows
          type={videoType}
          fps={fps}
          loop={loop}
          onFps={setFps}
          onLoop={setLoop}
          rowLabel={ROW_LABEL}
          groupClass={GROUP}
          itemClass={GROUP_ITEM}
        />
      )}

      {!animated && anyAnimated && (
        <StillMomentRow
          mode={momentMode}
          at={clampedMomentAt}
          maxDuration={maxDuration}
          onMode={setMomentMode}
          onAt={setMomentAt}
          rowLabel={ROW_LABEL}
          groupClass={GROUP}
          itemClass={GROUP_ITEM}
        />
      )}

      {(type === 'jpg' || type === 'webp') && (
        <div className="flex flex-col gap-1.5">
          <NumberField
            label={words.quality}
            name={words.quality}
            describedBy={type === 'webp' ? `${id}-lossless` : undefined}
            value={quality}
            min={1}
            max={100}
            showFill={false}
            testId="export-quality"
            onSet={(to) => setQuality(Math.round(to))}
            onEach={(change) => setQuality((now) => Math.round(Math.min(100, Math.max(1, change(now)))))}
          />
          {type === 'webp' && (
            <p id={`${id}-lossless`} className="px-0.5 text-tiny text-muted" data-testid="export-quality-hint">
              {words.lossless}
            </p>
          )}
        </div>
      )}

      <label className="flex items-center gap-2">
        <span className={ROW_LABEL}>{t.editor.exports.fileNames}</span>
        <input
          name="file-names"
          value={name}
          maxLength={200}
          spellCheck={false}
          placeholder={DEFAULT_EXPORT_NAME}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
          data-testid="export-name"
          className={INPUT}
        />
      </label>

      {waitsFor !== null && progress === null ? (
        // Greyed with nothing ticked or a frame too big, still under the pointer and the keyboard, so its tooltip says why.
        <Tooltip label={waitsFor}>
          <Button
            variant="primary"
            size="lg"
            aria-disabled="true"
            data-testid="export-run"
            className={cn('mt-1 w-full', TOUCH_FIELD, GREYED)}
          >
            <DownloadSimpleIcon size={16} aria-hidden />
            <span>{counted(locale, animated ? words.runVideo : words.run, count)}</span>
          </Button>
        </Tooltip>
      ) : progress !== null ? (
        <div className="mt-1 flex flex-col gap-2">
          <div className="flex items-center justify-between text-tiny text-muted">
            <span className="font-mono tabular-nums">
              {cancelling
                ? words.cancelling
                : format(animated ? words.encodingFrame : words.making, { done: progress.done, total: progress.total })}
            </span>
            <button
              type="button"
              disabled={cancelling}
              onClick={cancelExport}
              className="cursor-pointer font-medium text-danger hover:underline disabled:opacity-50"
            >
              {words.cancel}
            </button>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface">
            <div
              className="h-full w-full origin-left rounded-full bg-accent-solid transition-transform duration-150 rtl:origin-right"
              style={{
                transform: `scaleX(${Math.min(1, progress.done / Math.max(1, progress.total))})`,
              }}
            />
          </div>
        </div>
      ) : (
        <Button
          variant="primary"
          size="lg"
          onClick={() => void run()}
          data-testid="export-run"
          className={cn('mt-1 w-full', TOUCH_FIELD)}
        >
          <DownloadSimpleIcon size={16} aria-hidden />
          <span>{counted(locale, animated ? words.runVideo : words.run, count)}</span>
        </Button>
      )}
      <ExportCheck editor={editor} design={design} frameIds={frameIds} />
      {error && (
        <p role="alert" className="text-tiny text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
