'use client'

// What is attached to the Home brief: the picked feed product as a chip with its photo and name,
// pictures uploaded into the brand's assets as they are picked, each a thumbnail that spins while it
// uploads, and the reference ad as a chip with its picture; each with a × that takes it off.
import { useState } from 'react'

import { type AssetSummary, MAX_REFERENCES } from '@dazbee/schema'

import { CircleNotchIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { ProductChip } from '@/components/ui/product-picker.tsx'
import { type BrandFeedProduct, productChipOf } from '@/lib/brand-products.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { designPictureSrc } from '@/lib/design-picture.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { sendAsset } from '@/lib/upload-asset.ts'

import type { HomeReferenceDesign } from './home-prompt-pickers.tsx'

export interface HomeUpload {
  key: string
  name: string
  asset?: AssetSummary
  error?: string
}

/**
 * The brief's uploads: `add` sends picked files to the brand's assets, up to MAX_REFERENCES in all;
 * `pictureIds` are the uploaded assets a round uses, and `uploading` holds while any is on its way.
 */
export function useHomeUploads(workspaceId: string, brandId: string) {
  const [uploads, setUploads] = useState<HomeUpload[]>([])

  const add = (picked: FileList | null) => {
    if (!picked) return
    const room = Math.max(0, MAX_REFERENCES - uploads.length)
    for (const file of [...picked].slice(0, room)) {
      const key = crypto.randomUUID()
      const patch = (next: Partial<HomeUpload>) =>
        setUploads((all) => all.map((item) => (item.key === key ? { ...item, ...next } : item)))
      setUploads((all) => [...all, { key, name: file.name }])
      sendAsset(workspaceId, brandId, file, () => {})
        .then((asset) => patch({ asset }))
        .catch((err: unknown) => patch({ error: err instanceof Error ? err.message : String(err) }))
    }
  }

  return {
    uploads,
    add,
    remove: (key: string) => setUploads((all) => all.filter((item) => item.key !== key)),
    pictureIds: uploads.flatMap((item) => (item.asset ? [item.asset.id] : [])).slice(0, MAX_REFERENCES),
    uploading: uploads.some((item) => !item.asset && !item.error),
  }
}

export function HomeAttachments({
  workspaceId,
  brandId,
  product,
  onRemoveProduct,
  reference,
  onRemoveReference,
  uploads,
  onRemoveUpload,
}: {
  workspaceId: string
  brandId: string
  product: BrandFeedProduct | null
  onRemoveProduct: () => void
  reference: HomeReferenceDesign | null
  onRemoveReference: () => void
  uploads: readonly HomeUpload[]
  onRemoveUpload: (key: string) => void
}) {
  const t = useMessages()
  if (!product && !reference && uploads.length === 0) return null
  return (
    <ul aria-label={t.home.attachments} className="flex flex-wrap items-center gap-2" data-testid="home-attachments">
      {product && (
        <li className="flex max-w-full">
          <ProductChip
            workspaceId={workspaceId}
            brandId={brandId}
            chip={productChipOf(product)}
            testId="home-product-chip"
            onRemove={onRemoveProduct}
          />
        </li>
      )}
      {reference && (
        <li className="relative flex items-center gap-2 rounded-[0.625rem] border border-line-strong bg-surface py-1 ps-1.5 pe-7">
          <span className="size-8 overflow-hidden rounded-[0.375rem] bg-bg">
            {reference.cover && (
              <img
                src={designPictureSrc(workspaceId, brandId, reference, reference.cover)}
                alt=""
                className="size-full object-cover"
              />
            )}
          </span>
          <span className="max-w-32 truncate text-label font-medium">{reference.name}</span>
          <RemoveButton
            label={format(t.home.remove, { name: reference.name })}
            onClick={onRemoveReference}
            className="inset-e-1.5"
          />
        </li>
      )}
      {uploads.map((item) => (
        <li
          key={item.key}
          title={item.error ? format(t.home.uploadFailed, { name: item.name, reason: item.error }) : item.name}
          className={cn(
            'group relative size-11 overflow-hidden rounded-[0.5rem] border bg-surface',
            item.error ? 'border-danger' : 'border-line-strong',
          )}
        >
          {item.asset ? (
            <img
              src={brandPath(workspaceId, brandId, 'assets', item.asset.id, 'thumbnail')}
              alt=""
              className="size-full object-cover"
            />
          ) : (
            !item.error && (
              <span className="grid size-full place-items-center text-muted">
                <CircleNotchIcon
                  className="size-4 animate-spin"
                  aria-label={format(t.home.uploading, { name: item.name })}
                />
              </span>
            )
          )}
          <RemoveButton
            label={format(t.home.remove, { name: item.name })}
            onClick={() => onRemoveUpload(item.key)}
            className="inset-e-0.5 top-0.5 bg-bg opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          />
        </li>
      ))}
    </ul>
  )
}

/** The small × that takes something off the brief. */
function RemoveButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        'absolute grid size-5 cursor-pointer place-items-center rounded-full text-muted transition-[background-color,color,opacity] duration-[var(--chrome-fast)] ease-[var(--ease-out)] hovered:bg-hover hovered:text-text',
        FOCUS_RING,
        className,
      )}
    >
      <XIcon className="size-3" aria-hidden />
    </button>
  )
}
