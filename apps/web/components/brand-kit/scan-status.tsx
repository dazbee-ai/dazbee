'use client'

// The scan of the brand's website, at the top of the Brand kit page: the website and when it was last read, with
// Refresh; while a scan runs, each stage, a running one shimmering softly; a failed scan's reason with Retry; and
// for a brand never scanned, "Scan your website", asking for the link when the brand has none. Refresh waits, saying
// until when, once the day's scans are used. Nothing shows while scanning is off.
import Link from 'next/link'
import { type ReactNode, useState } from 'react'

import type { BrandScanStatus } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { ArrowRightIcon, ArrowsClockwiseIcon, CheckIcon, GlobeIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format, type Locale } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

import { BrandAccounts } from './brand-accounts.tsx'
import type { BrandScan } from './use-brand-scan.ts'

/** The look of the page's cards. */
export const KIT_CARD = 'flex min-w-0 flex-col gap-3.5 rounded-card border border-line bg-card p-6'

/** A website's address as people say it: its host, without www. */
export function siteName(website: string): string {
  try {
    return new URL(website).hostname.replace(/^www\./, '')
  } catch {
    return website
  }
}

/** When the next scan or rebuild may start, as its button says it: null for tomorrow, else the day and time. */
export function nextWords(locale: Locale, nextAt: string, now = new Date()): string | null {
  const next = new Date(nextAt)
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  if (sameDay(next, tomorrow)) return null
  return new Intl.DateTimeFormat(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(next)
}

export function ScanStatus({ scan, feedsHref }: { scan: BrandScan; feedsHref: string }) {
  const t = useMessages().library.kitPage.scan
  const locale = useLocale()
  const { status, view, refused, starting } = scan
  if (status.state === 'off') return null
  const host = view.website ? siteName(view.website) : null
  const waitUntil = refused?.nextAt ?? status.nextAt
  // A wait that has passed, on a page left open, holds nothing back.
  const nextAt = waitUntil && Date.parse(waitUntil) > Date.now() ? waitUntil : null
  const waitWords = nextAt ? nextWords(locale, nextAt) : null
  const waitLabel = nextAt ? (waitWords ? format(t.refreshAt, { when: waitWords }) : t.refreshTomorrow) : null
  const running = status.state === 'waiting' || status.state === 'running'

  if (status.state === 'none' && !host) return <FirstScan scan={scan} />

  let line: ReactNode
  let action: ReactNode = null
  if (running) line = t.reading
  else if (status.state === 'failed')
    line = (
      <span className="inline-flex items-center gap-1.5 text-danger">
        <WarningCircleIcon size={14} aria-hidden className="shrink-0" />
        {status.failure === 'site' ? t.failedSite : t.failedOther}
      </span>
    )
  else if (status.state === 'done' && status.endedAt)
    line = format(t.read, { when: formatRelativeTime(locale, status.endedAt) })
  else line = t.notRead
  if (!running) {
    const label = status.state === 'none' ? t.scanSite : status.state === 'failed' ? t.retry : t.refresh
    action = (
      <Button
        variant={status.state === 'none' ? 'primary' : 'secondary'}
        disabled={starting || nextAt !== null}
        onClick={() => void scan.scan()}
        className="ps-3"
      >
        <ArrowsClockwiseIcon size={15} aria-hidden className={cn(starting && 'animate-spin')} />
        {waitLabel ?? label}
      </Button>
    )
  }

  return (
    <section aria-label={t.siteLabel} data-testid="scan-status" className="rounded-card border border-line bg-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-row bg-surface text-muted">
          <GlobeIcon size={18} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {view.website && (
            <a
              href={view.website}
              target="_blank"
              rel="noreferrer noopener"
              className="truncate text-body font-medium text-text hover:underline"
            >
              {host}
            </a>
          )}
          <span className="text-small text-muted" aria-live="polite">
            {line}
          </span>
          {view.productsFeed && !running && (
            <Link
              href={feedsHref}
              className="inline-flex w-fit items-center gap-1 text-small font-medium text-accent-text hover:underline"
            >
              {format(t.productsFeed, { products: counted(locale, t.products, view.productsFeed.products) })}
              <ArrowRightIcon size={13} aria-hidden className="rtl:-scale-x-100" />
            </Link>
          )}
          {refused && (
            <span role="alert" className="text-small text-danger">
              {refused.error}
            </span>
          )}
        </div>
        {action}
      </div>
      {running && <Stages status={status} />}
      {status.state !== 'none' && <BrandAccounts accounts={view.accounts} correct={scan.correctAccount} />}
    </section>
  )
}

/** For a brand with no website: the link asked for, and the first scan started with it. */
function FirstScan({ scan }: { scan: BrandScan }) {
  const t = useMessages().library.kitPage.scan
  const [website, setWebsite] = useState('')
  return (
    <section aria-labelledby="first-scan" data-testid="scan-status" className="rounded-card border border-line bg-card">
      <form
        className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault()
          // Read from the form, so a link the browser filled in without an input event is taken too.
          const typed = String(new FormData(e.currentTarget).get('website') ?? website).trim()
          if (typed) void scan.scan(typed)
          else e.currentTarget.querySelector('input')?.focus()
        }}
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-row bg-surface text-muted">
          <GlobeIcon size={18} aria-hidden />
        </span>
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <h2 id="first-scan" className="text-body font-medium text-text">
            {t.firstTitle}
          </h2>
          <span className="text-small text-muted">{t.firstLine}</span>
          {scan.refused && (
            <span role="alert" className="text-small text-danger">
              {scan.refused.error}
            </span>
          )}
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Field
            name="website"
            aria-label={t.siteLabel}
            autoComplete="url"
            inputMode="url"
            maxLength={2048}
            placeholder={t.sitePlaceholder}
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            onInput={(e) => setWebsite(e.currentTarget.value)}
            className="h-9 min-w-0 flex-1 text-body sm:w-64"
          />
          <Button type="submit" variant="primary" disabled={scan.starting} className="ps-3">
            <GlobeIcon size={15} aria-hidden />
            {t.scanSite}
          </Button>
        </div>
      </form>
    </section>
  )
}

/** A running scan's stages, each done, running (shimmering), waiting or failed. */
function Stages({ status }: { status: BrandScanStatus }) {
  const t = useMessages().library.kitPage.scan
  return (
    <ol className="flex flex-col gap-3 border-t border-line px-5 py-4">
      {status.stages.map(({ stage, state }) => (
        <li key={stage} data-state={state} className="flex items-center gap-3">
          <span
            aria-hidden
            className={cn(
              'grid size-6 shrink-0 place-items-center rounded-full border',
              state === 'done' && 'border-(--stage-accent) bg-(--stage-accent) text-(--on-stage-accent)',
              state === 'running' && 'studio-shim border-(--stage-accent)',
              state === 'waiting' && 'border-line-strong',
              state === 'failed' && 'border-danger text-danger',
            )}
          >
            {state === 'done' && <CheckIcon size={13} />}
            {state === 'running' && <span className="size-2 rounded-full bg-(--stage-accent)" />}
            {state === 'failed' && <WarningCircleIcon size={13} />}
          </span>
          <span className={cn('flex min-w-0 flex-col', state === 'waiting' && 'text-muted')}>
            <span className="text-small font-medium">{t.stages[stage].name}</span>
            <span className={cn('text-tiny text-muted', state === 'running' && 'studio-shim')}>
              {t.stages[stage].line}
            </span>
          </span>
        </li>
      ))}
    </ol>
  )
}
