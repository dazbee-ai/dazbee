// Pure RFC 4180 CSV parser, column type inference, and cell normalizers for Brand Feed imports.
import { type FeedVariableType, parseHexColor } from '@dazbee/schema'

export class InvalidFeed extends Error {}

const IMAGE_EXT = /\.(?:png|jpe?g|webp|svg)(?:[?#].*)?$/i
const IMAGE_HEADER = /\b(?:photo|image|img|picture|pic|avatar|logo|thumbnail|thumb|cover|banner)\b/i
const NUMERIC_HEADER = /\b(?:price|cost|qty|quantity|count|amount|stock|num|number|id|sku|age|year)\b/i
const TRUE_VALUES = new Set(['true', 'yes', 'y', '1', 'show', 'on'])
const FALSE_VALUES = new Set(['false', 'no', 'n', '0', 'hide', 'off'])

/** Parses RFC 4180 CSV text (supporting UTF-8 BOM, CRLF/LF, quoted fields, and escaped `""` quotes). */
export function parseCsv(raw: string): string[][] {
  const text = raw.startsWith('\uFEFF') ? raw.slice(1) : raw
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && field.length === 0) {
      quoted = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      if (row.some((cell) => cell.trim().length > 0)) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (quoted) throw new InvalidFeed('The CSV has an unclosed quoted field')
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((cell) => cell.trim().length > 0)) rows.push(row)
  }
  const columns = rows[0]?.length ?? 0
  const extra = rows.findIndex((row) => row.length > columns)
  if (extra >= 0) throw new InvalidFeed(`Row ${extra + 1} has more columns than the header`)
  return rows
}

/** Normalizes `#RGB`, `#RRGGBB`, or `#RRGGBBAA` into uppercase `#RRGGBBAA`; null if not a `#`-prefixed hex colour. */
export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim()
  return trimmed.startsWith('#') ? parseHexColor(trimmed, true) : null
}

/** Parses common truthy/falsy CSV strings into a boolean; null if unrecognized. */
export function parseBooleanCell(raw: string): boolean | null {
  const lower = raw.trim().toLowerCase()
  if (TRUE_VALUES.has(lower)) return true
  if (FALSE_VALUES.has(lower)) return false
  return null
}

/** Infers the most fitting `FeedVariableType` from a CSV column's header and sample cell values. */
export function inferColumnType(header: string, samples: readonly string[]): FeedVariableType {
  header = header.replaceAll('_', ' ')
  const nonEmpty = samples.map((s) => s.trim()).filter((s) => s.length > 0)
  if (nonEmpty.length === 0) return IMAGE_HEADER.test(header) ? 'image' : 'text'

  if (nonEmpty.every((s) => normalizeHexColor(s) !== null)) return 'color'

  if (!NUMERIC_HEADER.test(header) && nonEmpty.every((s) => parseBooleanCell(s) !== null)) {
    const allBinaryDigits = nonEmpty.every((s) => s === '0' || s === '1')
    if (!allBinaryDigits || /\b(?:sale|badge|show|hide|visible|active|enabled|toggle|featured|flag)\b/i.test(header))
      return 'boolean'
  }

  if (nonEmpty.every((s) => IMAGE_EXT.test(s))) return 'image'
  if (IMAGE_HEADER.test(header)) return 'image'

  return 'text'
}

/** Generates a schema-safe unique `Id` from a CSV header label. */
export function slugVariableId(header: string, used: Set<string>): string {
  const raw = header.trim()
  const cleaned =
    raw === '__proto__'
      ? ''
      : raw
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 48)
  const base = cleaned.length > 0 && cleaned !== '__proto__' ? cleaned : 'col'
  if (base !== 'col' && !used.has(base)) {
    used.add(base)
    return base
  }
  let n = base === 'col' ? 1 : 2
  while (used.has(`${base}_${n}`)) n++
  const id = `${base}_${n}`
  used.add(id)
  return id
}
