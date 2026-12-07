'use client'

// Compact inline edit mode inside the editor's Brand flyout: Colours header with Done pill,
// single-line colour rows with swatch + name + hex + remove, compact expandable Text style cards,
// and Fonts / Logo / Tone of voice below. Every change saves through `useKitSaver` and updates
// bound layers immediately.
import { useEffect, useRef, useState } from 'react'

import {
  AssetSummary,
  BRAND_KIT_LIMITS,
  type BrandColor,
  type BrandKit,
  type BrandRole,
  brandRoleOf,
  brandRolesOf,
  type BrandTextStyle,
  brandTextStyleFamily,
  type FontFamily,
  freeToken,
  kitIsFull,
  newBrandTextStyle,
  withBrandRole,
  withoutBrandRole,
} from '@dazbee/schema'

import { nearest, weightName, weightsOf } from '@/components/brand-kit/font-catalog.ts'
import { KitFonts } from '@/components/brand-kit/kit-fonts.tsx'
import { rememberAssets } from '@/components/brand-kit/kit-logo.ts'
import type { KitBinding } from '@/components/brand-kit/kit-parts.ts'
import {
  keptLetterSpacing,
  keptLineHeight,
  textStyleFonts,
  textStyleFontValue,
} from '@/components/brand-kit/text-style-fields.ts'
import { shownKit } from '@/components/brand-kit/use-brand-kit.ts'
import { CaretDownIcon, PlusIcon, TextItalicIcon, UploadSimpleIcon, XIcon } from '@/components/ui/icons.tsx'
import { Select } from '@/components/ui/select.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf, hexText, parseHex } from '@/lib/colour.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { ASSET_ACCEPT, sendAsset } from '@/lib/upload-asset.ts'

const UNSET_PICK = '#808080FF'
const EVERY_WEIGHT = [100, 200, 300, 400, 500, 600, 700, 800, 900]
const CASES = ['none', 'upper', 'lower', 'title'] as const

const typedNumber = (text: string) => {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() === '' || !Number.isFinite(value) ? undefined : value
}

export function BrandKitInlineEdit({
  workspaceId,
  brandId,
  kit,
  catalog,
  change,
  binding,
  onDone,
}: {
  workspaceId: string
  brandId: string
  kit: BrandKit
  catalog: FontFamily[]
  change: (next: BrandKit) => void
  binding: KitBinding
  onDone: () => void
}) {
  const messages = useMessages()
  const t = messages.editor.brandKit
  const props = messages.editor.props
  const [expandedStyle, setExpandedStyle] = useState<string | null>(null)
  const [assets, setAssets] = useState<AssetSummary[]>([])
  const [upload, setUpload] = useState<{ progress: number } | { error: string } | null>(null)
  const logoInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch(brandPath(workspaceId, brandId, 'assets', 'data'))
      .then(async (res) => {
        if (!res.ok) return
        const listed = AssetSummary.array().parse(await res.json())
        rememberAssets(listed)
        setAssets(listed)
      })
      .catch(() => undefined)
  }, [workspaceId, brandId])

  const ownColors = kit.colors.filter((c) => !brandRoleOf('color', c.token))
  const colorsFull = kitIsFull(kit, 'color')
  const colorRoles = brandRolesOf(kit, 'color').filter((r) => r.entry || !colorsFull)
  const stylesFull = kit.textStyles.length >= BRAND_KIT_LIMITS.textStyle
  const families = [...new Set(catalog.map((f) => f.family))]

  const uploadLogo = (file: File) => {
    setUpload({ progress: 0 })
    sendAsset(workspaceId, brandId, file, (progress) => setUpload({ progress }))
      .then((asset) => {
        rememberAssets([asset])
        setAssets((all) => [asset, ...all])
        setUpload(null)
        const now = shownKit(brandId)
        if (now) change({ ...now, logoAssetId: asset.id })
      })
      .catch((e: unknown) => setUpload({ error: e instanceof Error ? e.message : String(e) }))
  }

  return (
    <div className="flex flex-col gap-4 px-1 pb-4">
      <section aria-labelledby="edit-kit-colors" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="edit-kit-colors" className="text-caption font-semibold text-text">
            {t.colors}
          </h3>
          <button
            type="button"
            onClick={onDone}
            className="inline-flex h-7.5 cursor-pointer items-center rounded-full bg-accent-solid px-3.5 text-tiny font-semibold text-on-accent hover:bg-accent-solid-hover"
          >
            {t.done}
          </button>
        </div>

        <ul className="flex flex-col gap-1.5">
          {colorRoles.map(({ role, entry }) => (
            <CompactColourRow key={role} role={role} entry={entry} kit={kit} change={change} />
          ))}
          {ownColors.map((entry, idx) => (
            <CompactColourRow key={entry.token} entry={entry} index={idx + 1} kit={kit} change={change} />
          ))}
        </ul>

        {!colorsFull && (
          <button
            type="button"
            onClick={() => {
              const name = format(t.newColor, { n: ownColors.length + 1 })
              change({ ...kit, colors: [...kit.colors, { token: freeToken(kit, name), name, value: '#000000FF' }] })
            }}
            className="inline-flex h-8.5 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[0.625rem] border border-dashed border-line-strong text-tiny font-medium text-muted hover:border-text hover:text-text"
          >
            <PlusIcon size={12} aria-hidden />
            {t.addColor}
          </button>
        )}
      </section>

      <section aria-labelledby="edit-kit-styles" className="flex flex-col gap-2 border-t border-line pt-3">
        <h3 id="edit-kit-styles" className="text-caption font-semibold text-text">
          {t.textStyles}
        </h3>

        <ul className="flex flex-col gap-1.5">
          {kit.textStyles.map((style, idx) => {
            const expanded = expandedStyle === style.token
            const family = brandTextStyleFamily(kit, style)
            const known = catalog.find((f) => f.family === family)
            const familyWeights = weightsOf(known)
            const weights = familyWeights.length > 0 ? familyWeights : EVERY_WEIGHT
            const weightChoices = [...new Set([...weights, style.fontWeight])].sort((a, b) => a - b)
            const fonts = textStyleFonts(
              kit,
              catalog.map((f) => f.family),
              t,
              style.font,
            )
            const set = (patch: Partial<BrandTextStyle>) =>
              change({
                ...kit,
                textStyles: kit.textStyles.map((s) => (s.token === style.token ? { ...s, ...patch } : s)),
              })
            const meta = [
              family,
              weightName(messages.editor.fonts.weights, style.fontWeight),
              style.lineHeight ? String(style.lineHeight) : props.lineHeightAuto,
            ]
              .filter(Boolean)
              .join(' · ')

            return (
              <li
                key={style.token}
                data-token={style.token}
                className="flex flex-col gap-2 rounded-[0.75rem] border border-line bg-bg p-2.5"
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={format(t.editStyle, { name: style.name })}
                    onClick={() => setExpandedStyle(expanded ? null : style.token)}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-start"
                  >
                    <span className="truncate text-small font-semibold text-text">{style.name}</span>
                    <span className="truncate font-mono text-micro text-muted">{meta}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={format(t.editStyle, { name: style.name })}
                    onClick={() => setExpandedStyle(expanded ? null : style.token)}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-row text-muted hover:bg-hover hover:text-text"
                  >
                    <CaretDownIcon
                      size={12}
                      aria-hidden
                      className={cn('transition-transform', expanded && 'rotate-180')}
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={format(t.remove, { name: style.name })}
                    onClick={() =>
                      change({ ...kit, textStyles: kit.textStyles.filter((s) => s.token !== style.token) })
                    }
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-row text-muted hover:bg-hover hover:text-danger"
                  >
                    <XIcon size={12} aria-hidden />
                  </button>
                </div>

                {expanded && (
                  <div className="flex flex-col gap-2 border-t border-line pt-2">
                    <input
                      name="text-style-name"
                      key={`name-${style.name}`}
                      defaultValue={style.name}
                      aria-label={format(t.textStyleName, { n: idx + 1 })}
                      maxLength={60}
                      onBlur={(e) => {
                        const typed = e.target.value.trim()
                        if (typed && typed !== style.name) set({ name: typed })
                        else e.target.value = style.name
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      className="h-8 rounded-[0.5rem] border border-line bg-surface px-2 text-small text-text outline-none focus:border-accent"
                    />
                    <div className="flex items-center gap-1.5">
                      <Select
                        name="text-style-font"
                        label={format(t.textStyleFont, { name: style.name })}
                        value={textStyleFontValue(style.font)}
                        options={fonts.map(({ value, label }) => ({ value, label }))}
                        onChange={(value) => {
                          const picked = fonts.find((f) => f.value === value)
                          if (!picked) return
                          const nextKnown = catalog.find(
                            (f) => f.family === brandTextStyleFamily(kit, { ...style, font: picked.font }),
                          )
                          const nextWeights = weightsOf(nextKnown)
                          const fontWeight =
                            nextWeights.length > 0 ? nearest(nextWeights, style.fontWeight) : style.fontWeight
                          set({ font: picked.font, fontWeight })
                        }}
                        className="h-7 min-w-0 flex-1 bg-surface px-2 text-tiny"
                      />
                      <Select
                        name="text-style-weight"
                        label={format(t.textStyleWeight, { name: style.name })}
                        value={String(style.fontWeight)}
                        options={weightChoices.map((w) => ({
                          value: String(w),
                          label: weightName(messages.editor.fonts.weights, w),
                        }))}
                        onChange={(w) => set({ fontWeight: Number(w) })}
                        className="h-7 w-24 shrink-0 bg-surface px-2 text-tiny"
                      />
                      <button
                        type="button"
                        aria-label={format(t.textStyleItalic, { name: style.name })}
                        aria-pressed={style.fontStyle === 'italic'}
                        onClick={() => set({ fontStyle: style.fontStyle === 'italic' ? 'normal' : 'italic' })}
                        className={cn(
                          'grid size-7 shrink-0 cursor-pointer place-items-center rounded-[0.5rem] border border-line text-muted hover:text-text',
                          style.fontStyle === 'italic' && 'border-accent bg-accent-soft text-accent-text',
                        )}
                      >
                        <TextItalicIcon size={13} aria-hidden />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="flex flex-col gap-0.5 text-micro text-muted">
                        <span>{props.lineHeight}</span>
                        <input
                          name="text-style-line-height"
                          type="number"
                          step={0.05}
                          defaultValue={style.lineHeight ?? ''}
                          placeholder={props.lineHeightAuto}
                          onBlur={(e) => {
                            const lineHeight = keptLineHeight(typedNumber(e.target.value))
                            if (lineHeight !== style.lineHeight) set({ lineHeight })
                          }}
                          className="h-7 rounded-[0.5rem] border border-line bg-surface px-2 font-mono text-tiny text-text outline-none focus:border-accent"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-micro text-muted">
                        <span>{props.letterSpacing}</span>
                        <input
                          name="text-style-letter-spacing"
                          type="number"
                          step={0.5}
                          defaultValue={style.letterSpacing.value}
                          onBlur={(e) => {
                            const value = keptLetterSpacing(typedNumber(e.target.value))
                            if (value !== style.letterSpacing.value) {
                              set({ letterSpacing: { ...style.letterSpacing, value } })
                            }
                          }}
                          className="h-7 rounded-[0.5rem] border border-line bg-surface px-2 font-mono text-tiny text-text outline-none focus:border-accent"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-micro text-muted">
                        <span>{props.textCase}</span>
                        <Select
                          name="text-style-case"
                          label={format(t.textStyleCase, { name: style.name })}
                          value={style.textCase ?? 'none'}
                          options={CASES.map((c) => ({ value: c, label: props.textCases[c] }))}
                          onChange={(c) =>
                            set({ textCase: c === 'none' ? undefined : (c as BrandTextStyle['textCase']) })
                          }
                          className="h-7 bg-surface px-1.5 text-tiny"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>

        {!stylesFull && (
          <button
            type="button"
            onClick={() => {
              const style = newBrandTextStyle(kit, (preset, n) =>
                preset ? t.textStyleNames[preset] : format(t.newTextStyle, { n }),
              )
              change({ ...kit, textStyles: [...kit.textStyles, style] })
              setExpandedStyle(style.token)
            }}
            className="inline-flex h-8.5 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[0.625rem] border border-dashed border-line-strong text-tiny font-medium text-muted hover:border-text hover:text-text"
          >
            <PlusIcon size={12} aria-hidden />
            {t.addTextStyle}
          </button>
        )}
      </section>

      <KitFonts
        kit={kit}
        change={change}
        binding={binding}
        section="flex flex-col gap-2 border-t border-line pt-3"
        families={families}
      />

      <section aria-labelledby="edit-kit-logo" className="flex flex-col gap-2 border-t border-line pt-3">
        <h3 id="edit-kit-logo" className="text-caption font-semibold text-text">
          {t.logo}
        </h3>
        <div className="flex items-center gap-2">
          <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[0.5rem] border border-line bg-bg p-1">
            {kit.logoAssetId && (
              <img
                src={brandPath(workspaceId, brandId, 'assets', kit.logoAssetId, 'thumbnail')}
                alt=""
                className="size-full object-contain"
              />
            )}
          </div>
          <Select
            name="logo"
            label={t.logo}
            value={kit.logoAssetId ?? ''}
            options={[{ value: '', label: t.noLogo }, ...assets.map((a) => ({ value: a.id, label: a.name || a.id }))]}
            onChange={(id) => change({ ...kit, logoAssetId: id || null })}
            className="h-8 min-w-0 flex-1 bg-bg px-2 text-small"
          />
          <button
            type="button"
            aria-label={t.uploadLogo}
            title={t.uploadLogo}
            disabled={upload !== null && 'progress' in upload}
            onClick={() => logoInput.current?.click()}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[0.5rem] border border-line bg-bg text-muted hover:text-text"
          >
            <UploadSimpleIcon size={14} aria-hidden />
          </button>
          <input
            ref={logoInput}
            name="logo-file"
            type="file"
            accept={ASSET_ACCEPT}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) uploadLogo(file)
            }}
          />
        </div>
        {upload && 'progress' in upload && (
          <p role="status" className="text-tiny text-muted tabular-nums">
            {format(t.uploading, { percent: Math.round(upload.progress * 100) })}
          </p>
        )}
        {upload && 'error' in upload && (
          <p role="alert" className="text-tiny text-danger">
            {format(t.uploadFailed, { reason: upload.error })}
          </p>
        )}
      </section>

      <section aria-labelledby="edit-kit-voice" className="flex flex-col gap-2 border-t border-line pt-3">
        <h3 id="edit-kit-voice" className="text-caption font-semibold text-text">
          {t.voice}
        </h3>
        <textarea
          name="voice"
          key={`voice-${kit.voice}`}
          defaultValue={kit.voice}
          aria-label={t.voice}
          placeholder={t.voiceHint}
          maxLength={2000}
          rows={3}
          onBlur={(e) => e.target.value !== kit.voice && change({ ...kit, voice: e.target.value })}
          className="resize-y rounded-[0.625rem] border border-line bg-bg px-2.5 py-2 text-small placeholder:text-subtle focus:border-accent focus:outline-none"
        />
      </section>
    </div>
  )
}

function CompactColourRow({
  role,
  entry,
  index,
  kit,
  change,
}: {
  role?: BrandRole
  entry: BrandColor | undefined
  index?: number
  kit: BrandKit
  change: (next: BrandKit) => void
}) {
  const t = useMessages().editor.brandKit
  const name = role ? t.brandRoles[role] : (entry?.name ?? '')
  const token = role ?? entry?.token ?? ''

  const set = (patch: Partial<BrandColor>) => {
    if (role && patch.value) return change(withBrandRole(kit, 'color', role, patch.value))
    change({ ...kit, colors: kit.colors.map((c) => (c.token === token ? { ...c, ...patch } : c)) })
  }
  const remove = () =>
    change(
      role ? withoutBrandRole(kit, 'color', role) : { ...kit, colors: kit.colors.filter((c) => c.token !== token) },
    )

  return (
    <li data-token={token} className="flex items-center gap-2 rounded-[0.625rem] border border-line bg-bg px-2 py-1.5">
      <input
        name="colour"
        type="color"
        value={hexOf(entry?.value ?? UNSET_PICK)}
        aria-label={format(t.pick, { name })}
        onChange={(e) => set({ value: `${e.target.value}${entry?.value.slice(7) ?? 'FF'}`.toUpperCase() })}
        className={cn(
          'size-7 shrink-0 cursor-pointer rounded-[0.4375rem] border border-line-strong bg-transparent p-0 [&::-webkit-color-swatch]:rounded-[0.375rem] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0',
          !entry && 'border-dashed [&::-webkit-color-swatch]:opacity-0',
        )}
      />
      {role ? (
        <span className="min-w-0 flex-1 truncate text-small font-medium text-text">{name}</span>
      ) : (
        <input
          name="colour-name"
          key={`name-${name}`}
          defaultValue={name}
          aria-label={format(t.colorName, { n: index ?? 1 })}
          maxLength={60}
          onBlur={(e) =>
            e.target.value.trim() && e.target.value.trim() !== name && set({ name: e.target.value.trim() })
          }
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-7 min-w-0 flex-1 rounded bg-transparent px-1 text-small font-medium text-text outline-none focus:bg-surface"
        />
      )}
      <input
        name="colour-hex"
        key={`hex-${entry?.value ?? ''}`}
        defaultValue={entry ? hexText(entry.value) : ''}
        placeholder={entry ? undefined : t.notSet}
        aria-label={format(t.colorValue, { name })}
        spellCheck={false}
        onBlur={(e) => {
          const value = parseHex(e.target.value)
          if (value && value !== entry?.value) set({ value })
          else e.target.value = entry ? hexText(entry.value) : ''
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="h-7 w-18 shrink-0 rounded-[0.4375rem] bg-surface px-1.5 text-center font-mono text-micro uppercase text-text outline-none placeholder:font-sans placeholder:normal-case focus:ring-1 focus:ring-accent"
      />
      {entry && (
        <button
          type="button"
          aria-label={format(t.remove, { name })}
          onClick={remove}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-row text-muted hover:bg-hover hover:text-danger"
        >
          <XIcon size={12} aria-hidden />
        </button>
      )}
    </li>
  )
}
