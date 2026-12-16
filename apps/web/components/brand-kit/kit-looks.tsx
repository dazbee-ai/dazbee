'use client'

// The brand's looks on the Brand kit page: what the page says of them, the share of the brand's paid ads each holds,
// and one row per look, most paid ads first, with its name, share, designs, a strip of its ads and its On/Off switch.
// Opening a row shows what the look is and its layouts, each with its ads in rows, tagged as an ad with its days or a post,
// how many more versions each has, and a button that removes it from the kit, or puts it back. When ads were removed
// or put back since the looks were made, a notice offers to rebuild them, saying when the next rebuild may start once
// the day's is used, and says for a few seconds once they are rebuilt. A Reviewer sees the looks with nothing to change.
import { useId, useLayoutEffect, useRef, useState } from 'react'

import type { KitLooksView, LookPastAdView } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { ArrowsClockwiseIcon, CaretRightIcon, InfoIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import {
  adTag,
  designsLeft,
  layoutDesigns,
  looksInOrder,
  looksNotice,
  type OrderedLook,
  paidAdsOf,
  peekOf,
  type ShownLooks,
} from './kit-looks-shown.ts'
import { flyIn } from './scan-build-flight.ts'
import { KIT_CARD, nextWords } from './scan-status.tsx'

/** What the person may change: left out for a member who may only view the looks. */
export interface LooksChanges {
  setOff: (lookId: string, off: boolean) => Promise<string | null>
  remove: (pastAdId: string, removed: boolean) => Promise<string | null>
  rebuild: () => Promise<string | null>
  rebuilding: boolean
  justRebuilt: boolean
}

/** A share as a whole percent. */
const percent = (share: number) => `${Math.round(share * 100)}%`

/** A look switched off: its ads and words faded. */
const OFF_FADE = 'transition-[opacity,filter] duration-300'

export function KitLooks({
  workspaceId,
  brandId,
  view,
  changes,
}: {
  workspaceId: string
  brandId: string
  view: KitLooksView & { looks: ShownLooks }
  changes?: LooksChanges | undefined
}) {
  const t = useMessages().library.kitPage.looks
  const locale = useLocale()
  // Fresh from a scan that just played, its designs glide in from where the scan left them.
  const section = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (section.current) flyIn(section.current)
  }, [])
  const [error, setError] = useState<string | null>(null)
  const { looks } = view
  const designs = new Map(view.designs.map((design) => [design.id, design]))
  const ordered = looksInOrder(looks)
  const paid = paidAdsOf(looks)
  const notice = looksNotice(looks)
  const thumbnail = (design: LookPastAdView) => brandPath(workspaceId, brandId, 'assets', design.assetId, 'thumbnail')
  const said = (reason: string | null) => setError(reason && format(t.failed, { reason }))
  // The looks of paid ads, for the share bar: a look made of posts only holds none of them.
  const sharing = ordered.filter(({ look }) => look.ads > 0)
  // A wait that has passed, on a page left open, holds nothing back.
  const { nextAt } = view.rebuild
  const waiting = !changes?.rebuilding && nextAt !== null && Date.parse(nextAt) > Date.now()
  const waitWords = waiting ? nextWords(locale, nextAt) : null
  const rebuildLabel = changes?.rebuilding
    ? t.rebuilding
    : waiting
      ? waitWords
        ? format(t.rebuildAt, { when: waitWords })
        : t.rebuildTomorrow
      : t.rebuild

  return (
    <section ref={section} aria-labelledby="kit-looks" data-testid="kit-looks" className={cn(KIT_CARD, 'rise gap-0')}>
      <h3 id="kit-looks" className="text-ctl-lg font-semibold text-text">
        {t.title}
      </h3>
      <p className="mt-1.5 max-w-[70ch] text-small text-muted">
        {notice === 'none' ? t.none : paid === 0 ? `${t.lead} ${t.fromPosts}` : t.lead}
      </p>
      {changes && looks.stale && (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-row border border-warn-line bg-warn-soft py-2.5 ps-3.5 pe-2.5"
        >
          <InfoIcon size={18} aria-hidden className="shrink-0 text-warn-text" />
          <p className="min-w-0 flex-1 text-small text-text">{t.stale}</p>
          <Button
            variant="secondary"
            size="sm"
            disabled={changes.rebuilding || waiting}
            onClick={() => void changes.rebuild().then(said)}
          >
            <ArrowsClockwiseIcon size={15} aria-hidden className={cn(changes.rebuilding && 'animate-spin')} />
            {rebuildLabel}
          </Button>
        </div>
      )}
      {changes?.justRebuilt && !looks.stale && (
        <p role="status" className="mt-4 text-small text-text">
          {t.rebuilt}
        </p>
      )}
      {looks.backOn.length > 0 && (
        <p role="status" className="mt-4 flex items-start gap-2.5 text-small text-text">
          <InfoIcon size={18} aria-hidden className="mt-px shrink-0 text-accent-text" />
          {format(t.backOn, { names: looks.backOn.join(', ') })}
        </p>
      )}
      {notice === 'all-off' && <p className="mt-4 text-small text-text">{t.allOff}</p>}
      {paid > 0 && (
        <div className="mt-5 flex flex-col gap-2.5">
          <div aria-hidden className="flex h-2.5 max-w-[40rem] gap-0.5 overflow-hidden rounded-full">
            {sharing.map(({ look, colour, off }) => (
              <i
                key={look.id}
                className="block h-full transition-opacity duration-300"
                style={{ flexGrow: look.adShare, background: colour, opacity: off ? 0.2 : 1 }}
              />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-tiny text-muted">
            <li>{counted(locale, t.share, paid)}</li>
            {sharing.map(({ look, colour }) => (
              <li key={look.id} className="inline-flex items-center gap-1.5">
                <i aria-hidden className="inline-block size-2 rounded-[2px]" style={{ background: colour }} />
                {look.name} <span className="tabular-nums">{percent(look.adShare)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {ordered.length > 0 && (
        <ul className="mt-4 flex flex-col">
          {ordered.map((entry) => (
            <LookRow
              key={entry.look.id}
              entry={entry}
              paid={paid}
              designs={designs}
              thumbnail={thumbnail}
              changes={changes}
              said={said}
            />
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-3 text-tiny text-danger">
          {error}
        </p>
      )}
    </section>
  )
}

/** One look: its row, which opens to show what it is and its layouts. */
function LookRow({
  entry: { look, colour, off },
  paid,
  designs,
  thumbnail,
  changes,
  said,
}: {
  entry: OrderedLook
  paid: number
  designs: ReadonlyMap<string, LookPastAdView>
  thumbnail: (design: LookPastAdView) => string
  changes: LooksChanges | undefined
  said: (reason: string | null) => void
}) {
  const t = useMessages().library.kitPage.looks
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const body = useId()
  const meta = [
    paid === 0 ? null : look.ads === 0 ? t.postsOnly : format(t.adShare, { share: percent(look.adShare) }),
    counted(locale, t.designs, designsLeft(look, designs)),
  ].filter(Boolean)
  return (
    <li data-look={look.id} data-off={off || undefined} className="border-t border-line first:border-t-0">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen(!open)}
          className={cn(
            'group grid min-w-0 flex-1 cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3 py-4 text-start md:grid-cols-[1.25rem_17rem_minmax(0,1fr)] md:gap-x-4',
            FOCUS_RING,
          )}
        >
          <CaretRightIcon
            size={16}
            aria-hidden
            className={cn(
              'text-muted transition-transform duration-300 ease-(--ease-out) group-hover:text-text rtl:-scale-x-100',
              open && 'rotate-90 rtl:rotate-90',
            )}
          />
          <span className={cn('flex min-w-0 flex-col gap-0.5', OFF_FADE, off && 'opacity-55')}>
            <span className="flex min-w-0 items-baseline gap-2 text-body font-semibold text-text">
              <i
                aria-hidden
                className="inline-block size-2.5 shrink-0 translate-y-[-1px] rounded-[3px]"
                style={{ background: colour }}
              />
              <span className="line-clamp-2">{look.name}</span>
            </span>
            <span className="text-caption text-muted tabular-nums">{meta.join(' · ')}</span>
          </span>
          <span
            aria-hidden
            className={cn(
              'col-span-full flex gap-2 overflow-hidden [mask-image:linear-gradient(90deg,#000_85%,transparent)] transition-opacity duration-300 md:col-span-1 rtl:[mask-image:linear-gradient(270deg,#000_85%,transparent)]',
              open ? 'opacity-0 max-md:hidden' : off ? 'opacity-40 grayscale' : '',
            )}
          >
            {peekOf(look, designs).map((design) => (
              <img
                key={design.id}
                data-past-ad={design.id}
                src={thumbnail(design)}
                alt=""
                loading="lazy"
                className="aspect-[4/5] w-[3.25rem] shrink-0 rounded-[0.375rem] bg-surface object-cover md:w-[4.125rem]"
              />
            ))}
          </span>
        </button>
        <LookSwitch
          look={look.name}
          off={off}
          disabled={!changes}
          onChange={(to) => void changes?.setOff(look.id, to).then(said)}
        />
      </div>
      <div
        id={body}
        inert={!open}
        className={cn(
          'grid transition-[grid-template-rows] duration-500 ease-(--ease-out)',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={cn('flex flex-col gap-5 pb-6 md:ps-8', OFF_FADE, off && 'opacity-45 grayscale')}>
            <p className="max-w-[76ch] text-small text-muted">{look.card.look}</p>
            {look.layouts.map((layout) => {
              const shown = layoutDesigns(layout, designs)
              if (shown.length === 0) return null
              const live = shown.filter((design) => !design.removed).length
              return (
                <div key={layout.name} className="flex min-w-0 flex-col gap-2">
                  <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <span className="text-small font-semibold text-text">{layout.name}</span>
                    <span className="text-tiny text-muted">
                      {counted(locale, t.designs, live)} · {layout.for_what}
                    </span>
                  </p>
                  <ul className="flex flex-wrap gap-2.5">
                    {shown.map((design, at) => (
                      <AdTile
                        key={design.id}
                        design={design}
                        place={{ n: at + 1, count: shown.length, layout: layout.name }}
                        src={thumbnail(design)}
                        remove={changes && ((to) => void changes.remove(design.id, to).then(said))}
                      />
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </li>
  )
}

/** A look's On/Off switch: on means new drafts may use it. */
function LookSwitch({
  look,
  off,
  disabled,
  onChange,
}: {
  look: string
  off: boolean
  disabled: boolean
  onChange: (off: boolean) => void
}) {
  const t = useMessages().library.kitPage.looks
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!off}
      aria-label={format(t.use, { look })}
      disabled={disabled}
      onClick={() => onChange(!off)}
      className={cn(
        'group flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full py-1 ps-1 text-caption text-muted disabled:cursor-default',
        FOCUS_RING,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'relative h-5 w-[2.125rem] rounded-full transition-colors duration-200',
          off ? 'bg-pressed' : 'bg-accent-solid',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 start-0.5 size-4 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition-transform duration-300 ease-(--ease-out)',
            !off && 'translate-x-3.5 rtl:-translate-x-3.5',
          )}
        />
      </span>
      <span aria-hidden className="w-6">
        {off ? t.off : t.on}
      </span>
    </button>
  )
}

/** One design in a layout's strip: its picture, its tag, how many more versions it has, and Remove or Put back. */
function AdTile({
  design,
  place,
  src,
  remove,
}: {
  design: LookPastAdView
  /** Where it is in its layout's strip, for the remove button's label. */
  place: { n: number; count: number; layout: string }
  src: string
  remove?: ((removed: boolean) => void) | undefined
}) {
  const t = useMessages().library.kitPage.looks
  const locale = useLocale()
  const tag = adTag(design)
  const words = tag.kind === 'post' ? t.post : tag.days === null ? t.ad : counted(locale, t.adDays, tag.days)
  return (
    <li className="group relative flex w-[7.5rem] shrink-0 flex-col gap-1.5">
      <div className="relative aspect-[4/5] overflow-hidden rounded-[0.5rem] bg-surface outline outline-1 -outline-offset-1 outline-line">
        {design.link ? (
          <a
            href={design.link}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={tag.kind === 'post' ? t.openPost : t.open}
            className={FOCUS_RING}
          >
            <Picture src={src} removed={design.removed} />
          </a>
        ) : (
          <Picture src={src} removed={design.removed} />
        )}
        {!design.removed && (
          <span className="pointer-events-none absolute start-1.5 bottom-1.5 rounded-[0.3125rem] bg-media-scrim px-1.5 py-1 text-micro leading-none text-on-media backdrop-blur-sm">
            {words}
          </span>
        )}
        {!design.removed && design.repeats > 0 && (
          <span
            title={counted(locale, t.versions, design.repeats)}
            className="pointer-events-none absolute end-1.5 bottom-1.5 rounded-[0.3125rem] bg-media-scrim px-1.5 py-1 text-micro leading-none text-on-media tabular-nums"
          >
            {format(t.more, { n: design.repeats })}
            <span className="sr-only">{counted(locale, t.versions, design.repeats)}</span>
          </span>
        )}
        {remove && !design.removed && (
          <Tooltip label={t.remove}>
            <button
              type="button"
              aria-label={format(t.removeOne, { what: words, ...place })}
              onClick={() => remove(true)}
              className={cn(
                'absolute end-1.5 top-1.5 grid size-7 cursor-pointer place-items-center rounded-[0.4375rem] bg-media-scrim text-on-media opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
                FOCUS_RING,
              )}
            >
              <XIcon size={13} aria-hidden />
            </button>
          </Tooltip>
        )}
      </div>
      {design.removed && (
        <span className="flex flex-col items-start text-tiny text-muted">
          {t.removed}
          {remove && (
            <>
              <button
                type="button"
                onClick={() => remove(false)}
                className={cn('cursor-pointer font-semibold text-accent-text hover:underline', FOCUS_RING)}
              >
                {t.putBack}
              </button>
            </>
          )}
        </span>
      )}
    </li>
  )
}

/** An ad's picture, faded and grey once removed. */
function Picture({ src, removed }: { src: string; removed: boolean }) {
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className={cn(
        'size-full object-cover transition-[opacity,filter] duration-300',
        removed && 'opacity-35 grayscale',
      )}
    />
  )
}
