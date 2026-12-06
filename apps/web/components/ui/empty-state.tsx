// Where a page, a panel or a search has nothing to show, as the mocks draw it: a small drawing of
// what will go there in the theme's colours (never a mascot), a title saying what goes here, one line
// on how it gets made, then one filled button for the next step and at most one outlined one beside
// it. Every such place in the app draws it, so they all look alike; a panel draws it tight, with a
// smaller drawing, smaller words and one quiet button, and a page whose controls stay over it can
// draw it as a card, the drawing at the start and the words beside it.
import type { ReactNode } from 'react'

import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { EmptyArt, type EmptyArtKind } from './empty-art.tsx'

export function EmptyState({
  art,
  title,
  line,
  action,
  secondary,
  tight = false,
  card = false,
  titleAs = tight ? 'p' : 'h2',
  className,
}: {
  /** The drawing of what will go here. */
  art: EmptyArtKind
  title: string
  line?: string | undefined
  /** The next step: one filled button or link (or, in a panel, one quiet outlined one). */
  action?: ReactNode
  /** At most one outlined button or link beside it. */
  secondary?: ReactNode
  /** What the title is: an h1 where it is the page's only heading, a paragraph above a page's own h1 or under a panel's heading. */
  titleAs?: 'h1' | 'h2' | 'p'
  /** A panel's layout: less room round it, smaller words, the title a paragraph under the panel's heading. */
  tight?: boolean
  /** A card: the drawing at the start, the words and buttons beside it, on the card colour with a hairline. */
  card?: boolean
  className?: string | undefined
}) {
  const Title = titleAs
  if (card)
    return (
      <div
        data-empty-state={art}
        className={cn(
          'flex min-w-0 items-center gap-10 rounded-3xl border border-line bg-card py-7 ps-7 pe-10 text-start max-sm:flex-col max-sm:gap-5 max-sm:px-6 max-sm:text-center',
          className,
        )}
      >
        <EmptyArt kind={art} className="h-48.5 w-75" />
        <div className="flex max-w-105 min-w-0 flex-col max-sm:items-center">
          <Title className="text-heading-lg leading-[1.15] font-semibold tracking-[-0.025em] text-text [overflow-wrap:anywhere]">
            {title}
          </Title>
          {line && <p className="mt-2 text-ctl text-muted [overflow-wrap:anywhere]">{line}</p>}
          {(action || secondary) && (
            <div className="mt-5 flex flex-wrap items-center gap-2.5 max-sm:justify-center">
              {action}
              {secondary}
            </div>
          )}
        </div>
      </div>
    )
  return (
    <div
      data-empty-state={art}
      data-tight={tight ? '' : undefined}
      className={cn(
        'flex min-w-0 flex-col items-center text-center text-balance',
        tight ? 'gap-1 px-4 py-6' : 'gap-1.5 px-6 py-10',
        className,
      )}
    >
      <EmptyArt kind={art} className={tight ? 'mb-2' : undefined} />
      <Title
        className={cn(
          'max-w-full font-semibold text-text [overflow-wrap:anywhere]',
          tight ? 'text-body' : 'mt-3.5 text-xl tracking-[-0.02em]',
        )}
      >
        {title}
      </Title>
      {line && (
        <p
          className={cn(
            'text-muted [overflow-wrap:anywhere]',
            tight ? 'max-w-60 text-ctl-sm leading-[1.35]' : 'max-w-100 text-body',
          )}
        >
          {line}
        </p>
      )}
      {(action || secondary) && (
        <div className={cn('flex flex-wrap items-center justify-center gap-2.5', tight ? 'mt-2' : 'mt-3.5')}>
          {action}
          {secondary}
        </div>
      )}
    </div>
  )
}

/** A panel's search that finds nothing for `query`: the magnifier, and a shorter word to try. */
export function NoMatch({ query, className }: { query: string; className?: string | undefined }) {
  const t = useMessages().editor.noMatch
  return <EmptyState art="find" tight title={format(t.title, { query })} line={t.line} className={className} />
}
