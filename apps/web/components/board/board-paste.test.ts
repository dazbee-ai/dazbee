import { describe, expect, it } from 'vitest'

import { pastedLink, pictureFiles } from './board-paste.ts'

/** A drop or paste bringing `files`. */
function bringing(files: File[]): Pick<DataTransfer, 'files'> {
  return { files: files as unknown as FileList }
}

describe('pictureFiles', () => {
  it('keeps the pictures a drop or paste brings, in order, and leaves other files out', () => {
    const png = new File(['a'], 'a.png', { type: 'image/png' })
    const pdf = new File(['b'], 'b.pdf', { type: 'application/pdf' })
    const jpg = new File(['c'], 'c.jpg', { type: 'image/jpeg' })
    expect(pictureFiles(bringing([png, pdf, jpg]))).toEqual([png, jpg])
    expect(pictureFiles(bringing([pdf]))).toEqual([])
    expect(pictureFiles(null)).toEqual([])
  })
})

describe('pastedLink', () => {
  it('takes a pasted web link as its whole text, and nothing else', () => {
    expect(pastedLink('  https://tablestories.test/summer?a=1 \n')).toBe('https://tablestories.test/summer?a=1')
    expect(pastedLink('http://a.test')).toBe('http://a.test/')
    expect(pastedLink('see https://a.test')).toBeNull()
    expect(pastedLink('javascript:alert(1)')).toBeNull()
    expect(pastedLink('ftp://a.test/f')).toBeNull()
    expect(pastedLink('')).toBeNull()
  })
})
