// What a brand scan writes into the brand kit: the kit's empty logo, colour roles and Heading and Body fonts from the
// site's branding, its empty voice from the profile, saved through the kit's optimistic save; and the profile and the
// site's fonts Dazbee doesn't have, written beside the kit without changing when it was last saved.
import { and, eq } from 'drizzle-orm'

import { brandKits } from '@dazbee/db'
import {
  type BrandKit,
  type BrandProfile,
  type BrandProfileAnswer,
  type BrandRole,
  brandRolesOf,
  type Color,
  type FontFamily,
  LOGO_TAG,
  MAX_UPLOAD_BYTES,
  type SaveBrandKit,
  scannedProfile,
  type StoredBrandKit,
  withBrandRole,
} from '@dazbee/schema'

import { matchFont } from '../brand-kit/font-match.ts'
import { listFonts } from '../brand-kit/fonts.ts'
import { fillBrandKit, getBrandKit, NEVER_SAVED } from '../brand-kit/save.ts'
import type { SiteRead } from '../functions/site-scrape.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'
import { type FetchedFile, FetchRefused, safeFetch } from '../outside/safe-fetch.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import type { FeatureRun } from './types.ts'

/** The brand a scan fills: its id and its name. */
export interface ScannedBrand {
  id: string
  name: string
}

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
 * Fills the brand's kit from what its site gave: its logo when the kit has none, each colour and font role it hasn't
 * set, a font only when Dazbee's catalog has the site's own family or one its stack names. The site's fonts for empty
 * roles that the catalog doesn't have are kept as the kit's unmatched fonts. A logo that can't be fetched or isn't a
 * picture is left out.
 */
export async function fillKitFromSite(on: FeatureRun, brand: ScannedBrand, site: SiteRead): Promise<void> {
  const before = await getBrandKit(on.db, on.workspace, brand.id)
  const catalog = FONT_ROLES.some(([role]) => !roleSet(before, 'font', role))
    ? await listFonts(on.db, on.workspace, brand.id)
    : []
  const fonts = siteFonts(before, site, catalog)
  const logoLink = site.logo ? pictureLink(site.logo, site.url) : null
  const logo = before.logoAssetId || !logoLink ? null : await addLogo(on, brand, logoLink)
  await fillBrandKit(on.db, on.workspace, brand.id, before, (kit) => ({
    kit: filledKit(kit, { logo, colors: siteColors(site), fonts: fonts.matched }),
  }))
  await writeBesideKit(on, brand.id, { unmatchedFonts: fonts.unmatched })
}

/**
 * Writes the profile the scan's answer makes, keeping each field the person edited, and fills the kit's voice from
 * it when the kit has none.
 */
export async function writeProfile(on: FeatureRun, brand: ScannedBrand, answer: BrandProfileAnswer): Promise<void> {
  const [row] = await on.db
    .select({ profile: brandKits.profile })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brand.id), eq(brandKits.workspaceId, on.workspace)))
  const profile = scannedProfile(answer, row?.profile ?? null, new Date())
  await writeBesideKit(on, brand.id, { profile })
  const voice = profile.voice.edited ?? profile.voice.scanned
  if (!voice) return
  const before = await getBrandKit(on.db, on.workspace, brand.id)
  await fillBrandKit(on.db, on.workspace, brand.id, before, (kit) => ({
    kit: kit.voice ? null : { ...kitOf(kit), voice, basedOn: kit.updatedAt },
  }))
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
    if (match && match.match !== 'closest') matched[role] = match.family
    else if (stack[0]) unmatched.add(stack[0])
  }
  return { matched, unmatched: [...unmatched] }
}

/**
 * The site's logo added to the brand's asset library as a picture from outside is, named for the brand and tagged
 * logo: its asset's id, or null when it can't be fetched or isn't a picture the library takes.
 */
async function addLogo(on: FeatureRun, brand: ScannedBrand, link: string): Promise<string | null> {
  try {
    const file =
      dataPicture(link) ??
      (await safeFetch(link, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: LOGO_TIMEOUT_MS }, on.outside))
    const type = outsidePictureType(file, (message) => new PictureRefused(message))
    const key = await on.files.save(file.bytes, type)
    const assets = pictureAssets({ workspace: on.workspace, brand: brand.id, name: `${brand.name} logo` })
    return await on.db.transaction((tx) => assets.record(tx, { key, bytes: file.bytes }, LOGO_TAG))
  } catch (error) {
    if (error instanceof FetchRefused || error instanceof PictureRefused) {
      console.warn(JSON.stringify({ msg: 'brand scan logo left out', error: error.message }))
      return null
    }
    throw error
  }
}

/** The picture a `data:` link holds, as a fetched file; null for any other link, or one that holds no picture. */
function dataPicture(link: string): Pick<FetchedFile, 'bytes' | 'contentType'> | null {
  const found = /^data:([\w/+.-]+)((?:;[\w-]+=[^;,]*)*)(;base64)?,(.*)$/s.exec(link)
  if (!found) return null
  const [, type = '', , base64, body = ''] = found
  let bytes: Buffer
  try {
    bytes = base64 ? Buffer.from(body, 'base64') : Buffer.from(decodeURIComponent(body), 'utf8')
  } catch {
    return null
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) return null
  return { bytes: new Uint8Array(bytes), contentType: type }
}

/** The kit with its empty logo, colour roles and font roles filled, or null when it fills none. */
function filledKit(
  kit: StoredBrandKit,
  site: { logo: string | null; colors: Partial<Record<BrandRole, Color>>; fonts: Partial<Record<BrandRole, string>> },
): SaveBrandKit | null {
  let next: BrandKit = kitOf(kit)
  if (site.logo && !next.logoAssetId) next = { ...next, logoAssetId: site.logo }
  for (const [kind, values] of [
    ['color', site.colors],
    ['font', site.fonts],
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

/** The site's colour for each colour role it gives one that reads as a colour. */
function siteColors(site: SiteRead): Partial<Record<BrandRole, Color>> {
  const colors: Partial<Record<BrandRole, Color>> = {}
  for (const [role, name] of COLOR_ROLES) {
    const color = parseColor(site.colors[name])
    if (color) colors[role] = color
  }
  return colors
}

/** A CSS colour as `#RRGGBBAA`, from `#rgb`, `#rrggbb`, `#rrggbbaa` or `rgb()`/`rgba()`; null for anything else. */
function parseColor(text: string | undefined): Color | null {
  const value = text?.trim().toLowerCase() ?? ''
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    return `#${full.length === 6 ? `${full}ff` : full}`.toUpperCase()
  }
  const call = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(value)
  if (!call) return null
  const [r, g, b] = [call[1], call[2], call[3]].map((v) => Math.round(Math.min(255, Number(v))))
  const alphaText = call[4]
  const alpha =
    alphaText === undefined ? 1 : alphaText.endsWith('%') ? Number(alphaText.slice(0, -1)) / 100 : Number(alphaText)
  const two = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, '0')
  return `#${two(r ?? 0)}${two(g ?? 0)}${two(b ?? 0)}${two(alpha * 255)}`.toUpperCase()
}

/** Writes the profile or the unmatched fonts on the brand's kit row, made when missing, as never saved. */
async function writeBesideKit(
  on: FeatureRun,
  brand: string,
  change: { profile: BrandProfile } | { unmatchedFonts: string[] },
): Promise<void> {
  await on.db
    .insert(brandKits)
    .values({ brandId: brand, workspaceId: on.workspace, updatedAt: NEVER_SAVED, ...change })
    .onConflictDoUpdate({ target: brandKits.brandId, set: change })
}
