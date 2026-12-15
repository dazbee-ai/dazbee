// The font catalog as a brand sees it: every Google face, shared by every workspace, and the fonts the brand
// uploads, its own. A brand's upload of a family Google also has is the one that brand sees.
import { and, eq, inArray, or } from 'drizzle-orm'

import { type Db, fontFaces } from '@dazbee/db'
import type { GoogleFamily } from '@dazbee/fonts'
import { GOOGLE_FONTS } from '@dazbee/fonts/google'
import { byCodeUnits, type FontFace, type FontFamily } from '@dazbee/schema'

type Row = typeof fontFaces.$inferSelect

export const toFontFace = (row: Row): FontFace => ({
  id: row.id,
  family: row.family,
  weight: row.weight,
  ...(row.weightMin !== null && row.weightMax !== null ? { weights: { min: row.weightMin, max: row.weightMax } } : {}),
  style: row.style,
  source: row.source,
  byteSize: row.byteSize,
})

/** What a brand can use: every Google face and the brand's own uploads. */
export const fontsVisibleTo = (workspaceId: string, brandId: string) =>
  or(eq(fontFaces.source, 'google'), and(eq(fontFaces.workspaceId, workspaceId), eq(fontFaces.brandId, brandId)))
const byFace = (a: Row, b: Row) => (a.style === b.style ? a.weight - b.weight : a.style === 'normal' ? -1 : 1)

/** The Google Fonts families by name, once looked up. */
let googleByName: ReadonlyMap<string, GoogleFamily> | undefined

/**
 * The catalog a brand picks from, families by name; a Google family with its place in Google
 * Fonts' popularity order and its scripts, from `GOOGLE_FONTS`. Only the named families, when some are named.
 */
export async function listFonts(
  db: Db,
  workspaceId: string,
  brandId: string,
  names?: readonly string[],
): Promise<FontFamily[]> {
  if (names?.length === 0) return []
  const rows = await db
    .select()
    .from(fontFaces)
    .where(and(fontsVisibleTo(workspaceId, brandId), names ? inArray(fontFaces.family, [...names]) : undefined))
  return toFontFamilies(rows)
}

/** The faces of each family as the brand sees them: where it uploaded a family Google has, only its own. */
export function brandFamilies(rows: Row[]): Map<string, Row[]> {
  const out = new Map<string, Row[]>()
  for (const row of rows) {
    const known = out.get(row.family)
    if (!known) out.set(row.family, [row])
    else if (known[0]?.source === row.source) known.push(row)
    else if (row.source === 'upload') out.set(row.family, [row])
  }
  for (const faces of out.values()) faces.sort(byFace)
  return out
}

/** The catalog's families of these rows, by name in code-unit order, each face as `toFontFace` gives it. */
export function toFontFamilies(rows: Row[]): FontFamily[] {
  return [...brandFamilies(rows)]
    .sort(([a], [b]) => byCodeUnits(a, b))
    .map(([family, faces]) => {
      const source = faces[0]?.source ?? 'google'
      const listed = source === 'google' ? googleFamilies().get(family) : undefined
      return {
        family,
        source,
        category: faces[0]?.category ?? null,
        ...(listed ? { rank: listed.rank, scripts: listed.scripts } : {}),
        faces: faces.map(toFontFace),
      }
    })
}

/** `GOOGLE_FONTS` by family name. */
function googleFamilies(): ReadonlyMap<string, GoogleFamily> {
  googleByName ??= new Map(GOOGLE_FONTS.map((family) => [family.family, family]))
  return googleByName
}
