// The brand kit laid out as the Brand kit page's form is, for a member who may only view it: each
// colour's swatch, name and value and each font's name and family, the brand roles first, then the
// logo and the tone of voice, and each text style's name and settings, with nothing that changes
// them, with the brand's accounts and the brand core and looks the scan found above, or for a kit without looks the
// brand profile and past ads the scan wrote and kept below. A part the kit has nothing in is left out, but for the
// logo's.
import {
  type BrandAccounts,
  type BrandKit,
  type BrandProfile,
  type BrandTextStyle,
  brandTextStyleFamily,
  inBrandRoleOrder,
  type KitLooksView,
  type PastAdView,
} from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'
import { hexOf, hexText } from '@/lib/colour.ts'
import type { Messages } from '@/lib/i18n/index.ts'

import { BrandAccounts as BrandAccountsRow } from './brand-accounts.tsx'
import { BrandProfileCard } from './brand-profile.tsx'
import { weightName } from './font-catalog.ts'
import { KitCore } from './kit-core.tsx'
import { KitLooks } from './kit-looks.tsx'
import { kitEntryName } from './kit-names.ts'
import { PastAds } from './past-ads.tsx'
import { letterSpacingUnit } from './text-style-fields.ts'

const HEADING = 'text-ctl-lg font-semibold text-text'
const SECTION = 'flex min-w-0 flex-col gap-3.5 rounded-[1.25rem] border border-line-strong bg-bg px-5 py-4.5'

/** A text style's settings in a line: its family, weight and slant, line height, letter spacing and case. */
function textStyleDetails(t: Messages, kit: BrandKit, style: BrandTextStyle) {
  const { props, fonts, actions } = t.editor
  const weight = weightName(fonts.weights, style.fontWeight)
  return [
    brandTextStyleFamily(kit, style) ?? t.editor.brandKit.notSet,
    style.fontStyle === 'italic' ? `${weight} ${actions.italic}` : weight,
    `${props.lineHeight} ${style.lineHeight ?? props.lineHeightAuto}`,
    `${props.letterSpacing} ${style.letterSpacing.value}${letterSpacingUnit(style.letterSpacing)}`,
    props.textCases[style.textCase ?? 'none'],
  ].join(' · ')
}

export function KitView({
  t,
  workspaceId,
  brandId,
  kit,
  profile,
  accounts,
  pastAds,
  looks,
}: {
  t: Messages
  workspaceId: string
  brandId: string
  kit: BrandKit
  /** The brand profile the scan wrote, or null before one. */
  profile: BrandProfile | null
  /** The accounts the scan found and the person corrected, null before both. */
  accounts: BrandAccounts | null
  /** The past ads the scan kept. */
  pastAds: PastAdView[]
  /** The brand's looks and brand core, with every design its scans kept. */
  looks: KitLooksView
}) {
  const found = looks.looks
  return (
    <div className="flex flex-col gap-4">
      {accounts && (
        <div className="rounded-card border border-line bg-card [&>div]:border-t-0">
          <BrandAccountsRow accounts={accounts} />
        </div>
      )}
      {found && (
        <>
          <KitCore workspaceId={workspaceId} brandId={brandId} core={found.core} logoAssetId={kit.logoAssetId} />
          <KitLooks workspaceId={workspaceId} brandId={brandId} view={{ ...looks, looks: found }} />
        </>
      )}
      <KitParts t={t} workspaceId={workspaceId} brandId={brandId} kit={kit} ownVoice={found !== null} />
      {!found && (
        <>
          <BrandProfileCard profile={profile} />
          <PastAds workspaceId={workspaceId} brandId={brandId} ads={pastAds} />
        </>
      )}
    </div>
  )
}

/** The kit's colours, fonts, logo, voice and text styles. */
function KitParts({
  t,
  workspaceId,
  brandId,
  kit,
  ownVoice,
}: {
  t: Messages
  workspaceId: string
  brandId: string
  kit: BrandKit
  /** The kit has a voice its scans read, so the voice here is the person's own words, which replace it. */
  ownVoice: boolean
}) {
  const w = t.editor.brandKit
  return (
    <div data-testid="kit-view" className="grid gap-4 md:grid-cols-2">
      {kit.colors.length > 0 && (
        <section aria-labelledby="kit-colors" className={SECTION}>
          <h3 id="kit-colors" className={HEADING}>
            {w.colors}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {inBrandRoleOrder('color', kit.colors).map((colour) => (
              <li key={colour.token} data-token={colour.token} className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="h-12 w-10 shrink-0 rounded-[0.75rem] border border-line-strong"
                  style={{ background: hexOf(colour.value) }}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-small font-medium">{kitEntryName(w.brandRoles, 'color', colour)}</span>
                  <span className="font-mono text-tiny text-muted uppercase">{hexText(colour.value)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {kit.fonts.length > 0 && (
        <section aria-labelledby="kit-fonts" className={SECTION}>
          <h3 id="kit-fonts" className={HEADING}>
            {w.fonts}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {inBrandRoleOrder('font', kit.fonts).map((font) => (
              <li key={font.token} data-token={font.token} className="flex min-w-0 flex-col">
                <span className="truncate text-small font-medium">{kitEntryName(w.brandRoles, 'font', font)}</span>
                <span className="truncate text-tiny text-muted">{font.family}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex min-w-0 flex-col gap-3">
        <section aria-labelledby="kit-logo" className={SECTION}>
          <h3 id="kit-logo" className={HEADING}>
            {w.logo}
          </h3>
          {kit.logoAssetId ? (
            <img
              src={brandPath(workspaceId, brandId, 'assets', kit.logoAssetId, 'thumbnail')}
              alt={w.logo}
              className="size-16 rounded-[0.75rem] border border-line bg-bg/40 object-contain"
            />
          ) : (
            <p className="text-small text-muted">{w.noLogo}</p>
          )}
        </section>
        {kit.voice.trim() && (
          <section aria-labelledby="kit-voice" className={SECTION}>
            <h3 id="kit-voice" className={HEADING}>
              {ownVoice ? w.ownVoice : w.voice}
            </h3>
            <p className="text-small whitespace-pre-line">{kit.voice}</p>
          </section>
        )}
      </div>
      {kit.textStyles.length > 0 && (
        <section aria-labelledby="kit-text-styles" className={`${SECTION} md:col-span-2 xl:col-span-3`}>
          <h3 id="kit-text-styles" className={HEADING}>
            {w.textStyles}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {kit.textStyles.map((style) => (
              <li key={style.token} data-token={style.token} className="flex min-w-0 flex-col">
                <span className="truncate text-small font-medium">{style.name}</span>
                <span className="text-tiny text-muted">{textStyleDetails(t, kit, style)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
