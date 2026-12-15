'use client'

import { useState } from 'react'

import { RowsIcon } from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import type { BrandFeedProduct } from '@/lib/brand-products.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function ChatProductPickerPopover({
  workspaceId,
  brandId,
  products,
  query,
  onQueryChange,
  onPick,
}: {
  workspaceId: string
  brandId: string
  products: readonly BrandFeedProduct[]
  query: string
  onQueryChange: (next: string) => void
  onPick: (product: BrandFeedProduct) => void
}) {
  const c = useMessages().board.chat
  return (
    <div
      role="dialog"
      aria-label={c.pickProduct}
      data-testid="chat-product-picker"
      className="absolute inset-x-0 bottom-full z-30 mb-1.5 flex max-h-64 flex-col overflow-hidden rounded-[0.875rem] border border-line-strong bg-bg shadow-panel"
    >
      <div className="border-b border-line p-2">
        <input
          type="search"
          name="chat-product-search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={c.searchProducts}
          autoFocus
          className="w-full rounded-[0.5rem] border border-line bg-surface px-2.5 py-1.5 text-caption text-text placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </div>
      <div ref={overlayScroll} className="flex-1 overflow-y-auto p-1.5">
        {products.length === 0 ? (
          <p className="px-2.5 py-2 text-caption text-muted">{c.noProductsMatch}</p>
        ) : (
          products.map((p) => (
            <button
              key={`${p.feedId}:${p.rowId}`}
              type="button"
              data-testid={`chat-product-option-${p.rowId}`}
              onClick={() => onPick(p)}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[0.5rem] px-2 py-1.5 text-start text-caption text-text transition-colors hover:bg-hover"
            >
              <ProductThumb
                src={p.photoAssetId ? brandPath(workspaceId, brandId, 'assets', p.photoAssetId, 'thumbnail') : null}
                sizeClass="size-7 rounded-[0.375rem]"
                iconSize={13}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-text">{p.name}</span>
                {(p.option || p.price) && (
                  <span className="block truncate text-micro text-muted">
                    {[p.option, p.price].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}

export function ProductThumb({
  src,
  sizeClass,
  iconSize,
}: {
  src: string | null
  sizeClass: string
  iconSize?: number
}) {
  const [failed, setFailed] = useState(false)
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        onError={() => setFailed(true)}
        className={cn(sizeClass, 'shrink-0 border border-line bg-surface object-cover')}
      />
    )
  }
  if (!iconSize) return null
  return (
    <span className={cn(sizeClass, 'grid shrink-0 place-items-center border border-line bg-surface text-muted')}>
      <RowsIcon size={iconSize} aria-hidden />
    </span>
  )
}
