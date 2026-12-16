'use client'

// The brand core on the Brand kit page: the logo, what the brand is in one line, its colours and how it sounds, with
// More about them opening who it talks to, where it stands, what it sells and its own lines in place. Fresh from a scan
// that just played, its one line and its voice write in, a word at a time.
import { type ReactNode, useId, useState } from 'react'

import type { BrandCore } from '@dazbee/schema'

import { CaretDownIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { KIT_CARD } from './scan-status.tsx'

const LABEL = 'text-caption text-muted'
/** How far apart the words set off as they write in. */
const WORD_MS = 60

/** A brand colour's name and value, as its swatch says them. */
const colourName = (colour: BrandCore['brand_colours'][number]) => `${colour.name} · ${colour.hex}`

export function KitCore({
  workspaceId,
  brandId,
  core,
  logoAssetId,
  writeIn = false,
}: {
  workspaceId: string
  brandId: string
  core: BrandCore
  /** The kit's logo, or null when it has none. */
  logoAssetId: string | null
  /** Whether its words write in, as they do once a scan that played on the page has written them. */
  writeIn?: boolean
}) {
  const t = useMessages().library.kitPage.looks.core
  const [more, setMore] = useState(false)
  const fold = useId()
  const products = core.product_lines.map((line) => line.name)
  const words = core.one_line.split(' ').length
  return (
    <section aria-label={t.label} data-testid="kit-core" className={cn(KIT_CARD, 'rise gap-0')}>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-5 gap-y-4 sm:grid-cols-[6rem_minmax(0,1fr)] sm:gap-x-6">
        <div className="grid aspect-square place-items-center overflow-hidden rounded-[0.875rem] border border-line bg-white">
          {logoAssetId ? (
            <img
              src={brandPath(workspaceId, brandId, 'assets', logoAssetId, 'thumbnail')}
              alt={t.logo}
              className="size-full object-contain p-2"
            />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <p className="max-w-[46ch] font-display text-lead font-medium tracking-[-0.01em] text-balance text-text sm:text-heading">
            {writeIn ? (
              <>
                <span className="sr-only">{core.one_line}</span>
                <span aria-hidden>
                  {core.one_line.split(' ').map((word, place) => (
                    // The words of one line never move, so their place keys them.
                    <span
                      key={place}
                      className="word-in inline-block"
                      style={{ animationDelay: `${place * WORD_MS}ms` }}
                    >
                      {word}&nbsp;
                    </span>
                  ))}
                </span>
              </>
            ) : (
              core.one_line
            )}
          </p>
          <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
            {core.brand_colours.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className={LABEL}>{t.colours}</span>
                <ul className="flex gap-2">
                  {core.brand_colours.map((colour) => (
                    <li
                      key={colour.hex}
                      title={colourName(colour)}
                      className="size-10 rounded-[0.5625rem] border border-line"
                      style={{ background: colour.hex }}
                    >
                      <span className="sr-only">{colourName(colour)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {core.voice.traits.length > 0 && (
              <div className="flex min-w-0 flex-col gap-2">
                <span className={LABEL}>{t.sound}</span>
                <ul className="flex flex-wrap gap-1.5">
                  {core.voice.traits.map((trait, place) => (
                    <li
                      key={trait}
                      className={cn(
                        'rounded-full border border-line bg-surface px-2.5 py-0.5 text-caption',
                        writeIn && 'word-in',
                      )}
                      style={writeIn ? { animationDelay: `${(words + place) * WORD_MS}ms` } : undefined}
                    >
                      {trait}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
      <button
        type="button"
        aria-expanded={more}
        aria-controls={fold}
        onClick={() => setMore(!more)}
        className={cn(
          'mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 self-start rounded-row px-2 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text sm:ms-[7.5rem]',
          FOCUS_RING,
        )}
      >
        {more ? t.less : t.more}
        <CaretDownIcon
          size={14}
          aria-hidden
          className={cn('transition-transform duration-300 ease-(--ease-out)', more && 'rotate-180')}
        />
      </button>
      <div
        id={fold}
        inert={!more}
        className={cn(
          'grid transition-[grid-template-rows] duration-500 ease-(--ease-out)',
          more ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <dl className="grid gap-x-12 gap-y-4 pt-4 sm:ms-[7.5rem] md:grid-cols-2">
            <About label={t.audience}>{core.audience}</About>
            <About label={t.positioning}>{core.positioning}</About>
            {products.length > 0 && <About label={t.products}>{products.join(' · ')}</About>}
            {core.voice.own_lines.length > 0 && (
              <About label={t.ownLines}>
                <span className="flex flex-wrap gap-1.5">
                  {core.voice.own_lines.map((line) => (
                    <q
                      key={line}
                      className="rounded-[0.375rem] bg-accent-soft px-2.5 py-0.5 text-caption text-accent-text"
                    >
                      {line}
                    </q>
                  ))}
                </span>
              </About>
            )}
          </dl>
        </div>
      </div>
    </section>
  )
}

/** One fact about the brand: its label above it. */
function About({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className={LABEL}>{label}</dt>
      <dd className="max-w-[62ch] text-small text-text">{children}</dd>
    </div>
  )
}
