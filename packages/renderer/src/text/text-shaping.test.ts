import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { EMOJI_FAMILY, FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { emojiTestFont, variableTestFont } from '@dazbee/fonts/test-fonts'
import { TextProps, TextStyle } from '@dazbee/schema'

import { loadCanvasKit } from '../node.ts'
import { type ResourceBytes, resourceCache, type Resources } from '../resources.ts'
import {
  familyFeatures,
  type FamilySuperSubs,
  familySuperSubs,
  fontFeatureTags,
  fontSuperSubs,
  superSubsOf,
  USUAL_SUPER_SUBS,
} from './font-features.ts'
import { layoutText } from './layout.ts'
import { missingGraphemes } from './missing.ts'
import { madeUpSmallCaps } from './small-caps.ts'
import {
  madeUpSuperSubs,
  paragraphShape,
  type ShapedRun,
  superSubLineStyle,
  utf16Offsets,
  withoutSuperSubs,
} from './super-sub.ts'

let ck: CanvasKit
let fontFiles: ResourceBytes['fonts']
let shipped: Resources
let withEmoji: Resources
let withVar: Resources

beforeAll(async () => {
  ck = await loadCanvasKit()
  fontFiles = loadFontFiles()
  shipped = resourceCache(ck).resources({ fonts: fontFiles, fallbackFamilies: [...FALLBACK_FAMILIES], images: {} })
  withEmoji = resourceCache(ck).resources({
    fonts: [...fontFiles, { family: EMOJI_FAMILY, bytes: emojiTestFont() }],
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: {},
  })
  withVar = resourceCache(ck).resources({
    fonts: [...fontFiles, { family: 'Var Sans', bytes: variableTestFont() }],
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: {},
  })
})

const fileOf = (family: string) => {
  const file = fontFiles.find((f) => f.family === family)
  if (!file) throw new Error(`no file for ${family}`)
  return file.bytes
}

const style = (more: Record<string, unknown> = {}) =>
  TextStyle.parse({ fontFamily: 'Plain', fontSize: 50, color: '#000000FF', ...more })

function withOs2(
  bytes: Uint8Array,
  set: Partial<Record<'weight' | 'subSize' | 'subOffset' | 'supSize' | 'supOffset', number>> & { italic?: boolean },
) {
  const copy = bytes.slice()
  const view = new DataView(copy.buffer)
  let os2 = 0
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16
    if (String.fromCharCode(...copy.subarray(record, record + 4)) === 'OS/2') os2 = view.getUint32(record + 8)
  }
  const at = { weight: 4, subSize: 12, subOffset: 16, supSize: 20, supOffset: 24 } as const
  for (const [field, value] of Object.entries(set)) {
    if (field === 'italic') view.setUint16(os2 + 62, value ? 1 : 0)
    else view.setInt16(os2 + at[field as keyof typeof at], value as number)
  }
  return copy
}

describe('font features and OS/2 super/sub metrics', () => {
  it('reads GSUB/GPOS feature tags, intersects family features, and handles invalid font bytes', () => {
    const sans = fileOf('Noto Sans')
    const arabic = fileOf('Noto Naskh Arabic')
    for (const tag of ['liga', 'tnum', 'smcp', 'zero', 'case', 'frac', 'kern'])
      expect(fontFeatureTags(sans).has(tag)).toBe(true)
    expect(fontFeatureTags(arabic).has('init')).toBe(true)
    expect(fontFeatureTags(arabic).has('smcp')).toBe(false)
    expect(fontFeatureTags(new Uint8Array([1, 2, 3])).size).toBe(0)
    expect(fontFeatureTags(sans.slice(0, 40)).size).toBe(0)

    const features = familyFeatures([
      { family: 'Mixed', bytes: sans },
      { family: 'Mixed', bytes: arabic },
      { family: 'Sans', bytes: sans },
    ])
    expect(features.get('Sans')?.has('smcp')).toBe(true)
    expect(features.get('Mixed')?.has('smcp')).toBe(false)
    expect(features.get('Mixed')?.has('liga')).toBe(true)
  })

  it('reads OS/2 superscript/subscript ratios, falls back on zeros/invalid bytes, and picks nearest weight/slant', () => {
    const sans = fileOf('Noto Sans')
    expect(fontSuperSubs(sans)).toEqual({
      weight: 400,
      italic: false,
      superscript: { scale: 0.6, shift: 0.35 },
      subscript: { scale: 0.6, shift: 0.075 },
    })
    expect(fontSuperSubs(withOs2(sans, { subSize: 0, subOffset: 0, supSize: 0, supOffset: 0, italic: true }))).toEqual({
      weight: 400,
      italic: true,
      superscript: { scale: 0.65, shift: 0.35 },
      subscript: { scale: 0.65, shift: 0.14 },
    })
    expect(fontSuperSubs(new Uint8Array([1, 2, 3]))).toEqual({ weight: 400, italic: false, ...USUAL_SUPER_SUBS })

    const scripts = familySuperSubs([
      { family: 'Sans', bytes: withOs2(sans, { weight: 400, supSize: 500 }) },
      { family: 'Sans', bytes: withOs2(sans, { weight: 700, supSize: 700 }) },
      { family: 'Sans', bytes: withOs2(sans, { weight: 400, supSize: 800, italic: true }) },
    ])
    expect(superSubsOf(scripts, 'Sans', 600, false).superscript.scale).toBe(0.7)
    expect(superSubsOf(scripts, 'Sans', 500, false).superscript.scale).toBe(0.5)
    expect(superSubsOf(scripts, 'Sans', 700, true).superscript.scale).toBe(0.8)
    expect(superSubsOf(scripts, 'Other', 400, false)).toEqual(USUAL_SUPER_SUBS)
    expect(superSubsOf(undefined, 'Sans', 400, false)).toEqual(USUAL_SUPER_SUBS)
  })
})

describe('small caps and super/sub synthesis', () => {
  it('synthesizes small caps at 72% preserving spacing, offsets for ß, superSub metadata, and native passthrough', () => {
    const smallCaps = style({ features: { smcp: true, liga: false }, letterSpacing: { unit: 'percent', value: 10 } })
    const made = madeUpSmallCaps('Sale 2', [{ start: 0, end: 6, style: smallCaps }], new Map())
    expect(made.shown).toBe('SALE 2')
    expect(
      made.pieces.map(({ start, end, style: s }) => [start, end, s.fontSize, s.letterSpacing, s.features]),
    ).toEqual([
      [0, 1, 50, { unit: 'percent', value: 10 }, { liga: false }],
      [1, 4, 36, { unit: 'px', value: 5 }, { liga: false }],
      [4, 6, 50, { unit: 'percent', value: 10 }, { liga: false }],
    ])

    const nativePieces = [{ start: 0, end: 2, style: style({ features: { smcp: true } }) }]
    expect(madeUpSmallCaps('ab', nativePieces, new Map([['Plain', new Set(['smcp'])]]))).toEqual({
      shown: 'ab',
      pieces: nativePieces,
    })
    expect(
      madeUpSmallCaps('straße', [{ start: 0, end: 6, style: style({ features: { smcp: true } }) }], new Map()).shown,
    ).toBe('STRAßE')
    const superSub = { fontSize: 50, baselineShift: -17.5 }
    expect(
      madeUpSmallCaps(
        'aB',
        [{ start: 0, end: 2, style: style({ features: { smcp: true } }), superSub }],
        new Map(),
      ).pieces.map((p) => [p.start, p.end, p.superSub]),
    ).toEqual([
      [0, 1, superSub],
      [1, 2, superSub],
    ])
  })

  it('decides native vs synthetic superscripts/subscripts per font run, line breaks, color spans, and RTL runs', () => {
    const RAISED = /[0-9n+]/u
    const LOWERED = /[0-9]/u
    const ARABIC = /\p{Script=Arabic}/u
    function shape(s: TextStyle, text: string): ShapedRun[] {
      const runs: { glyphs: number[]; offsets: number[]; arabic: boolean; start: number; end: number }[] = []
      let utf8 = 0
      let lineStart = true
      for (const ch of text) {
        const bytes = new TextEncoder().encode(ch).length
        const arabic = ARABIC.test(ch)
        let run = runs.at(-1)
        if (ch === '\n') lineStart = true
        else {
          if (!run || lineStart || run.arabic !== arabic) {
            run = { glyphs: [], offsets: [], arabic, start: utf8, end: utf8 }
            runs.push(run)
          }
          lineStart = false
          const own = !arabic && ((s.features?.sups && RAISED.test(ch)) || (s.features?.subs && LOWERED.test(ch)))
          run.glyphs.push((ch.codePointAt(0) ?? 0) + (own ? 10000 : 0))
          run.offsets.push(utf8)
          run.end = utf8 + bytes
        }
        utf8 += bytes
      }
      return runs.map((run) =>
        run.arabic
          ? { glyphs: [...run.glyphs].reverse(), offsets: [...run.offsets].reverse().concat(run.start) }
          : { glyphs: run.glyphs, offsets: [...run.offsets, run.end] },
      )
    }

    const SUPER_SUBS: FamilySuperSubs = new Map([
      [
        'Plain',
        [
          {
            weight: 400,
            italic: false,
            superscript: { scale: 0.6, shift: 0.4 },
            subscript: { scale: 0.5, shift: 0.1 },
          },
        ],
      ],
    ])
    const HAS_BOTH = new Map([['Plain', new Set(['sups', 'subs'])]])

    const native = [
      { start: 0, end: 1, style: style() },
      { start: 1, end: 4, style: style({ features: { sups: true } }) },
      { start: 4, end: 6, style: style({ features: { subs: true } }) },
    ]
    expect(madeUpSuperSubs('x2n+12', native, shape, SUPER_SUBS, HAS_BOTH)).toEqual(native)

    const sups = style({ features: { sups: true, liga: false }, letterSpacing: { unit: 'percent', value: 10 } })
    expect(madeUpSuperSubs('x2', [{ start: 0, end: 2, style: sups }], shape, SUPER_SUBS, HAS_BOTH)).toEqual([
      {
        start: 0,
        end: 2,
        style: { ...sups, features: { liga: false }, fontSize: 30, letterSpacing: { unit: 'px', value: 5 } },
        superSub: { fontSize: 50, baselineShift: -20 },
      },
    ])
    const [sub] = madeUpSuperSubs(
      'H2O',
      [{ start: 0, end: 3, style: style({ features: { subs: true } }) }],
      shape,
      SUPER_SUBS,
      HAS_BOTH,
    )
    expect([sub?.style.fontSize, sub?.superSub?.baselineShift]).toEqual([25, 5])

    // Per-font split (digits native, Arabic fallback synthetic), line break, adjacent color spans, single RTL letter
    const sup = style({ features: { sups: true } })
    expect(
      madeUpSuperSubs('a 12مرحبا', [{ start: 2, end: 9, style: sup }], shape, SUPER_SUBS, HAS_BOTH).map((p) => [
        p.start,
        p.end,
        p.superSub?.baselineShift,
      ]),
    ).toEqual([
      [2, 4, undefined],
      [4, 9, -20],
    ])
    expect(
      madeUpSuperSubs('2\nx', [{ start: 0, end: 3, style: sup }], shape, SUPER_SUBS, HAS_BOTH).map((p) => [
        p.start,
        p.end,
        p.superSub?.baselineShift,
      ]),
    ).toEqual([
      [0, 2, undefined],
      [2, 3, -20],
    ])
    expect(
      madeUpSuperSubs(
        'x22',
        [
          { start: 0, end: 1, style: sup },
          { start: 1, end: 2, style: style({ features: { sups: true }, color: '#FF0000FF' }) },
          { start: 2, end: 3, style: style({ features: { sups: true }, fontSize: 20 }) },
        ],
        shape,
        SUPER_SUBS,
        HAS_BOTH,
      ).map((p) => [p.start, p.end, p.superSub?.baselineShift]),
    ).toEqual([
      [0, 1, -20],
      [1, 2, -20],
      [2, 3, undefined],
    ])
    expect(
      madeUpSuperSubs('n ب', [{ start: 0, end: 3, style: sup }], shape, SUPER_SUBS, HAS_BOTH).map((p) => [
        p.start,
        p.end,
        p.superSub?.baselineShift,
      ]),
    ).toEqual([
      [0, 2, undefined],
      [2, 3, -20],
    ])

    // paragraphShape, superSubLineStyle, withoutSuperSubs, utf16Offsets
    const shapeIn = paragraphShape(
      ck,
      shipped.fonts,
      false,
      (s) => new ck.TextStyle({ fontFamilies: [s.fontFamily], fontSize: s.fontSize }),
    )
    const [run, ...more] = shapeIn(style({ fontFamily: 'Noto Sans' }), 'x²')
    expect(more).toHaveLength(0)
    expect(run?.offsets).toEqual([0, 1, 3])
    expect(
      superSubLineStyle([
        {
          start: 0,
          end: 1,
          style: style({ fontSize: 30, fontFamily: 'Small' }),
          superSub: { fontSize: 50, baselineShift: -10 },
        },
        {
          start: 1,
          end: 2,
          style: style({ fontSize: 42, fontFamily: 'Big' }),
          superSub: { fontSize: 70, baselineShift: -10 },
        },
      ])?.fontSize,
    ).toBe(70)
    expect(superSubLineStyle([{ start: 0, end: 1, style: style() }])).toBeUndefined()
    expect(withoutSuperSubs(style({ features: { sups: true, subs: false, liga: false } })).features).toEqual({
      liga: false,
    })
    expect(utf16Offsets('aé😀')).toEqual([0, 1, 1, 2, 2, 2, 2, 4])
  })
})

describe('missingGraphemes and variable fonts', () => {
  it('detects missing graphemes including emoji sequences, multiline/outline, maxLines cutoff, and pretty wrap', () => {
    const missing = (
      text: string,
      opts: {
        emoji?: boolean
        family?: string
        maxLines?: number
        outline?: boolean
        width?: number
        wrapStyle?: TextProps['wrapStyle']
      } = {},
    ) => {
      const props = TextProps.parse({
        x: 0,
        y: 0,
        width: opts.width ?? 600,
        height: 40,
        text,
        wrapStyle: opts.wrapStyle ?? 'auto',
        ...(opts.maxLines ? { maxLines: opts.maxLines } : {}),
        style: {
          fontFamily: opts.family ?? 'Noto Sans',
          fontSize: 20,
          color: '#000000FF',
          ...(opts.outline ? { outline: { width: 2, color: '#FF0000FF' } } : {}),
        },
      })
      const laid = layoutText(ck, props, opts.emoji ? withEmoji : shipped)
      const found = laid.blocks.flatMap((block) => missingGraphemes(block))
      laid.delete()
      return found
    }

    expect(missing('Runes ᚠ ᚠ and a clef 𝄞')).toEqual(['ᚠ', '𝄞'])
    expect(missing('Fresh roast, नमस्ते, مرحبا')).toEqual([])
    const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}'
    expect(missing(`Hi 1 1️⃣ \u{1F600} ${family}`)).toEqual(['1️⃣', '\u{1F600}', family])
    expect(missing('Hi 1 1️⃣ \u{1F600}', { emoji: true })).toEqual([])
    expect(missing('Wrong family', { family: 'Nope Sans' })).toEqual([])
    expect(missing('aaaa bbbb cccc dddd ᚠᚠ', { maxLines: 1, width: 80 })).toEqual([])
    expect(missing('ᚠ\n𝄞', { outline: true })).toEqual(['ᚠ', '𝄞'])
    expect(missing('aaaa bbbb cccc dddd \u0710', { width: 200, wrapStyle: 'pretty' })).toEqual(['\u0710'])
  })

  it('applies variable font weight axes on base styles and per-run overrides', () => {
    const width = (weight: number, runs: { start: number; end: number; style: object }[] = []) => {
      const props = TextProps.parse({
        x: 0,
        y: 0,
        width: 4000,
        height: 200,
        text: 'Weight Hamburger',
        runs,
        style: { fontFamily: 'Var Sans', fontSize: 100, fontWeight: weight, color: '#000000FF' },
      })
      const laid = layoutText(ck, props, withVar)
      const wide = laid.blocks.reduce((sum, block) => sum + block.paragraph.getMaxIntrinsicWidth(), 0)
      laid.delete()
      return wide
    }
    const [thin = 0, regular = 0, bold = 0, black = 0] = [100, 400, 700, 900].map((w) => width(w))
    expect(thin).toBeLessThan(regular - 20)
    expect(bold).toBeGreaterThan(regular + 20)
    expect(black).toBeGreaterThan(bold + 10)
    expect(width(400, [{ start: 0, end: 6, style: { fontWeight: 900 } }])).toBeGreaterThan(
      width(400, [{ start: 0, end: 6, style: { fontWeight: 400 } }]) + 20,
    )
  })
})
