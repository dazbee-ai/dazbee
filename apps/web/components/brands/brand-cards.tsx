import Link from 'next/link'

import type { BrandSummary } from '@dazbee/schema'

import { LibraryCover } from '@/components/library/library-cover.tsx'
import { Avatar } from '@/components/ui/avatar.tsx'
import { ArrowUpRightIcon } from '@/components/ui/icons.tsx'
import { brandBadge } from '@/lib/brand-badge.ts'
import { brandPath } from '@/lib/brand-routes.ts'

export interface BrandCardData extends BrandSummary {
  designCount: number
}

export function BrandCard({ workspaceId, brand, stats }: { workspaceId: string; brand: BrandCardData; stats: string }) {
  return (
    <Link
      href={brandPath(workspaceId, brand.id)}
      data-brand={brand.id}
      className="brand-poster group flex min-w-0 flex-col overflow-hidden rounded-card border border-line-strong bg-card"
    >
      <span className="relative block aspect-[2/1] overflow-hidden border-b border-line">
        <LibraryCover id={brand.id} name={brand.name} />
      </span>
      <span className="flex min-w-0 items-center gap-3.5 px-5 py-5">
        <Avatar name={brand.name} shape="square" size="xl" colours={brandBadge(brand.id)} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-lead font-semibold tracking-[-0.02em]">{brand.name}</span>
          <span className="truncate text-ctl-sm text-muted">{stats}</span>
        </span>
        <ArrowUpRightIcon aria-hidden className="size-6 shrink-0 rtl:-scale-x-100" />
      </span>
    </Link>
  )
}
