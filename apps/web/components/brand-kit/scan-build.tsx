'use client'

// A running scan as it plays on the Brand kit page, in place of the brand core and looks it is writing: the page's own
// outline, filled in as the scan goes. The logo and colours come in once the website is read; each post and ad comes
// into focus in its place as it's found, while its source counts up; the ones set aside grey, then leave as the rest
// close up; a light passes over them while they are read; repeats stack on their design with a count; and the designs
// glide into a row a look, each row named. With reduced motion each step shows where it ends, without movement.
// Opening the page mid-scan shows the step the scan reached.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { BrandScanProgress, BrandScanStatus, ScanTile } from '@dazbee/schema'

import { GlobeIcon, type Icon, InstagramIcon, LinkedinIcon, MegaphoneIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, dirOf, format } from '@/lib/i18n/index.ts'

import { rememberTiles, type TileSpots } from './scan-build-flight.ts'
import { columnsIn, type PlacedTile, revealed, scanLayout, sourceCounts, TILE } from './scan-build-layout.ts'
import { KIT_CARD } from './scan-status.tsx'

/** A scan with no progress yet: about to read the website. */
const STARTING: BrandScanProgress = { step: 'site', colours: [], logo: null, looks: [], tiles: [] }
/** A part of the page not filled in yet. */
const OUTLINE = 'studio-shim bg-pressed'
/** How many colour swatches and voice words the outline holds places for. */
const SWATCHES = 5
const TRAITS = 4
const LABEL = 'text-caption text-muted'

const SOURCES: {
  source: ScanTile['source'] | 'site'
  Icon: Icon
}[] = [
  { source: 'site', Icon: GlobeIcon },
  { source: 'instagram', Icon: InstagramIcon },
  { source: 'meta', Icon: MegaphoneIcon },
  { source: 'linkedin', Icon: LinkedinIcon },
]

export function ScanBuild({
  workspaceId,
  brandId,
  status,
  host,
}: {
  workspaceId: string
  brandId: string
  status: BrandScanStatus
  /** The website being read, as people say it; null when the brand has none saved. */
  host: string | null
}) {
  const t = useMessages().library.kitPage.scan.build
  const locale = useLocale()
  const found = status.progress ?? STARTING
  const shown = useRevealed(found.tiles.length)
  const progress = shown < found.tiles.length ? { ...found, tiles: found.tiles.slice(0, shown) } : found
  const step = status.state === 'waiting' && !status.progress ? null : progress.step
  const picture = (place: number) =>
    brandPath(workspaceId, brandId, 'kit', 'scan', status.job ?? '', 'pictures', String(place))

  const area = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = area.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const layout = width > 0 ? scanLayout(progress, columnsIn(width)) : { tiles: [], labels: [], height: 0 }
  const flip = dirOf(locale) === 'rtl' ? -1 : 1

  // Where the designs sit, for the finished looks to glide in from when they take this place.
  useLayoutEffect(() => {
    const box = area.current?.getBoundingClientRect()
    if (!box || layout.labels.length === 0) return
    const spots: TileSpots = new Map()
    for (const { tile, x, y, state } of layout.tiles)
      if (tile.pastAdId && state === 'shown')
        spots.set(tile.pastAdId, {
          left: (flip === 1 ? box.left + x : box.right - x - TILE.width) + scrollX,
          top: box.top + y + scrollY,
          width: TILE.width,
          height: TILE.height,
        })
    rememberTiles(spots)
  })

  const counts = sourceCounts(progress.tiles)
  const kept = progress.tiles.filter((tile) => !tile.setAside)
  const designs = kept.filter((tile) => tile.lead === null).length
  const sentence =
    step === null ? t.waiting : step === 'site' ? format(t.steps.site, { site: host ?? t.theirSite }) : t.steps[step]
  const tally =
    step === 'screening'
      ? counted(locale, t.found, progress.tiles.length)
      : step === 'reading'
        ? counted(locale, t.kept, kept.length)
        : step === 'folding'
          ? counted(locale, t.designs, designs)
          : step === 'grouping' || step === 'done'
            ? counted(locale, t.looks, progress.looks.length)
            : ''
  const live = (source: (typeof SOURCES)[number]['source']) =>
    source === 'site' ? step === null || step === 'site' : step === 'collecting'

  return (
    <div data-testid="scan-build" data-step={step ?? 'waiting'} className="flex flex-col gap-4">
      <section aria-label={t.label} className={cn(KIT_CARD, 'gap-0')}>
        <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3">
          <p aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2.5 text-small text-text">
            <span aria-hidden className="relative grid size-2 shrink-0 place-items-center">
              <span className="absolute inset-0 rounded-full bg-accent motion-safe:animate-ping motion-safe:opacity-60" />
              <span className="size-2 rounded-full bg-accent" />
            </span>
            <span key={sentence} className="word-in">
              {sentence}
            </span>
          </p>
          <ul aria-label={t.sourcesLabel} className="flex flex-wrap gap-2">
            {SOURCES.map(({ source, Icon }) => (
              <li
                key={source}
                className={cn(
                  'flex h-8 items-center gap-2 rounded-full border bg-surface ps-2.5 pe-3 text-caption transition-colors duration-300',
                  live(source) ? 'border-accent text-text' : 'border-line text-muted',
                )}
              >
                <span className={cn('flex', live(source) && 'studio-shim text-accent-text')}>
                  <Icon size={15} aria-hidden />
                </span>
                {t.sources[source]}
                {source !== 'site' && (
                  <b className="min-w-[2ch] text-end font-semibold text-text tabular-nums">{counts[source]}</b>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-5 gap-y-4 sm:grid-cols-[6rem_minmax(0,1fr)] sm:gap-x-6">
          <div
            className={cn(
              'grid aspect-square place-items-center overflow-hidden rounded-[0.875rem] border border-line transition-colors duration-500',
              progress.logo === null ? OUTLINE : 'bg-white',
            )}
          >
            {progress.logo !== null && (
              <img src={picture(progress.logo)} alt={t.logo} className="word-in size-full object-contain p-2" />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <div aria-hidden className="flex flex-col gap-3 pt-1.5">
              <span className={cn('block h-5 w-[94%] rounded-row', OUTLINE)} />
              <span className={cn('block h-5 w-[62%] rounded-row', OUTLINE)} />
            </div>
            <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
              <div className="flex flex-col gap-2">
                <span className={LABEL}>{t.colours}</span>
                <ul className="flex gap-2">
                  {progress.colours.length > 0
                    ? progress.colours.map((hex, place) => (
                        <li
                          key={hex}
                          title={hex}
                          className="word-in size-10 rounded-[0.5625rem] border border-line"
                          style={{ background: hex, animationDelay: `${place * 90}ms` }}
                        >
                          <span className="sr-only">{hex}</span>
                        </li>
                      ))
                    : Array.from({ length: SWATCHES }, (_, place) => (
                        <li key={place} aria-hidden className={cn('size-10 rounded-[0.5625rem]', OUTLINE)} />
                      ))}
                </ul>
              </div>
              <div aria-hidden className="flex min-w-0 flex-col gap-2">
                <span className={LABEL}>{t.sound}</span>
                <span className="flex flex-wrap gap-1.5">
                  {Array.from({ length: TRAITS }, (_, place) => (
                    <span key={place} className={cn('block h-[1.625rem] w-[4.5rem] rounded-full', OUTLINE)} />
                  ))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="scan-looks" className={cn(KIT_CARD, 'gap-0')}>
        <h3 id="scan-looks" className="text-ctl-lg font-semibold text-text">
          {t.looksTitle}
        </h3>
        <p aria-live="polite" className="mt-1.5 min-h-[1.3em] text-small text-muted tabular-nums">
          {tally}
        </p>
        <div
          ref={area}
          aria-hidden
          className="relative mt-4 overflow-x-clip transition-[height] duration-700 ease-(--ease-out)"
          style={{ height: layout.height }}
        >
          {layout.labels.map((label) => (
            <span
              key={label.name}
              className="word-in absolute start-0 text-caption font-semibold text-text"
              style={{ top: label.y }}
            >
              {label.name}
            </span>
          ))}
          {layout.tiles.map((placed) => (
            <Tile
              key={placed.tile.key}
              placed={placed}
              src={picture(placed.tile.picture)}
              flip={flip}
              repeats={t.repeats}
            />
          ))}
          {step === 'reading' && (
            <span
              className="scan-sweep pointer-events-none absolute -inset-y-1.5 start-0 z-10 w-40 bg-[linear-gradient(90deg,transparent,var(--accent-soft)_60%,var(--accent-soft)_96%,transparent)] rtl:-scale-x-100"
              style={{ ['--sweep-to' as string]: `${flip * (width + 40)}px` }}
            />
          )}
        </div>
      </section>
    </div>
  )
}

/**
 * How many of `total` tiles the page shows: all of them on opening, and newly found ones one by one as they come, or
 * all at once with reduced motion.
 */
function useRevealed(total: number): number {
  const [shown, setShown] = useState(total)
  useEffect(() => {
    if (shown >= total) {
      if (shown > total) setShown(total)
      return
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(total)
      return
    }
    const from = shown
    const start = performance.now()
    let frame = requestAnimationFrame(function next(now) {
      const count = revealed(from, total, now - start)
      setShown(count)
      if (count < total) frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
    // Starts a reveal when more are found; each frame's count is its own.
  }, [total])
  return shown
}

/** One post or ad in the scan: its picture where the step puts it, greyed, gone or stacked, with its count. */
function Tile({
  placed,
  src,
  flip,
  repeats,
}: {
  placed: PlacedTile
  src: string
  flip: number
  /** How the count of a design and its repeats is written, `{n}` the count. */
  repeats: string
}) {
  const { x, y, state, count } = placed
  return (
    <div
      className={cn(
        'tile-in absolute start-0 top-0 overflow-hidden rounded-[0.3125rem] bg-surface outline-1 -outline-offset-1 outline-line transition-[translate,opacity,filter,box-shadow] duration-700 ease-(--ease-out)',
        state === 'aside' && 'opacity-25 grayscale',
        state === 'gone' && 'opacity-0',
        state === 'stacked' && 'shadow-[0_4px_10px_-4px_rgb(0_0_0/0.5)]',
      )}
      style={{
        width: TILE.width,
        height: TILE.height,
        translate: `${flip * x}px ${y}px`,
        zIndex: state === 'stacked' ? 1 : 2,
      }}
    >
      <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      {count > 1 && (
        <span className="absolute end-0.5 bottom-0.5 rounded-[0.25rem] bg-media-scrim px-1 py-0.5 text-[0.625em] leading-none font-semibold text-text tabular-nums">
          {format(repeats, { n: count })}
        </span>
      )}
    </div>
  )
}
