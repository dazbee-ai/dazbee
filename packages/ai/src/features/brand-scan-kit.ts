// What a brand scan writes into the brand kit: the kit's empty logo, colour roles and Heading and Body fonts from the
// site's branding, in one optimistic save once the scan's calls end; and the site's fonts Dazbee doesn't have and the
// accounts found, written beside the kit without changing when it was last saved. The kit's voice is the person's
// own: a scan never writes it.
import { and, eq, sql } from 'drizzle-orm'

import { brandKits } from '@dazbee/db'
import {
  type BrandKit,
  type BrandRole,
  brandRolesOf,
  type BrandStyle,
  type Color,
  type FontFamily,
  type FoundAccounts,
  LOGO_TAG,
  MAX_UPLOAD_BYTES,
  type SaveBrandKit,
  type StoredBrandKit,
  withBrandRole,
} from '@dazbee/schema'

import { matchFont, namedFamily } from '../brand-kit/font-match.ts'
import { listFonts } from '../brand-kit/fonts.ts'
import { fillBrandKit, getBrandKit, NEVER_SAVED } from '../brand-kit/save.ts'
import type { SiteRead } from '../functions/site-scrape.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'
import { type FetchedFile, FetchRefused, safeFetch, type SafeFetchSettings } from '../outside/safe-fetch.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import type { FeatureRun } from './types.ts'

/** The brand a scan fills: its id and its name. */
export interface ScannedBrand {
  id: string
  name: string
}

/** A logo's file as its site serves it, or as its `data:` link holds it. */
export type LogoFile = Pick<FetchedFile, 'bytes' | 'contentType'>

/** The kit's colour roles, each with the name Firecrawl's branding gives its colour. */
const COLOR_ROLES: readonly [BrandRole, string][] = [
  ['primary', 'primary'],
  ['secondary', 'secondary'],
  ['accent', 'accent'],
  ['background', 'background'],
  ['text', 'textPrimary'],
]

/** The kit's font roles, each with the roles Firecrawl's branding may give its font, the first found winning. */
const FONT_ROLES: readonly [BrandRole, readonly string[]][] = [
  ['heading', ['heading']],
  ['body', ['body', 'primary']],
]

/** How long fetching the site's logo may take. */
const LOGO_TIMEOUT_MS = 20_000

/**
 * Writes what a scan found into the brand's kit in one save, from the site: `logo`, its logo's file, when the kit has
 * none, and each colour and font role it hasn't set, a font only when Dazbee's catalog has the site's own family or one
 * its stack names. The site's fonts for empty roles that the catalog doesn't have are written beside the kit. The
 * accounts found, keeping the person's corrections, are written first, so a kit save that fails still leaves them. A
 * logo that can't be added is left out.
 */
export async function fillKitFromScan(
  on: FeatureRun,
  brand: ScannedBrand,
  { site, found = null, logo = null }: { site: SiteRead | null; found?: FoundAccounts | null; logo?: LogoFile | null },
): Promise<void> {
  if (found) await writeFoundAccounts(on, brand.id, found)
  const before = await getBrandKit(on.db, on.workspace, brand.id)
  const catalog =
    site && FONT_ROLES.some(([role]) => !roleSet(before, 'font', role))
      ? await listFonts(on.db, on.workspace, brand.id)
      : []
  const fonts = site ? siteFonts(before, site, catalog) : null
  const logoAsset = before.logoAssetId || !logo ? null : await addLogo(on, brand, logo)
  await fillBrandKit(on.db, on.workspace, brand.id, before, (kit) => ({
    kit: filledKit(kit, { logo: logoAsset, colors: site ? siteColors(site) : {}, fonts: fonts?.matched ?? {} }),
  }))
  await writeBesideKit(on, brand.id, fonts ? { unmatchedFonts: fonts.unmatched } : {})
}

/**
 * The file of the logo the site's branding links to, fetched once for the scan: the kit's Logo role and the brand core
 * are both made from it. Null when the site links to none, or when its link can't be fetched or holds nothing.
 */
export async function siteLogoFile(on: Pick<FeatureRun, 'outside'>, site: SiteRead): Promise<LogoFile | null> {
  const link = site.logo ? pictureLink(site.logo, site.url) : null
  return link ? logoFile(on.outside, link) : null
}

/** The file at the logo's link `link`, an outside address or a `data:` link; null when it can't be fetched. */
export async function logoFile(outside: SafeFetchSettings, link: string): Promise<LogoFile | null> {
  try {
    return (
      dataPicture(link) ?? (await safeFetch(link, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: LOGO_TIMEOUT_MS }, outside))
    )
  } catch (error) {
    const log = error instanceof FetchRefused ? console.warn : console.error
    log(JSON.stringify({ msg: 'brand scan logo not fetched', error: String(error) }))
    return null
  }
}

/** Writes a rebuilt style into the profile the brand's kit row holds; left out when it holds none. */
export async function writeStyle(on: FeatureRun, brand: string, style: BrandStyle): Promise<void> {
  await writeBesideKit(on, brand, { style })
}

/** The logo's link as one to fetch: a relative path made absolute against the page it was found on. */
function pictureLink(logo: string, page: string | null): string | null {
  if (logo.startsWith('data:')) return logo
  try {
    return new URL(logo, page ?? undefined).href
  } catch {
    return null
  }
}

/** Whether the kit sets the role. */
function roleSet(kit: BrandKit, kind: 'color' | 'font', role: BrandRole): boolean {
  return Boolean(brandRolesOf(kit, kind).find((each) => each.role === role)?.entry)
}

/**
 * The site's font for each font role the kit hasn't set: the catalog's family when it has the site's own or one its
 * stack names; otherwise the site's family is unmatched.
 */
function siteFonts(
  kit: BrandKit,
  site: SiteRead,
  catalog: readonly FontFamily[],
): { matched: Partial<Record<BrandRole, string>>; unmatched: string[] } {
  const matched: Partial<Record<BrandRole, string>> = {}
  const unmatched = new Set<string>()
  for (const [role, names] of FONT_ROLES) {
    if (roleSet(kit, 'font', role)) continue
    const family = names.map((name) => site.fonts.find((font) => font.role === name)?.family).find(Boolean)
    if (!family) continue
    const stack = family
      .split(',')
      .map((name) => name.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean)
    const match = matchFont(stack, [], catalog)
    const named = namedFamily(stack)
    if (match && match.match !== 'closest') matched[role] = match.family
    else if (named) unmatched.add(named)
  }
  return { matched, unmatched: [...unmatched] }
}

/**
 * The site's logo, its file `file`, added to the brand's asset library as a picture from outside is, named for the
 * brand and tagged logo: its asset's id, or null when it isn't a picture the library takes.
 */
async function addLogo(on: FeatureRun, brand: ScannedBrand, file: LogoFile): Promise<string | null> {
  try {
    const type = outsidePictureType(file, (message) => new PictureRefused(message))
    const key = await on.files.save(file.bytes, type)
    const assets = pictureAssets({ workspace: on.workspace, brand: brand.id, name: `${brand.name} logo` })
    return await on.db.transaction((tx) => assets.record(tx, { key, bytes: file.bytes }, LOGO_TAG))
  } catch (error) {
    const expected = error instanceof FetchRefused || error instanceof PictureRefused
    const log = expected ? console.warn : console.error
    log(JSON.stringify({ msg: 'brand scan logo left out', brand: brand.id, error: String(error) }))
    return null
  }
}

/** The picture a `data:` link holds, as a fetched file; null for any other link, or one that holds no picture. */
function dataPicture(link: string): Pick<FetchedFile, 'bytes' | 'contentType'> | null {
  // A parameter may have no value, as a site's `data:image/svg+xml;utf8,<svg ...>` logo has.
  const found = /^data:([\w/+.-]+)((?:;(?!base64[;,])[\w-]+(?:=[^;,]*)?)*)(;base64)?,(.*)$/s.exec(link)
  if (!found) return null
  const [, type = '', , base64, body = ''] = found
  let bytes: Buffer
  try {
    bytes = base64 ? Buffer.from(body, 'base64') : Buffer.from(percentDecoded(body), 'utf8')
  } catch {
    return null
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) return null
  return { bytes: new Uint8Array(bytes), contentType: type }
}

/** `body` with its %-escapes decoded; as written when it holds a bare %, as an SVG written raw may. */
function percentDecoded(body: string): string {
  try {
    return decodeURIComponent(body)
  } catch {
    return body
  }
}

/** The kit with its empty logo, colour roles and font roles filled, or null when it fills none. */
function filledKit(
  kit: StoredBrandKit,
  found: {
    logo: string | null
    colors: Partial<Record<BrandRole, Color>>
    fonts: Partial<Record<BrandRole, string>>
  },
): SaveBrandKit | null {
  let next: BrandKit = kitOf(kit)
  if (found.logo && !next.logoAssetId) next = { ...next, logoAssetId: found.logo }
  for (const [kind, values] of [
    ['color', found.colors],
    ['font', found.fonts],
  ] as const) {
    for (const [role, value] of Object.entries(values) as [BrandRole, string][]) {
      if (!roleSet(next, kind, role)) next = withBrandRole(next, kind, role, value)
    }
  }
  const same = next.logoAssetId === kit.logoAssetId && next.colors === kit.colors && next.fonts === kit.fonts
  return same ? null : { ...next, basedOn: kit.updatedAt }
}

/** The kit's own parts, as a save takes them. */
function kitOf(kit: StoredBrandKit): BrandKit {
  return {
    colors: kit.colors,
    fonts: kit.fonts,
    logoAssetId: kit.logoAssetId,
    voice: kit.voice,
    textStyles: kit.textStyles,
  }
}

/** The site's colours that read as colours, as `#RRGGBB`, each once, in the order of the colour roles. */
export function siteColourList(site: SiteRead): string[] {
  return [...new Set(Object.values(siteColors(site)).map((color) => color.slice(0, 7)))]
}

/** The site's colour for each colour role it gives one that reads as a colour. */
function siteColors(site: SiteRead): Partial<Record<BrandRole, Color>> {
  const colors: Partial<Record<BrandRole, Color>> = {}
  for (const [role, name] of COLOR_ROLES) {
    const color = parseColor(site.colors[name])
    if (color) colors[role] = color
  }
  return colors
}

/**
 * A CSS colour as an opaque `#RRGGBBFF`, from `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` or `rgb()`/`rgba()`; null for
 * anything else, and for a colour more than half see-through, which no brand colour is.
 */
function parseColor(text: string | undefined): Color | null {
  const value = text?.trim().toLowerCase() ?? ''
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)?.[1]
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex
    if (full.length === 8 && parseInt(full.slice(6), 16) / 255 < 0.5) return null
    return `#${full.slice(0, 6)}ff`.toUpperCase()
  }
  const call = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(value)
  if (!call) return null
  const [r, g, b] = [call[1], call[2], call[3]].map((v) => Math.round(Math.min(255, Number(v))))
  const alphaText = call[4]
  const alpha =
    alphaText === undefined ? 1 : alphaText.endsWith('%') ? Number(alphaText.slice(0, -1)) / 100 : Number(alphaText)
  if (!(alpha >= 0.5)) return null
  const two = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, '0')
  return `#${two(r ?? 0)}${two(g ?? 0)}${two(b ?? 0)}ff`.toUpperCase()
}

/**
 * Writes the unmatched fonts on the brand's kit row, made when missing, as never saved; a style is written into the
 * profile the row holds, and left out when it holds none. The row is held while the profile is read and written, so an
 * edit the person stores meanwhile is kept.
 */
async function writeBesideKit(
  on: FeatureRun,
  brand: string,
  change: { style?: BrandStyle; unmatchedFonts?: string[] },
): Promise<void> {
  if (Object.keys(change).length === 0) return
  const mine = and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, on.workspace))
  await on.db.transaction(async (tx) => {
    await tx
      .insert(brandKits)
      .values({ brandId: brand, workspaceId: on.workspace, updatedAt: NEVER_SAVED })
      .onConflictDoNothing()
    const [row] = await tx.select({ profile: brandKits.profile }).from(brandKits).where(mine).for('update')
    const before = row?.profile ?? null
    const profile = change.style && before ? { ...before, style: change.style } : undefined
    const set = {
      ...(profile ? { profile } : {}),
      ...(change.unmatchedFonts ? { unmatchedFonts: change.unmatchedFonts } : {}),
    }
    if (Object.keys(set).length > 0) await tx.update(brandKits).set(set).where(mine)
  })
}

/** Writes the accounts the scan found on the brand's kit row, made when missing, keeping the person's corrections. */
async function writeFoundAccounts(on: FeatureRun, brand: string, found: FoundAccounts): Promise<void> {
  const kept = sql`jsonb_build_object('found', ${JSON.stringify(found)}::jsonb, 'corrected', coalesce(${brandKits.accounts} -> 'corrected', '{}'::jsonb))`
  await on.db
    .insert(brandKits)
    .values({ brandId: brand, workspaceId: on.workspace, updatedAt: NEVER_SAVED, accounts: { found, corrected: {} } })
    .onConflictDoUpdate({ target: brandKits.brandId, set: { accounts: kept } })
}
