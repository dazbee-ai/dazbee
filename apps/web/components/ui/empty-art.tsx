// Shared illustrations for pages, compact panels and status tiles.
import { cn } from '@/lib/cn.ts'

import { FlashIcon } from './icons.tsx'
import { StudioArt } from './studio-art.tsx'

/** The drawings a page's empty state can show. */
export const PAGE_ARTS = [
  'cards',
  'folder',
  'board',
  'template',
  'media',
  'kit',
  'people',
  'search',
  'missing',
] as const
/** The smaller drawings of a panel's, a tab's or a search's empty state. */
export const SMALL_ARTS = [
  'layers',
  'upload',
  'swatches',
  'clock',
  'comment',
  'find',
  'pictures',
  'archive',
  'designs',
] as const
/** The icons on a grey tile: something went wrong, or a screen is too small. */
export const TILE_ARTS = ['error', 'computer'] as const

export type EmptyArtKind = (typeof PAGE_ARTS)[number] | (typeof SMALL_ARTS)[number] | (typeof TILE_ARTS)[number]

/** How each kind of drawing is drawn: on the page's backdrop, alone and smaller, or as an icon on a tile. */
export const artLayout = (kind: EmptyArtKind): 'page' | 'small' | 'tile' =>
  (PAGE_ARTS as readonly string[]).includes(kind)
    ? 'page'
    : (SMALL_ARTS as readonly string[]).includes(kind)
      ? 'small'
      : 'tile'

export function EmptyArt({ kind, className }: { kind: EmptyArtKind; className?: string | undefined }) {
  const layout = artLayout(kind)
  if (layout === 'tile')
    return (
      <span
        aria-hidden
        data-art={kind}
        className={cn('grid size-14 shrink-0 place-items-center rounded-2xl bg-surface text-muted', className)}
      >
        {kind === 'error' ? <FlashIcon className="size-6" /> : <ComputerIcon />}
      </span>
    )
  if (layout === 'page')
    return (
      <StudioArt scene kind={kind as (typeof PAGE_ARTS)[number]} className={cn('h-55 w-85 max-w-full', className)} />
    )
  return <StudioArt kind={kind as (typeof SMALL_ARTS)[number]} className={cn('h-27.5 w-50 max-w-full', className)} />
}

/** A laptop's outline, as the phone's coming-soon page draws it. */
function ComputerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-7"
    >
      <path d="M4 5h16v10H4z M2 19h20" />
    </svg>
  )
}
