import { describe, expect, it } from 'vitest'

import { svgMarkup } from './sniff.ts'
import { growth, MAX_GROWTH, timesAsLong } from './test-growth.ts'
import { parseXml } from './xml.ts'

describe('svgMarkup', () => {
  it('accepts valid SVG prologs and rejects non-SVG, malformed or truncated markup', () => {
    expect(svgMarkup('<svg/>')).toBe('<svg/>')
    expect(
      svgMarkup(
        '\uFEFF  <?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg [<!ENTITY a "b">]>\n<svg width="1"></svg>',
      ),
    ).toMatch(/^<\?xml/)
    expect(svgMarkup('<SVG>')).toBe('<SVG>')

    for (const text of [
      '',
      'hello',
      '<html><svg></svg></html>',
      '<svgx/>',
      '<!-- open',
      '<!DOCTYPE svg [ <svg/>',
      undefined,
    ])
      expect(svgMarkup(text)).toBeNull()
  })

  it('handles comment floods and huge prolog whitespace in linear time', () => {
    for (const flood of [
      { name: 'before text', after: 'x', isSvg: false },
      { name: 'before <svg/>', after: '<svg/>', isSvg: true },
    ]) {
      const file = (n: number) => `${'<!--a-->'.repeat(n)}${flood.after}`
      const grown = growth(svgMarkup, file(1_000), file(10_000))
      expect(grown.result !== null, flood.name).toBe(flood.isSvg)
      expect(grown.times, flood.name).toBeLessThan(MAX_GROWTH)
    }

    const file = `<?x?>${' '.repeat(500_000)}<svg/>`
    const loop = () => {
      let spaces = 0
      for (let at = 0; at < file.length; at++) if (file.charCodeAt(at) === 32) spaces++
      return spaces
    }
    const checked = timesAsLong(() => svgMarkup(file), loop)
    expect(checked.result).not.toBeNull()
    expect(checked.times).toBeLessThan(3)
  })
})

describe('parseXml', () => {
  it('reads huge attributes and >1M whitespace around equals, and refuses unclosed quotes', () => {
    const long = 'A'.repeat(1_200_000)
    const root = parseXml(`<svg><image href="data:image/png;base64,${long}" width='10'/></svg>`)
    const image = root.children[0] ?? ''
    expect(typeof image !== 'string' && image.attrs.href?.length).toBe(long.length + 22)
    expect(typeof image !== 'string' && image.attrs.width).toBe('10')

    const spaced =
      parseXml(`<svg><image width${' '.repeat(600_000)}=${' '.repeat(600_000)}"60"/></svg>`).children[0] ?? ''
    expect(typeof spaced !== 'string' && spaced.attrs.width).toBe('60')

    expect(() => parseXml('<svg width="10/>')).toThrow()
  })
})
