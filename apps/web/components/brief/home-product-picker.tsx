'use client'

// The Home brief toolbar's product picker: a button that opens the brand's Products feed under it, to
// pick the product the round or the ideas are for. It shows only when the brand's feeds hold products.
import { useMemo, useState } from 'react'

import { RowsIcon } from '@/components/ui/icons.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import { ProductPickerPopover } from '@/components/ui/product-picker.tsx'
import { PICKER, PICKER_PLACE } from '@/components/ui/round-size-popover.tsx'
import { type BrandFeedProduct, matchProducts, productKey } from '@/lib/brand-products.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function HomeProductPicker({
  workspaceId,
  brandId,
  products,
  picked,
  onPick,
}: {
  workspaceId: string
  brandId: string
  products: readonly BrandFeedProduct[]
  picked: BrandFeedProduct | null
  onPick: (product: BrandFeedProduct) => void
}) {
  const p = useMessages().productPicker
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const shown = useMemo(() => matchProducts(products, query), [products, query])

  if (products.length === 0) return null
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setQuery('')
      }}
      label={p.pick}
      place={PICKER_PLACE}
      testId="home-product-menu"
      className="w-[min(28rem,calc(100vw-2rem))] p-0"
      trigger={
        <button
          type="button"
          data-testid="home-product-picker"
          aria-label={p.pick}
          className={cn(PICKER, 'max-w-44', picked && 'text-accent-text')}
        >
          <RowsIcon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{p.product}</span>
        </button>
      }
    >
      <ProductPickerPopover
        workspaceId={workspaceId}
        brandId={brandId}
        products={shown}
        query={query}
        pickedKey={picked ? productKey(picked) : null}
        inPopover
        onQueryChange={setQuery}
        onPick={(product) => {
          onPick(product)
          setOpen(false)
        }}
      />
    </Popover>
  )
}
