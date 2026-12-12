'use client'

// A card of the Projects page and the project page: a grey label above (a design's kind and size,
// or Board), the picture in a crisp 6px-rounded frame that gets the designer's cobalt selection
// edge and four corner handles on hover/focus, and the name and muted meta line under it.
import Link from 'next/link'
import { type ReactNode, useState } from 'react'

import type { DesignSummary } from '@dazbee/schema'

import { ImageIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'

const HANDLES = ['-start-1.25 -top-1.25', '-end-1.25 -top-1.25', '-start-1.25 -bottom-1.25', '-end-1.25 -bottom-1.25']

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
      className="group flex min-w-0 flex-col gap-2 rounded-row focus-visible:outline-none"
    >
      {eyebrow && <span className="truncate px-0.5 font-mono text-[0.78rem] text-muted">{eyebrow}</span>}
      <span
        className={cn(
          'relative block rounded-row border border-line bg-card text-muted transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:border-accent group-focus-visible:border-accent',
          box,
        )}
      >
        <span className="absolute inset-0 grid place-items-center overflow-hidden rounded-[inherit]">{children}</span>
        {HANDLES.map((place) => (
          <span
            key={place}
            aria-hidden
            className={`absolute ${place} z-10 size-2 border-[1.5px] border-accent bg-bg opacity-0 transition-opacity duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:opacity-100 group-focus-visible:opacity-100`}
          />
        ))}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 px-0.5 leading-[1.3]">
        <span title={name} className="truncate text-body font-semibold text-text">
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
      className={cn('checker block size-full min-h-0 object-cover', className)}
    />
  )
}
