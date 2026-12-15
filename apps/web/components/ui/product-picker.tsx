'use client'

// The brand's Products feed as a searchable list to pick one product from, used by the brand home's
// prompt and the board chat's composer: each row a large photo, the name, and its option and price,
// the picked row ticked and tinted. The picked product then shows as a chip with its photo and name,
// and a × that takes it off.
import { type KeyboardEvent, useState } from 'react'

import { CheckIcon, RowsIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { type BrandFeedProduct, productKey } from '@/lib/brand-products.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** What a product chip shows: the product's name, its option, and its photo. */
export interface ProductChipFace {
  label: string
  option?: string | undefined
  photoAssetId?: string | undefined
}

/** The thumbnail address of a product's photo, or null for none. */
function productPhotoSrc(workspaceId: string, brandId: string, photoAssetId: string | null): string | null {
  return photoAssetId ? brandPath(workspaceId, brandId, 'assets', photoAssetId, 'thumbnail') : null
}

/**
 * The picker over `products`, already narrowed to `query`: a search field, then one row per product.
 * `pickedKey` (`productKey`) marks the picked row. It draws its own card, placed by `className` by its
 * anchor, unless `inPopover` says a `Popover` holds it.
 */
export function ProductPickerPopover({
  workspaceId,
  brandId,
  products,
  query,
  pickedKey = null,
  inPopover = false,
  className,
  onQueryChange,
  onPick,
}: {
  workspaceId: string
  brandId: string
  products: readonly BrandFeedProduct[]
  query: string
  pickedKey?: string | null | undefined
  inPopover?: boolean | undefined
  className?: string | undefined
  onQueryChange: (next: string) => void
  onPick: (product: BrandFeedProduct) => void
}) {
  const p = useMessages().productPicker
  const [activeIndex, setActiveIndex] = useState(0)
  const active = Math.min(activeIndex, Math.max(0, products.length - 1))

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (products.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((active + 1) % products.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((active - 1 + products.length) % products.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const product = products[active]
      if (product) onPick(product)
    }
  }

  return (
    <div
      role={inPopover ? undefined : 'dialog'}
      aria-label={inPopover ? undefined : p.pick}
      data-testid="product-picker"
      className={cn(
        'flex max-h-[min(28rem,70dvh)] flex-col overflow-hidden',
        !inPopover && 'z-30 rounded-[0.875rem] border border-line-strong bg-bg shadow-panel',
        className,
      )}
    >
      <div className="border-b border-line p-2.5">
        <input
          type="search"
          name="product-search"
          value={query}
          onChange={(e) => {
            onQueryChange(e.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={onSearchKey}
          placeholder={p.search}
          aria-label={p.search}
          autoFocus
          className="h-10 w-full rounded-[0.5rem] border border-line bg-surface px-3 text-small text-text placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </div>
      <div ref={overlayScroll} role="listbox" aria-label={p.pick} className="flex-1 overflow-y-auto p-1.5">
        {products.length === 0 ? (
          <p className="px-3 py-3 text-small text-muted">{p.noMatch}</p>
        ) : (
          products.map((product, idx) => {
            const key = productKey(product)
            const picked = key === pickedKey
            const details = [product.option, product.price].filter(Boolean).join(' · ')
            return (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={picked}
                data-testid={`product-option-${product.rowId}`}
                onClick={() => onPick(product)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-3 rounded-[0.625rem] border px-2 py-2 text-start transition-colors',
                  picked
                    ? 'border-accent bg-accent-soft'
                    : idx === active
                      ? 'border-transparent bg-hover'
                      : 'border-transparent hover:bg-hover',
                  FOCUS_RING,
                )}
              >
                <ProductThumb
                  src={productPhotoSrc(workspaceId, brandId, product.photoAssetId)}
                  sizeClass="size-14 rounded-[0.5rem]"
                  iconSize={18}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn('block truncate text-small font-medium', picked ? 'text-accent-text' : 'text-text')}
                  >
                    {product.name}
                  </span>
                  {details && <span className="mt-0.5 block truncate text-caption text-muted">{details}</span>}
                </span>
                {picked && (
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-solid text-on-accent">
                    <CheckIcon size={14} weight="bold" aria-label={p.picked} />
                  </span>
                )}
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}

/** The picked product as a chip: its photo, its name over its option, and a × when `onRemove` is given. */
export function ProductChip({
  workspaceId,
  brandId,
  chip,
  testId,
  onRemove,
}: {
  workspaceId: string
  brandId: string
  chip: ProductChipFace
  testId?: string | undefined
  onRemove?: (() => void) | undefined
}) {
  const p = useMessages().productPicker
  return (
    <span
      data-testid={testId}
      title={chip.option ? `${chip.label} (${chip.option})` : chip.label}
      className="inline-flex max-w-full items-center gap-2 rounded-[0.625rem] border border-accent/50 bg-accent-soft py-1 ps-1 pe-1.5"
    >
      <ProductThumb
        src={productPhotoSrc(workspaceId, brandId, chip.photoAssetId ?? null)}
        sizeClass="size-9 rounded-[0.4375rem]"
        iconSize={15}
      />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-micro text-accent-text">{p.product}</span>
        <span className="max-w-[14rem] truncate text-label font-medium text-text">
          {chip.label}
          {chip.option && <span className="font-normal text-muted"> · {chip.option}</span>}
        </span>
      </span>
      {onRemove && (
        <button
          type="button"
          aria-label={format(p.remove, { name: chip.label })}
          onClick={onRemove}
          className={cn(
            'grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <XIcon size={13} aria-hidden />
        </button>
      )}
    </span>
  )
}

/** A product's photo at `sizeClass`, or the feed's row icon when it has none (only with `iconSize`). */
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
