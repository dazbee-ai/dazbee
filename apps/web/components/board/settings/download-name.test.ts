import { describe, expect, it } from 'vitest'

import { downloadName } from './download-name.ts'

describe('downloadName', () => {
  it('ends the name as the picture type does', () => {
    expect(downloadName('Shoe', 'image/webp')).toBe('Shoe.webp')
    expect(downloadName('Shoe', 'image/jpeg')).toBe('Shoe.jpg')
    expect(downloadName('', 'image/png')).toBe('picture.png')
  })

  it('falls back to png for a type it does not know', () => {
    expect(downloadName('Shoe', 'application/octet-stream')).toBe('Shoe.png')
  })
})
