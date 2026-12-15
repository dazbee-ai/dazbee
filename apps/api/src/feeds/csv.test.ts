import { describe, expect, it } from 'vitest'

import { inferColumnType, normalizeHexColor, parseBooleanCell, parseCsv, slugVariableId } from './csv.ts'

describe('parseCsv', () => {
  it('parses RFC 4180 CSV with quotes, embedded commas, escaped quotes, CRLF, and UTF-8 BOM', () => {
    const raw =
      '\uFEFFProduct Name,Price,Note\r\n"Matcha, Iced","$5.20","Best ""summer"" drink"\r\nYuzu Tonic,$4.50,Citrus\r\n\r\n'
    expect(parseCsv(raw)).toEqual([
      ['Product Name', 'Price', 'Note'],
      ['Matcha, Iced', '$5.20', 'Best "summer" drink'],
      ['Yuzu Tonic', '$4.50', 'Citrus'],
    ])
  })
})

describe('inferColumnType', () => {
  it('infers color, boolean, image, and text columns accurately', () => {
    expect(inferColumnType('Brand Color', ['#3BD188', '#F4B844', '#123'])).toBe('color')
    expect(inferColumnType('Sale Badge', ['true', 'false', 'yes', 'no'])).toBe('boolean')
    expect(inferColumnType('Price', ['1', '0'])).toBe('text')
    expect(inferColumnType('Product Photo', ['yuzu_can.png', 'https://cdn.example.com/matcha.webp'])).toBe('image')
    expect(inferColumnType('Product Name', ['Yuzu Tonic', 'Matcha Latte'])).toBe('text')
  })
})

describe('normalizeHexColor and parseBooleanCell', () => {
  it('normalizes 3, 6, and 8 digit hex colours to #RRGGBBAA', () => {
    expect(normalizeHexColor('#3bd188')).toBe('#3BD188FF')
    expect(normalizeHexColor('#abc')).toBe('#AABBCCFF')
    expect(normalizeHexColor('#3bd188cc')).toBe('#3BD188CC')
    expect(normalizeHexColor('green')).toBeNull()
  })

  it('parses common truthy and falsy CSV toggle values', () => {
    expect(parseBooleanCell('true')).toBe(true)
    expect(parseBooleanCell('Show')).toBe(true)
    expect(parseBooleanCell('YES')).toBe(true)
    expect(parseBooleanCell('1')).toBe(true)
    expect(parseBooleanCell('false')).toBe(false)
    expect(parseBooleanCell('Hide')).toBe(false)
    expect(parseBooleanCell('0')).toBe(false)
    expect(parseBooleanCell('maybe')).toBeNull()
  })
})

describe('slugVariableId', () => {
  it('generates unique schema-safe variable ids', () => {
    const used = new Set<string>()
    expect(slugVariableId('Product Name', used)).toBe('product_name')
    expect(slugVariableId('Product Name', used)).toBe('product_name_2')
    expect(slugVariableId('__proto__', used)).toBe('col_1')
  })
})

it('rejects malformed CSV before it loses data', () => {
  expect(() => parseCsv('Name,Price\n"Unclosed,3')).toThrow('unclosed')
  expect(() => parseCsv('Name,Price\nCoffee,3,50')).toThrow('Row 2')
})
it('preserves links as text and recognizes image and toggle headers from spreadsheets', () => {
  expect(inferColumnType('Landing page', ['https://example.com/drinks'])).toBe('text')
  expect(inferColumnType('product_image', ['https://example.com/media/1'])).toBe('image')
  expect(inferColumnType('show_badge', ['1', '0'])).toBe('boolean')
})
