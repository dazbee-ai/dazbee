'use client'

// The past ads on the Brand kit page: the brand's own ads and posts the scan kept, longest-running first, in a grid
// that fades in as they arrive. Each can be removed from every later profile, with Undo while the page is open. The
// first row shows; Show all opens the rest in place. A Reviewer sees the grid with nothing to change.
import { useState } from 'react'

import type { PastAdView } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { pastAdsShown } from './past-ads-shown.ts'
import { KIT_CARD } from './scan-status.tsx'

/** How many past ads show before Show all. */
const FIRST_ROW = 6

export function PastAds({
  workspaceId,
  brandId,
  ads,
  remove,
  rebuild,
}: {
  workspaceId: string
  brandId: string
  ads: PastAdView[]
  /** Removes a past ad or puts it back; left out for a member who may only view them. */
  remove?: ((id: string, removed: boolean) => Promise<string | null>) | undefined
  /** Rebuilds the kit's style from the past ads left in; left out for a member who may only view them. */
  rebuild?: { start: () => Promise<string | null>; going: boolean } | undefined
}) {
  const t = useMessages().library.kitPage.pastAds
  const locale = useLocale()
  const [all, setAll] = useState(false)
  // The ads removed on this page, still shown with Undo.
  const [removed, setRemoved] = useState<PastAdView[]>([])
  const [error, setError] = useState<string | null>(null)
  const { shown: shownAds, count } = pastAdsShown(ads, removed)
  if (shownAds.length === 0) return null
  const visible = all ? shownAds : shownAds.slice(0, FIRST_ROW)

  const toggle = async (ad: PastAdView, out: boolean) => {
    setError(null)
    setRemoved((list) => (out ? [...list, ad] : list.filter((r) => r.id !== ad.id)))
    const reason = await remove?.(ad.id, out)
    if (reason) {
      setError(reason)
      setRemoved((list) => (out ? list.filter((r) => r.id !== ad.id) : [...list, ad]))
    }
  }

  return (
    <section aria-labelledby="kit-past-ads" data-testid="past-ads" className={KIT_CARD}>
      <div className="flex items-center gap-2">
        <h3 id="kit-past-ads" className="text-ctl-lg font-semibold text-text">
          {t.title}
        </h3>
        <span className="text-small text-muted tabular-nums">{count}</span>
        <div className="ms-auto flex items-center gap-2">
          {shownAds.length > FIRST_ROW && (
            <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>
              {all ? t.showFewer : t.showAll}
            </Button>
          )}
          {rebuild && (
            <Tooltip label={t.rebuildHint}>
              <Button
                variant="secondary"
                size="sm"
                disabled={rebuild.going}
                onClick={() => void rebuild.start().then((reason) => setError(reason))}
              >
                {rebuild.going ? t.rebuilding : t.rebuild}
              </Button>
            </Tooltip>
          )}
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {visible.map(({ ad, removed: out }, i) => {
          return (
            <li
              key={ad.id}
              data-removed={out || undefined}
              className="rise group flex min-w-0 flex-col gap-1.5"
              style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
            >
              <div className="relative aspect-[4/5] overflow-hidden rounded-xl border border-line bg-surface">
                <img
                  src={brandPath(workspaceId, brandId, 'assets', ad.assetId, 'thumbnail')}
                  alt=""
                  loading="lazy"
                  className={cn('size-full object-cover transition-opacity', out && 'opacity-35 grayscale')}
                />
                {remove && !out && (
                  <Tooltip label={t.remove}>
                    <button
                      type="button"
                      aria-label={t.remove}
                      onClick={() => void toggle(ad, true)}
                      className={cn(
                        'absolute end-1.5 top-1.5 grid size-7 cursor-pointer place-items-center rounded-full bg-bg/85 text-text opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
                        FOCUS_RING,
                      )}
                    >
                      <XIcon size={13} aria-hidden />
                    </button>
                  </Tooltip>
                )}
              </div>
              <span className="truncate text-tiny text-muted">
                {out ? (
                  <>
                    {t.removed}{' '}
                    <button
                      type="button"
                      onClick={() => void toggle(ad, false)}
                      className={cn(
                        'cursor-pointer font-semibold text-(--stage-accent-text) hover:underline',
                        FOCUS_RING,
                      )}
                    >
                      {t.undo}
                    </button>
                  </>
                ) : (
                  <>
                    {ad.link ? (
                      <a href={ad.link} target="_blank" rel="noreferrer noopener" className="hover:underline">
                        {t.sources[ad.source]}
                      </a>
                    ) : (
                      t.sources[ad.source]
                    )}
                    {ad.startedAt && ` · ${formatRelativeTime(locale, ad.startedAt)}`}
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {error && (
        <p role="alert" className="text-tiny text-danger">
          {error}
        </p>
      )}
    </section>
  )
}
