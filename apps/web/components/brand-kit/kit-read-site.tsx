'use client'

// Read from website on the Brand kit page: a popover asking for the brand's website, and Read, which fills the kit's logo, colours and fonts again from the
// site. A change still waiting is saved first; the kit shows what the read left once it is done.
import { type ReactElement, useState } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { CircleNotchIcon } from '@/components/ui/icons.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { loadKit, saveWaitingKit } from './use-brand-kit.ts'

export function KitReadSite({
  workspaceId,
  brandId,
  website,
  trigger,
}: {
  workspaceId: string
  brandId: string
  /** The address the field starts with. */
  website?: string | undefined
  /** The button the popover opens from. */
  trigger: ReactElement
}) {
  const t = useMessages().library.kitPage
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(website ?? '')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const read = async () => {
    if (!url.trim() || reading) return
    setReading(true)
    setError(null)
    saveWaitingKit(brandId)
    try {
      await readJson(
        await fetch(brandPath(workspaceId, brandId, 'kit', 'from-website'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: url.trim(), replace: true }),
        }),
      )
      await loadKit(workspaceId, brandId)
      setOpen(false)
    } catch (e) {
      setError(format(t.readFailed, { reason: e instanceof Error ? e.message : String(e) }))
    } finally {
      setReading(false)
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={t.readSite}
      place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
      className="w-80 p-3"
      trigger={trigger}
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void read()
        }}
      >
        <label htmlFor="kit-site" className="text-label font-semibold">
          {t.siteLabel}
        </label>
        <Field
          id="kit-site"
          name="site"
          required
          autoFocus
          autoComplete="url"
          maxLength={2048}
          placeholder={t.sitePlaceholder}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="h-10 text-body"
        />
        <p className="text-tiny text-muted">{t.readLine}</p>
        {error && (
          <p role="alert" className="text-tiny text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={reading || !url.trim()} className="self-end">
          {reading && <CircleNotchIcon size={14} aria-hidden className="animate-spin" />}
          {reading ? t.reading : t.read}
        </Button>
      </form>
    </Popover>
  )
}
