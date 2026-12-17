'use client'

// The brand kit's form (#53, #200): colours with names and values, fonts with names and families,
// text styles, the logo and the tone of voice. Each change shows at once and is saved a moment
// later. The editor's Brand flyout shows it in its Edit mode, with buttons that bind the selected
// layers to a colour or font; the Brand kit page shows it laid out wide, without them.
import { useCallback, useEffect, useMemo, useState } from 'react'

import { AssetSummary, type BrandKit } from '@dazbee/schema'

import { AssetPickerButton } from '@/components/assets/asset-picker-button.tsx'
import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { ImageIcon, ImagesIcon, UploadSimpleIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { useFontCatalog } from './font-catalog.ts'
import { KitColours } from './kit-colours.tsx'
import { KitFonts } from './kit-fonts.tsx'
import { rememberAssets } from './kit-logo.ts'
import { heading, iconButton, type KitBinding } from './kit-parts.ts'
import { KitTextStyles } from './kit-text-styles.tsx'
import { changeKit, saveWaitingKit } from './use-brand-kit.ts'

/**
 * Shows a kit change at once and saves it a moment later; a change still waiting is saved when the
 * component using this goes.
 */
export function useKitSaver(workspaceId: string, brandId: string) {
  useEffect(() => () => saveWaitingKit(brandId), [brandId])
  const change = useCallback((next: BrandKit) => changeKit(workspaceId, brandId, next), [workspaceId, brandId])
  return { change }
}

export function KitEditor({
  workspaceId,
  brandId,
  kit,
  change,
  binding,
  wide = false,
  unmatchedFonts = [],
  ownVoice = false,
}: {
  workspaceId: string
  brandId: string
  kit: BrandKit
  change: (next: BrandKit) => void
  binding?: KitBinding
  /** Laid out across the brand home's panel instead of down the editor's flyout. */
  wide?: boolean
  /** The fonts the brand's site uses that Dazbee doesn't have, offered for upload on the Brand kit page. */
  unmatchedFonts?: readonly string[]
  /** The kit has a voice its scans read, so the voice here is the person's own words, which replace it. */
  ownVoice?: boolean
}) {
  const t = useMessages().editor.brandKit
  const [assets, setAssets] = useState<AssetSummary[]>([])
  const { catalog, refresh } = useFontCatalog(workspaceId, brandId)

  useEffect(() => {
    const controller = new AbortController()
    fetch(brandPath(workspaceId, brandId, 'assets', 'data'), { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || controller.signal.aborted) return
        const listed = AssetSummary.array().parse(await response.json())
        if (controller.signal.aborted) return
        rememberAssets(listed)
        setAssets(listed)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [workspaceId, brandId])

  // Wide: the Brand kit mock's cards, each headed by its name in the body face rather than small capitals.
  const section = wide
    ? 'flex min-w-0 flex-col gap-3.5 rounded-card border border-line bg-card p-6 [&>h3]:text-ctl-lg [&>h3]:font-semibold [&>h3]:tracking-normal [&>h3]:text-text [&>h3]:normal-case'
    : 'flex flex-col gap-2.5 border-t border-line px-4.5 py-4'
  const pickLogo = (asset: AssetSummary) => {
    rememberAssets([asset])
    setAssets((all) => [asset, ...all.filter((a) => a.id !== asset.id)])
    change({ ...kit, logoAssetId: asset.id })
  }
  const logoAsset = kit.logoAssetId ? assets.find((a) => a.id === kit.logoAssetId) : undefined
  const families = useMemo(() => [...new Set(catalog.map((f) => f.family))], [catalog])
  const colours = <KitColours key="colours" kit={kit} change={change} binding={binding} section={section} wide={wide} />

  const fonts = (
    <KitFonts
      key="fonts"
      kit={kit}
      change={change}
      binding={binding}
      section={section}
      families={families}
      wide={wide ? { workspaceId, brandId, catalog, unmatched: unmatchedFonts, refreshCatalog: refresh } : undefined}
    />
  )

  const textStyles = (
    <KitTextStyles
      key="text-styles"
      workspaceId={workspaceId}
      brandId={brandId}
      kit={kit}
      change={change}
      section={section}
      catalog={catalog}
      wide={wide}
      binding={binding}
    />
  )

  const logoName = logoAsset?.name || (kit.logoAssetId ? t.logo : t.chooseLogo)
  const logoTile = (
    <div
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden border',
        wide
          ? kit.logoAssetId
            ? 'size-30 rounded-2xl border-accent bg-surface p-4'
            : 'size-30 rounded-2xl border-dashed border-line-strong text-subtle'
          : 'size-12 rounded-[0.75rem] border-line bg-bg/40',
      )}
    >
      {kit.logoAssetId ? (
        <img
          src={brandPath(workspaceId, brandId, 'assets', kit.logoAssetId, 'thumbnail')}
          alt=""
          className="size-full object-contain"
        />
      ) : (
        wide && <ImageIcon size={22} aria-hidden />
      )}
    </div>
  )

  const logo = wide ? (
    <section key="logo" aria-labelledby="kit-logo" className={section}>
      <h3 id="kit-logo" className={heading}>
        {t.logo}
      </h3>
      <div className="flex items-center gap-5">
        {logoTile}
        <div className="flex min-w-0 flex-col items-start gap-2.5">
          {kit.logoAssetId && <span className="max-w-full truncate font-mono text-label text-text">{logoName}</span>}
          <div className="flex flex-wrap gap-2">
            <AssetPickerButton
              context={{ workspaceId, brandId }}
              title={t.logo}
              testId="kit-logo-picker"
              showStock={false}
              side="bottom"
              className={cn(buttonStyles({ variant: 'secondary', size: 'md' }), !kit.logoAssetId && 'ps-3')}
              onPick={pickLogo}
            >
              {!kit.logoAssetId && <UploadSimpleIcon size={14} aria-hidden />}
              {kit.logoAssetId ? t.replaceLogo : t.chooseLogo}
            </AssetPickerButton>
            {kit.logoAssetId && (
              <Button variant="ghost" size="md" onClick={() => change({ ...kit, logoAssetId: null })}>
                {t.removeLogoShort}
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  ) : (
    <section key="logo" aria-labelledby="kit-logo" className={section}>
      <h3 id="kit-logo" className={heading}>
        {t.logo}
      </h3>
      <div className="flex items-center gap-2">
        {logoTile}
        <AssetPickerButton
          context={{ workspaceId, brandId }}
          title={t.logo}
          testId="kit-logo-picker"
          showStock={false}
          className={cn(
            'inline-flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-line bg-bg px-3 text-start text-small font-medium text-text transition-colors hover:border-line-strong hover:bg-hover',
            FOCUS_RING,
          )}
          onPick={pickLogo}
        >
          <ImagesIcon size={14} aria-hidden className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">{logoName}</span>
        </AssetPickerButton>
        {kit.logoAssetId && (
          <button
            type="button"
            aria-label={t.removeLogo}
            title={t.removeLogo}
            onClick={() => change({ ...kit, logoAssetId: null })}
            className={iconButton}
          >
            <XIcon size={14} aria-hidden />
          </button>
        )}
      </div>
    </section>
  )

  const voice = (
    <section key="voice" aria-labelledby="kit-voice" className={section}>
      <h3 id="kit-voice" className={heading}>
        {ownVoice ? t.ownVoice : t.voice}
      </h3>
      {ownVoice && <p className="text-small text-muted">{t.ownVoiceNote}</p>}
      <textarea
        name="voice"
        key={`voice-${kit.voice}`}
        defaultValue={kit.voice}
        aria-label={ownVoice ? t.ownVoice : t.voice}
        placeholder={t.voiceHint}
        maxLength={2000}
        rows={wide ? 5 : 3}
        onBlur={(e) => e.target.value !== kit.voice && change({ ...kit, voice: e.target.value })}
        className={cn(
          'resize-y border border-line placeholder:text-subtle hover:border-line-strong focus:border-accent focus:outline-none',
          wide
            ? 'min-h-32 flex-1 rounded-xl bg-bg px-3.5 py-3 text-body leading-relaxed'
            : 'rounded-[0.5rem] bg-bg/40 px-2 py-1.5 text-small',
        )}
      />
    </section>
  )

  // Wide: two columns of cards (Logo and Colours, Fonts and Voice), with Text styles across both.
  return wide ? (
    <div className="flex flex-col gap-3.5">
      <div className="grid gap-4 md:grid-cols-2">
        {logo}
        {colours}
        {fonts}
        {voice}
        <div className="md:col-span-2">{textStyles}</div>
      </div>
    </div>
  ) : (
    <>
      {colours}
      {fonts}
      {textStyles}
      {logo}
      {voice}
    </>
  )
}
