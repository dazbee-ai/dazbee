'use client'

// What keeps the kit from being saved as it shows, over its form: a save refused since the kit was
// saved elsewhere, which stays until it is dismissed, or a save that failed. Each comes into view
// as it appears, since the field just changed can be far down the form. On the Brand kit page the
// refused save shows as a warning card with a Dismiss button.
import { useEffect, useRef } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { InfoIcon, XIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { refusedWords } from './kit-changes.ts'
import { iconButton } from './kit-parts.ts'
import { dismissKitTrouble, useKitTrouble } from './use-brand-kit.ts'

export function KitTroubleNotice({
  brandId,
  card = false,
  className,
}: {
  brandId: string
  /** The Brand kit page's look: a warning card with a Dismiss button. */
  card?: boolean
  className?: string
}) {
  const t = useMessages()
  const locale = useLocale()
  const trouble = useKitTrouble(brandId)
  const shown = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (trouble) shown.current?.scrollIntoView({ block: 'nearest' })
  }, [trouble])
  if (trouble?.kind === 'failed')
    return (
      <div ref={shown} role="alert" className={cn('text-tiny text-danger', className)}>
        {format(t.editor.brandKit.saveFailed, { reason: trouble.reason })}
      </div>
    )
  if (trouble?.kind !== 'changed') return null
  if (card)
    return (
      <div
        ref={shown}
        role="alert"
        data-testid="kit-changed"
        className={cn(
          'flex items-center gap-3 rounded-[0.875rem] border border-warning bg-warning/14 px-4 py-3.5',
          className,
        )}
      >
        <InfoIcon size={18} aria-hidden className="shrink-0 text-warning" />
        <p className="min-w-0 flex-1 text-ctl">{refusedWords(t, locale, trouble.unsaved)}</p>
        <Button variant="secondary" size="sm" onClick={() => dismissKitTrouble(brandId)}>
          {t.editor.brandKit.dismiss}
        </Button>
      </div>
    )
  return (
    <div ref={shown} role="alert" data-testid="kit-changed" className={cn('flex items-start gap-2', className)}>
      <p className="min-w-0 flex-1 text-small text-danger">{refusedWords(t, locale, trouble.unsaved)}</p>
      <button
        type="button"
        aria-label={t.editor.brandKit.dismiss}
        title={t.editor.brandKit.dismiss}
        onClick={() => dismissKitTrouble(brandId)}
        className={iconButton}
      >
        <XIcon size={13} aria-hidden />
      </button>
    </div>
  )
}
