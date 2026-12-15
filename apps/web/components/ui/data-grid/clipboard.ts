// Pure spreadsheet range & TSV clipboard utilities for Dazbee's Studio Data Grid.
import type { FeedVariableType, VariantCellValue } from '@dazbee/schema'

export interface CellCoord {
  row: number
  col: number
}

export interface CellRange {
  r1: number
  r2: number
  c1: number
  c2: number
}

export function normalizeRange(a: CellCoord, b: CellCoord): CellRange {
  return {
    r1: Math.min(a.row, b.row),
    r2: Math.max(a.row, b.row),
    c1: Math.min(a.col, b.col),
    c2: Math.max(a.col, b.col),
  }
}

export function isCellInRange(range: CellRange | null, row: number, col: number): boolean {
  return range !== null && row >= range.r1 && row <= range.r2 && col >= range.c1 && col <= range.c2
}

export function isSingleCellRange(range: CellRange | null): boolean {
  return range !== null && range.r1 === range.r2 && range.c1 === range.c2
}

/** Parses tab-delimited spreadsheet clipboard text (Excel, Google Sheets, Airtable) into a 2D matrix. */
export function parseTsvClipboard(text: string): string[][] {
  if (!text) return []
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n$/, '')
  if (!cleaned) return []
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true
    } else if (ch === '\t') {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  row.push(field)
  rows.push(row)
  return rows
}

/** Serializes a 2D matrix of cell strings into Excel/Google Sheets-compatible TSV. */
export function serializeTsvClipboard(matrix: readonly (readonly string[])[]): string {
  return matrix
    .map((row) => row.map((cell) => (/[\t\n\r"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join('\t'))
    .join('\n')
}

/** Formats a typed cell value into a plain clipboard string. */
export function formatCellForClipboard(value: VariantCellValue | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

const HEX_COLOR = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const TRUTHY = new Set(['true', '1', 'yes', 'y', 'on', 'show'])
const FALSY = new Set(['false', '0', 'no', 'n', 'off', 'hide'])

/** Coerces a pasted clipboard string into a valid typed VariantCellValue, or undefined to skip invalid pastes. */
export function coercePastedValue(
  raw: string,
  type: FeedVariableType,
): { ok: true; value: VariantCellValue } | { ok: false } {
  const trimmed = raw.trim()
  if (type === 'text') return { ok: true, value: raw }
  if (type === 'boolean') {
    if (!trimmed) return { ok: true, value: false }
    const lower = trimmed.toLowerCase()
    if (TRUTHY.has(lower)) return { ok: true, value: true }
    if (FALSY.has(lower)) return { ok: true, value: false }
    return { ok: false }
  }
  if (type === 'color') {
    if (!trimmed) return { ok: true, value: null }
    if (!HEX_COLOR.test(trimmed)) return { ok: false }
    let hex = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed
    if (hex.length === 3) hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`
    return { ok: true, value: `#${hex.toLowerCase()}` }
  }
  // Image cells store internal asset IDs: allow clearing or copying/pasting an existing asset ID.
  if (!trimmed) return { ok: true, value: null }
  if (/^[a-z0-9_-]{8,64}$/i.test(trimmed)) return { ok: true, value: trimmed }
  return { ok: false }
}
