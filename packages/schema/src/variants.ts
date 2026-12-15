// Reusable brand feeds, typed variant variables, design-local rows, and 3-tier value resolution:
// Feed row -> Design override -> Frame override (never mutating the source brand feed).
import { z } from 'zod'

import { FrameId, Id } from './primitives.ts'
import { type Variables, varRef } from './variables.ts'

/** Maximum variable columns in a single feed or design-local variable list. */
export const MAX_FEED_VARIABLES = 50
/** Maximum rows in a single feed or design-local row list. */
export const MAX_FEED_ROWS = 500
/** Maximum unique external image URLs ingested during a single CSV import. */
export const MAX_CSV_IMAGE_URLS = 100

/** The column types a Feed variable can have. */
export const FeedVariableType = z.enum(['text', 'image', 'color', 'boolean'])
export type FeedVariableType = z.infer<typeof FeedVariableType>

/** A cell value in a feed row or override map: string (text/color/assetId), boolean (toggle), or explicit null (cleared). */
export const VariantCellValue = z.union([z.string(), z.boolean(), z.null()])
export type VariantCellValue = z.infer<typeof VariantCellValue>

/** One typed variable column in a Feed or design-local table. */
export const FeedVariable = z.object({
  id: Id,
  name: z.string().trim().min(1).max(80),
  type: FeedVariableType,
})
export type FeedVariable = z.infer<typeof FeedVariable>

/** One variant row in a Feed or design-local table. */
export const FeedRow = z.object({
  id: Id,
  values: z.record(Id, VariantCellValue),
})
export type FeedRow = z.infer<typeof FeedRow>

/** Which tier of the 3-tier cascade supplied a cell's resolved value. */
export const VariantTier = z.enum(['feed', 'design', 'frame'])
export type VariantTier = z.infer<typeof VariantTier>

/** Sparse map of variableId -> overridden cell value. */
export const VariableOverrides = z.record(Id, VariantCellValue)
export type VariableOverrides = z.infer<typeof VariableOverrides>

/**
 * Per-design Variants state stored in `DesignMeta.variants`: the optional Brand Feed link,
 * design-local columns/rows (leaving the shared Brand Feed untouched), and sparse Design & Frame
 * overrides.
 */
export const DesignVariants = z.object({
  feedId: Id.optional(),
  localVariables: FeedVariable.array().max(MAX_FEED_VARIABLES).optional(),
  localRows: FeedRow.array().max(MAX_FEED_ROWS).optional(),
  /** variantId -> variableId -> value (applies to all frames in this design for that variant). */
  designOverrides: z.record(Id, VariableOverrides).optional(),
  /** variantId -> frameId -> variableId -> value (applies to one frame for that variant). */
  frameOverrides: z.record(Id, z.record(FrameId, VariableOverrides)).optional(),
})
export type DesignVariants = z.infer<typeof DesignVariants>

/** A row in the merged design table, tagged by whether it came from the Brand Feed or design-local rows. */
export interface MergedVariantRow extends FeedRow {
  source: 'feed' | 'local'
}

/** Inputs to `resolveVariantVariables`. */
export interface ResolveVariantInput {
  brandVariables?: Variables | undefined
  feedVariables?: readonly FeedVariable[] | undefined
  feedRows?: readonly FeedRow[] | undefined
  designVariants?: DesignVariants | undefined
  variantId?: string | undefined
  frameId?: string | undefined
}

/** Resolved variable values and provenance for one `(variantId, frameId)` pair. */
export interface ResolvedVariant {
  /** Combined Brand Kit (`brand:*`) + resolved Variant (`var:*`) values for `render()` / `bindProps()`. */
  variables: Variables
  /** Resolved cell value per variable id (undefined when never set, null when explicitly cleared). */
  cells: Readonly<Record<string, VariantCellValue | undefined>>
  /** Highest tier that supplied each variable's value. */
  provenance: Readonly<Record<string, VariantTier>>
}

/**
 * Parses a hex colour (`#RRGGBB`, `#RRGGBBAA`, or `#RGB` when `allowShort` is true, with or
 * without leading `#`) into uppercase `#RRGGBBAA`, or `null` when invalid.
 */
export function parseHexColor(raw: string, allowShort = false): string | null {
  const hex = raw.trim().replace(/^#/, '').toUpperCase()
  if (/^[A-F0-9]{8}$/.test(hex)) return `#${hex}`
  if (/^[A-F0-9]{6}$/.test(hex)) return `#${hex}FF`
  if (allowShort && /^[A-F0-9]{3}$/.test(hex)) {
    const [r, g, b] = hex
    return `#${r}${r}${g}${g}${b}${b}FF`
  }
  return null
}

/**
 * Normalizes a colour cell value to `#RRGGBBAA` if given as 6-digit `#RRGGBB`, or leaves it as-is
 * so invalid values fall back cleanly during `bindProps()`.
 */
export function normalizeColorCell(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? (parseHexColor(value) ?? value) : value
}

/**
 * Whether two feed rows hold the same values, a missing value the same as null: in every column, or in the columns
 * `ids` names when given.
 */
export function sameFeedValues(
  a: Readonly<Record<string, VariantCellValue>>,
  b: Readonly<Record<string, VariantCellValue>>,
  ids: Iterable<string> = new Set([...Object.keys(a), ...Object.keys(b)]),
): boolean {
  for (const id of ids) if ((a[id] ?? null) !== (b[id] ?? null)) return false
  return true
}

/** Merges Brand Feed variables with design-local variables (deduplicating by id, feed first). */
export function mergedVariantVariables(
  feedVariables: readonly FeedVariable[] = [],
  designVariants?: DesignVariants,
): FeedVariable[] {
  const seen = new Set<string>()
  const out: FeedVariable[] = []
  for (const variable of feedVariables) {
    if (seen.has(variable.id)) continue
    seen.add(variable.id)
    out.push(variable)
  }
  for (const variable of designVariants?.localVariables ?? []) {
    if (seen.has(variable.id)) continue
    seen.add(variable.id)
    out.push(variable)
  }
  return out
}

/** Merges Brand Feed rows with design-local rows (deduplicating by id, feed first). */
export function mergedVariantRows(
  feedRows: readonly FeedRow[] = [],
  designVariants?: DesignVariants,
): MergedVariantRow[] {
  const seen = new Set<string>()
  const out: MergedVariantRow[] = []
  for (const row of feedRows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    out.push({ ...row, source: 'feed' })
  }
  for (const row of designVariants?.localRows ?? []) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    out.push({ ...row, source: 'local' })
  }
  return out
}

/**
 * Resolves the 3-tier cascade (`Feed row` -> `Design override` -> `Frame override`) for one
 * `(variantId, frameId)` pair and merges it with `brandVariables`.
 */
export function resolveVariantVariables({
  brandVariables,
  feedVariables = [],
  feedRows = [],
  designVariants,
  variantId,
  frameId,
}: ResolveVariantInput): ResolvedVariant {
  const allVariables = mergedVariantVariables(feedVariables, designVariants)
  const variables: Record<string, Variables[string]> = brandVariables ? { ...brandVariables } : {}
  const cells: Record<string, VariantCellValue | undefined> = {}
  const provenance: Record<string, VariantTier> = {}

  if (!variantId) return { variables, cells, provenance }

  const baseRow = feedRows.find((r) => r.id === variantId) ?? designVariants?.localRows?.find((r) => r.id === variantId)
  const designRow = designVariants?.designOverrides?.[variantId]
  const frameRow = frameId ? designVariants?.frameOverrides?.[variantId]?.[frameId] : undefined

  for (const variable of allVariables) {
    const id = variable.id
    let value: VariantCellValue | undefined
    let tier: VariantTier = 'feed'

    if (baseRow && Object.hasOwn(baseRow.values, id)) {
      value = baseRow.values[id]
      tier = 'feed'
    }
    if (designRow && Object.hasOwn(designRow, id)) {
      value = designRow[id]
      tier = 'design'
    }
    if (frameRow && Object.hasOwn(frameRow, id)) {
      value = frameRow[id]
      tier = 'frame'
    }

    cells[id] = value
    provenance[id] = tier

    if (value !== undefined && value !== null) {
      variables[varRef(id)] = variable.type === 'color' && typeof value === 'string' ? normalizeColorCell(value) : value
    }
  }

  return { variables, cells, provenance }
}

/** Highest override tier active for a `(variantId, frameId)` pair: `'frame'`, `'design'`, or `'feed'`. */
export function variantFrameProvenance(
  designVariants: DesignVariants | undefined,
  variantId: string,
  frameId: string,
): VariantTier {
  const frameOverride = designVariants?.frameOverrides?.[variantId]?.[frameId]
  if (frameOverride && Object.keys(frameOverride).length > 0) return 'frame'
  const designOverride = designVariants?.designOverrides?.[variantId]
  if (designOverride && Object.keys(designOverride).length > 0) return 'design'
  return 'feed'
}

/** Human-readable label for a variant row: first non-empty text variable value, or `Variant N`. */
export function variantLabel(
  row: Pick<FeedRow, 'values'>,
  variables: readonly FeedVariable[],
  index: number,
  overrides?: Readonly<Record<string, VariantCellValue | undefined>>,
): string {
  for (const variable of variables) {
    if (variable.type !== 'text') continue
    const raw = overrides && Object.hasOwn(overrides, variable.id) ? overrides[variable.id] : row.values[variable.id]
    if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim()
  }
  return `Variant ${index + 1}`
}

/** Whether a `DesignVariants` object has any feed link, local columns/rows, or overrides. */
export function hasDesignVariants(dv: DesignVariants | undefined): boolean {
  if (!dv) return false
  if (dv.feedId) return true
  if ((dv.localVariables?.length ?? 0) > 0) return true
  if ((dv.localRows?.length ?? 0) > 0) return true
  if (dv.designOverrides && Object.keys(dv.designOverrides).length > 0) return true
  if (dv.frameOverrides && Object.keys(dv.frameOverrides).length > 0) return true
  return false
}
