'use client'

// The fonts the brand's site uses that Dazbee doesn't have, in the Brand kit page's Fonts card: "Your site uses X:
// upload it", for each one the brand's catalog still lacks. An upload joins the catalog and fills the first font role
// the kit hasn't set, Heading then Body, so the kit draws in the site's own face.
import { useState } from 'react'

import { type BrandKit, brandRolesOf, FontFace, type FontFamily, withBrandRole } from '@dazbee/schema'

import { UploadSimpleIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON } from '@/components/ui/looks.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { shownKit } from './use-brand-kit.ts'

/** The site's fonts the catalog lacks, by name, matched without regard to case. */
export function fontsToUpload(unmatched: readonly string[], catalog: readonly FontFamily[]): string[] {
  const have = new Set(catalog.map((f) => f.family.toLowerCase()))
  return unmatched.filter((name) => !have.has(name.toLowerCase()))
}

export function UnmatchedFonts({
  workspaceId,
  brandId,
  kit,
  change,
  fonts,
  onUploaded,
}: {
  workspaceId: string
  brandId: string
  kit: BrandKit
  change: (next: BrandKit) => void
  /** The site's fonts the catalog lacks. */
  fonts: readonly string[]
  /** Fetches the catalog again once a font is uploaded. */
  onUploaded: () => Promise<void>
}) {
  const t = useMessages().library.kitPage.fonts
  const [uploading, setUploading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (fonts.length === 0) return null

  const upload = async (name: string, file: File) => {
    setUploading(name)
    setError(null)
    try {
      const form = new FormData()
      form.set('file', file)
      const face = FontFace.parse(
        await readJson(await fetch(brandPath(workspaceId, brandId, 'fonts'), { method: 'POST', body: form })),
      )
      await onUploaded()
      // The kit as it shows now, with any change made while the font uploaded.
      const now = shownKit(brandId) ?? kit
      const empty = brandRolesOf(now, 'font').find((r) => !r.entry)
      if (empty) change(withBrandRole(now, 'font', empty.role, face.family))
    } catch (e) {
      setError(format(t.uploadFailed, { reason: e instanceof Error ? e.message : String(e) }))
    } finally {
      setUploading(null)
    }
  }

  return (
    <ul className="flex flex-col gap-2" data-testid="unmatched-fonts">
      {fonts.map((name) => (
        <li key={name} className="flex flex-wrap items-center justify-between gap-2 text-small text-text">
          <span>{format(t.unmatched, { font: name })}</span>
          <label className={cn(DASHED_BUTTON, 'h-8 px-3', uploading && 'pointer-events-none opacity-60')}>
            <UploadSimpleIcon size={14} aria-hidden />
            {uploading === name ? t.uploading : t.upload}
            <input
              type="file"
              name="font-file"
              accept=".ttf,.otf,font/ttf,font/otf"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void upload(name, file)
              }}
            />
          </label>
        </li>
      ))}
      {error && (
        <li role="alert" className="text-tiny text-danger">
          {error}
        </li>
      )}
    </ul>
  )
}
