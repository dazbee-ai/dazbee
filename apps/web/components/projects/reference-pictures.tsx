'use client'

// A project's reference pictures as the New project dialog and the project page show them: each a
// rounded picture with a remove button on hover, and a dashed Add tile that takes PNG, JPEG or WebP
// files.
import { useId } from 'react'

import { PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'

/** The kinds of picture a reference can be. */
const PICTURE_TYPES = 'image/png,image/jpeg,image/webp'

export function ReferencePicture({
  workspaceId,
  brandId,
  assetId,
  removeLabel,
  onRemove,
  className,
}: {
  workspaceId: string
  brandId: string
  assetId: string
  removeLabel: string
  /** Left out where the person may not change the project. */
  onRemove?: (() => void) | undefined
  className?: string
}) {
  return (
    <span className={cn('group relative block overflow-hidden rounded-[0.625rem] bg-surface', className)}>
      <img
        src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
        alt=""
        loading="lazy"
        className="block size-full object-cover"
      />
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel}
          onClick={onRemove}
          className="absolute inset-e-1 top-1 grid size-6 cursor-pointer place-items-center rounded-full bg-card text-text opacity-0 transition-opacity duration-[var(--chrome-fast)] ease-[var(--ease-out)] group-hover:opacity-100 focus-visible:opacity-100"
        >
          <XIcon aria-hidden className="size-3" />
        </button>
      )}
    </span>
  )
}

/** The dashed tile that adds reference pictures; `label` is Add, or Uploading… while files go up. */
export function AddPicture({
  label,
  disabled,
  onFiles,
  className,
}: {
  label: string
  disabled: boolean
  onFiles: (files: File[]) => void
  className?: string
}) {
  const id = useId()
  return (
    <label
      htmlFor={id}
      aria-disabled={disabled || undefined}
      className={cn(
        DASHED_BUTTON,
        'h-auto flex-col gap-0.5 rounded-[0.625rem] font-normal max-sm:h-auto aria-disabled:pointer-events-none aria-disabled:opacity-60 [@media(hover:none)]:h-auto',
        className,
      )}
    >
      <PlusIcon aria-hidden className="size-3.5" />
      <span>{label}</span>
      <input
        id={id}
        type="file"
        accept={PICTURE_TYPES}
        multiple
        disabled={disabled}
        onChange={(event) => {
          const { files } = event.target
          if (files && files.length > 0) onFiles([...files])
          event.target.value = ''
        }}
        className="sr-only"
      />
    </label>
  )
}
