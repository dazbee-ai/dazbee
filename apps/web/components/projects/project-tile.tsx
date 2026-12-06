'use client'

// A card of the Projects page and the project page, as the mocks draw them: a grey label above (a
// design's kind and size, or Board), the picture in a rounded box that lifts under the pointer, and
// the name and one muted line under it. A design's picture is its thumbnail, or a grey box with a
// picture mark while it has nothing to show.
import Link from 'next/link'
import { type ReactNode, useState } from 'react'

import type { DesignSummary } from '@dazbee/schema'

import { ImageIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'

export function ProjectTile({
  href,
  eyebrow,
  name,
  meta,
  box = 'aspect-square',
  testId,
  children,
}: {
  href: string
  /** The grey label above the picture, if any. */
  eyebrow?: string | undefined
  name: string
  meta: string
  /** The picture box's size and edge; a square with the surface's edge unless given. */
  box?: string
  testId?: string
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      data-testid={testId}
      className={cn('studio-card group flex min-w-0 flex-col gap-1.5 rounded-[0.875rem]', FOCUS_RING)}
    >
      {eyebrow && <span className="truncate px-0.5 text-label text-muted">{eyebrow}</span>}
      <span
        className={cn(
          'studio-card-box relative grid place-items-center overflow-hidden rounded-[0.875rem] border border-surface bg-surface text-muted',
          box,
        )}
      >
        {children}
      </span>
      <span className="flex min-w-0 flex-col px-0.5 leading-[1.3]">
        <span title={name} className="truncate text-body font-medium text-text">
          {name}
        </span>
        <span className="truncate text-ctl-sm text-muted">{meta}</span>
      </span>
    </Link>
  )
}

/** A design's picture filling its box: its thumbnail, or a picture mark while it has none. */
export function DesignPicture({
  workspaceId,
  brandId,
  design,
  draftAssetId,
  className,
}: {
  workspaceId: string
  brandId: string
  design: Pick<DesignSummary, 'id' | 'updatedAt'>
  /** The AI draft the design's cover frame shows while no tab has written it, if known. */
  draftAssetId?: string | undefined
  className?: string
}) {
  const [missing, setMissing] = useState(false)
  if (missing) return <ImageIcon aria-hidden className="size-6 text-muted" />
  return (
    <img
      src={designPictureSrc(workspaceId, brandId, design, draftAssetId ? { draftAssetId } : null)}
      alt=""
      loading="lazy"
      onError={() => setMissing(true)}
      className={cn('block size-full min-h-0 object-cover', className)}
    />
  )
}
