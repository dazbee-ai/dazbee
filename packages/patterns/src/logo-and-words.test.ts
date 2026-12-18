import { describe, expect, it } from 'vitest'

import { type BrandKit, EMPTY_BRAND_KIT, readableTextSize } from '@dazbee/schema'

import { logoLeast, usualWords } from './build.ts'
import { buildPattern, buildPatterns } from './catalog.ts'
import { frameRoom } from './frame-shape.ts'
import { KEEP, UNDERLINED_LEADING } from './headline-runs.ts'
import { apart, contrast, paletteOf } from './palette.ts'
import { PATTERN_STYLES, STYLES } from './styles.ts'
import { BOXED, CONTENT, KIT, logo, measure, meets, picture, TWO_INKS, WHITE_MARK, within } from './test-input.ts'
import { treeBuilder } from './tree.ts'
import type { PatternContent } from './types.ts'
import { CAP_HEIGHT, stackWords } from './words.ts'

type PatternStyle = (typeof PATTERN_STYLES)[number]

/** A brand whose primary colour is its logo's own box, as BOXED draws it, with the rest of a full kit. */
const BOX_GREEN: BrandKit = {
  ...KIT,
  colors: [
    { token: 'primary', name: 'Primary', value: '#1F4D3AFF' },
    { token: 'secondary', name: 'Secondary', value: '#E8E2D0FF' },
    { token: 'accent', name: 'Accent', value: '#C8553DFF' },
    { token: 'background', name: 'Background', value: '#F7F4ECFF' },
    { token: 'text', name: 'Text', value: '#1B1B1BFF' },
  ],
}

describe('logo rendering, plates and readability', () => {
  it('draws a one-ink logo via alpha mask, and leaves two-ink logos unlabelled on white/off-white', () => {
    const ink = { subject: { x: 0, y: 0, width: 600, height: 160 }, inks: [{ colour: '#111111FF', share: 1 }] }
    const one = buildPattern('words-only', {
      style: 'premium',
      kit: KIT,
      content: { ...CONTENT, logo: { ...logo, look: ink } },
      width: 1080,
      height: 1080,
      measure,
    }).nodes
    expect(one.logo).toMatchObject({ type: 'box', role: 'logo' })
    expect(one['logo-shape']?.props).toMatchObject({ mask: 'alpha' })
    expect(one['logo-label']).toBeUndefined()

    for (const background of ['#FFFFFFFF', '#FAF8F4FF']) {
      const kit = { ...KIT, colors: [{ token: 'background' as const, name: 'Background', value: background }] }
      const { nodes } = buildPattern('words-only', {
        style: 'minimal',
        kit,
        content: { ...CONTENT, logo: { ...logo, look: TWO_INKS } },
        width: 1080,
        height: 1080,
        measure,
      })
      expect(nodes['logo-label'], background).toBeUndefined()
    }
  })

  it('draws boxed logos whole without cropping/label, and plates them when melting into matching ground', () => {
    for (const [id, style, width, height] of [
      ['words-only', 'bold', 1080, 1080],
      ['photo-band', 'minimal', 1080, 1920],
      ['big-number', 'playful', 728, 90],
      ['split', 'premium', 300, 250],
    ] as const) {
      const { nodes } = buildPattern(id, {
        style,
        kit: KIT,
        content: { ...CONTENT, logo: BOXED },
        width,
        height,
        measure,
      })
      const mark = nodes.logo
      if (mark?.type !== 'graphic') throw new Error(`no logo at ${id} ${style} ${width}×${height}`)
      const paint = mark.props.fills[0]
      expect(paint?.type === 'image' && paint.fit === 'fit').toBe(true)
      expect(Math.abs(mark.props.width / mark.props.height / (BOXED.width / BOXED.height) - 1)).toBeLessThanOrEqual(
        0.02,
      )
      expect(mark.props.shape).toMatchObject({ kind: 'rect', cornerRadius: 0 })
      expect(nodes['logo-label']).toBeUndefined()
    }

    const colours = BOX_GREEN.colors.map((colour) => colour.value)
    let plated = 0
    for (const id of ['big-number', 'words-only'])
      for (const style of PATTERN_STYLES)
        for (const [width, height] of [
          [728, 90],
          [1080, 1080],
        ] as const) {
          const { nodes } = buildPattern(id, {
            style,
            kit: BOX_GREEN,
            content: { ...CONTENT, logo: BOXED },
            width,
            height,
            measure,
          })
          const groundPaint = (nodes.ground ?? nodes.background)?.props
          const fill = groundPaint && 'fills' in groundPaint ? groundPaint.fills[0] : undefined
          const ground = fill?.type === 'solid' ? fill.color : '#FFFFFFFF'
          if (contrast(ground, BOXED.look.backdrop) >= 1.1) continue
          plated++
          const label = nodes['logo-label']
          const paint = label?.type === 'graphic' ? label.props.fills[0] : undefined
          const plate = paint?.type === 'solid' ? paint.color : 'none'
          expect(colours.includes(plate)).toBe(true)
          expect(contrast(plate, ground)).toBeGreaterThan(1.4)
          expect(contrast(plate, BOXED.look.backdrop)).toBeGreaterThanOrEqual(3)
          const mark = nodes.logo
          expect(mark?.type === 'graphic' && mark.props.fills[0]?.type === 'image' && !mark.props.fills[0].crop).toBe(
            true,
          )
        }
    expect(plated).toBeGreaterThan(0)
  })

  it('keeps logo readable at minimum size, under lead area, 3:1 label contrast and capped banner label height', () => {
    const cases: [string, PatternStyle, NonNullable<PatternContent['logo']>, number, number][] = [
      ['words-only', 'bold', BOXED, 320, 50],
      ['photo-band', 'minimal', WHITE_MARK, 728, 90],
      ['big-number', 'playful', { ...logo, look: TWO_INKS }, 300, 250],
      ['quote', 'premium', BOXED, 160, 600],
      ['split', 'bold', { ...logo, look: TWO_INKS }, 1080, 1080],
      ['product-badge', 'minimal', WHITE_MARK, 1080, 1920],
    ]
    for (const [id, style, mark, width, height] of cases) {
      const { nodes } = buildPattern(id, {
        style,
        kit: KIT,
        content: { ...CONTENT, logo: mark },
        width,
        height,
        measure,
      })
      const drawn = nodes.logo?.props
      if (!drawn) continue
      const readable = Math.ceil(readableTextSize(width, height))
      const square = mark === BOXED
      if (width < 1000) {
        const least = square ? Math.max(readable * 2, Math.min(width, height) * 0.09) : readable * 1.6
        expect(drawn.height, `${id} ${style} ${width}×${height}`).toBeGreaterThanOrEqual(least - 1)
      }
      const lead = nodes.number ?? nodes.headline
      if (lead?.type === 'text') {
        const size = lead.props.style.fontSize
        const lineHeight = size * (lead.props.style.lineHeight ?? 1.2)
        const lines = Math.max(1, Math.round(lead.props.height / lineHeight))
        const line = Math.min(lead.props.width, measure(lead.props, null).width / lines)
        const block = line * ((lines - 1) * lineHeight + size * CAP_HEIGHT)
        const round = nodes['logo-label'] ? drawn.height * 0.7 : 0
        const area = (drawn.width + round) * (drawn.height + round)
        const frame = { width, height, readable }
        const least = drawn.height <= logoLeast(frame, drawn.width / drawn.height) + 1
        expect(least || area <= block * 0.5 * 1.05, `${id} ${style} ${width}×${height}`).toBe(true)
      }
    }

    for (const [id, style] of [
      ['words-only', 'bold'],
      ['photo-band', 'minimal'],
      ['big-number', 'playful'],
      ['split', 'premium'],
    ] as const) {
      const bannerLabel = buildPattern(id, {
        style,
        kit: KIT,
        content: { ...CONTENT, logo: { ...logo, look: TWO_INKS } },
        width: 970,
        height: 250,
        measure,
      }).nodes['logo-label']
      if (bannerLabel) expect(bannerLabel.props.height).toBeLessThan(250 * 0.6)

      const label = buildPattern(id, {
        style,
        kit: EMPTY_BRAND_KIT,
        content: { ...CONTENT, logo: { ...logo, look: TWO_INKS } },
        width: 1080,
        height: 1080,
        measure,
      }).nodes['logo-label']
      if (label?.type === 'graphic') {
        const paint = label.props.fills[0]
        const colour = paint?.type === 'solid' ? paint.color : '#000000FF'
        for (const ink of TWO_INKS.inks) expect(contrast(ink.colour, colour)).toBeGreaterThanOrEqual(3)
      }
    }
  })
})

describe('headline runs, words and photo crops', () => {
  it('handles highlight style: no fake italic, underlined leading, colour before underline, and non-breaking two-word lead', () => {
    const noReadKit = { ...EMPTY_BRAND_KIT, colors: [{ token: 'accent', name: 'Accent', value: '#FFFFFFFF' }] }
    const noItalic = buildPattern('words-only', {
      style: 'bold',
      kit: noReadKit as BrandKit,
      content: { headline: 'Free delivery on every order', highlight: 'Free delivery' },
      width: 1080,
      height: 1080,
      measure,
    }).nodes.headline
    if (noItalic?.type !== 'text') throw new Error('no headline')
    expect(noItalic.props.runs.map((run) => run.style.fontStyle)).not.toContain('italic')
    expect(noItalic.props.runs).toHaveLength(1)
    expect(noItalic.props.text).toBe('Free\u00a0delivery on\u00a0every\u00a0order')

    const greyKit = {
      ...EMPTY_BRAND_KIT,
      colors: [
        { token: 'primary', name: 'Primary', value: '#7A7A7AFF' },
        { token: 'accent', name: 'Accent', value: '#8A8A8AFF' },
        { token: 'secondary', name: 'Secondary', value: '#6F6F6FFF' },
        { token: 'text', name: 'Text', value: '#000000FF' },
        { token: 'background', name: 'Background', value: '#7F7F7FFF' },
      ],
    }
    const underlined = buildPattern('words-only', {
      style: 'bold',
      kit: greyKit as BrandKit,
      content: { headline: 'Free delivery on every order and more', highlight: 'Free delivery' },
      width: 300,
      height: 600,
      measure,
    }).nodes.headline
    if (underlined?.type !== 'text') throw new Error('no headline')
    expect(underlined.props.runs.some((run) => run.style.underline)).toBe(true)
    expect(underlined.props.style.lineHeight).toBeGreaterThanOrEqual(UNDERLINED_LEADING)

    const coloured = buildPattern('words-only', {
      style: 'bold',
      kit: KIT,
      content: { headline: 'Free delivery on every order', highlight: 'Free delivery' },
      width: 1080,
      height: 1080,
      measure,
    }).nodes.headline
    if (coloured?.type !== 'text') throw new Error('no headline')
    expect(coloured.props.runs.some((run) => run.style.underline)).toBe(false)
    expect(coloured.props.runs.some((run) => run.style.color)).toBe(true)

    for (const [width, height] of [
      [1080, 1080],
      [320, 50],
    ] as const) {
      const twoWord = buildPattern('product-badge', {
        style: 'bold',
        kit: KIT,
        content: { ...CONTENT, headline: 'Stride Air' },
        width,
        height,
        measure,
      }).nodes.headline
      if (twoWord?.type === 'text') expect(twoWord.props.text).toBe(`Stride${KEEP}Air`)
    }
  })

  it('sets headline highlight consistently across buildPatterns sizes', () => {
    const sizes = [
      { width: 1080, height: 1080 },
      { width: 1080, height: 1920 },
      { width: 300, height: 250 },
      { width: 728, height: 90 },
    ]
    for (const [id, style] of [
      ['words-only', 'bold'],
      ['photo-band', 'minimal'],
      ['split', 'playful'],
      ['quote', 'premium'],
    ] as const) {
      const set = buildPatterns(id, { style, kit: KIT, content: CONTENT, measure }, sizes)
      const ways = set.flatMap(({ nodes }, i) => {
        const headline = nodes.headline
        if (headline?.type !== 'text') return []
        const run = headline.props.runs.find((each) => !('fontSize' in each.style))
        const short = (sizes[i]?.height ?? 0) <= 100
        if (!run) return short ? [] : ['none']
        const ink = headline.props.style.color
        const colour = run.style.color
        if (colour) expect(apart(colour, ink, 1.5, 20)).toBe(true)
        return [JSON.stringify(run.style)]
      })
      expect(new Set(ways).size, `${id} ${style}`).toBeLessThanOrEqual(1)
    }
  })

  it('caps quote attribution to quote width, keeps whole phrases in short big-number, and keeps sublines across styles', () => {
    for (const [style, width, height] of [
      ['bold', 1080, 1080],
      ['minimal', 1080, 1920],
      ['playful', 1280, 720],
      ['premium', 1080, 1080],
    ] as const) {
      const content = { ...CONTENT, headline: 'Light and quick', attribution: 'Priya Nair, marathon runner' }
      const { nodes } = buildPattern('quote', { style, kit: KIT, content, width, height, measure })
      const quote = nodes.headline
      const by = nodes.attribution
      if (quote?.type !== 'text') throw new Error('no quote')
      if (by?.type !== 'text') continue
      const lines = Math.round(
        quote.props.height / (quote.props.style.fontSize * (quote.props.style.lineHeight ?? 1.2)),
      )
      const line = Math.min(quote.props.width, measure(quote.props, null).width / lines)
      const set = Math.min(by.props.width, measure(by.props, null).width)
      expect(set).toBeLessThanOrEqual(line + 1)
    }

    const plain = 'Off every pair this weekend'
    const clause = 'Off every pair, in store and online this weekend'
    for (const { kicker, headline, units } of [
      { kicker: 'Weekend sale', headline: plain, units: ['Weekend sale', plain] },
      { headline: clause, units: ['Off every pair', clause] },
      { headline: plain, units: [plain] },
    ])
      for (const [style, width, height] of [
        ['bold', 320, 50],
        ['premium', 728, 90],
      ] as const) {
        const content = { ...CONTENT, number: '50%', headline, kicker: kicker ?? '' }
        const words = buildPattern('big-number', { style, kit: KIT, content, width, height, measure }).nodes.headline
        const text = words?.type === 'text' ? words.props.text.replaceAll('\u00a0', ' ') : 'none'
        const size = words?.type === 'text' ? words.props.style.fontSize : 0
        expect(units).toContain(text)
        expect(size).toBeGreaterThanOrEqual(Math.ceil(readableTextSize(width, height)))
      }

    const readContent = {
      ...CONTENT,
      photo: { ...picture, look: { subject: { x: 300, y: 450, width: 1000, height: 400 }, inks: [] } },
    }
    for (const id of ['words-only', 'photo-band', 'split', 'quote']) {
      const has = (style: PatternStyle) =>
        Boolean(
          buildPattern(id, { style, kit: KIT, content: readContent, width: 1080, height: 1080, measure }).nodes.subline,
        )
      if (!has('bold')) continue
      for (const style of PATTERN_STYLES) expect([id, style, has(style)]).toEqual([id, style, true])
    }
  })

  it('crops photo to whole subject clear of logo, and only places wide button beside words when lead keeps size', () => {
    const photo = { ...picture, look: { subject: { x: 300, y: 450, width: 1000, height: 400 }, inks: [] } }
    for (const [id, style, width, height] of [
      ['photo-band', 'bold', 1080, 1080],
      ['photo-band', 'minimal', 1280, 720],
      ['photo-band', 'playful', 1080, 1920],
      ['split', 'premium', 1080, 1080],
      ['split', 'bold', 1280, 720],
      ['split', 'minimal', 728, 90],
    ] as const) {
      const { nodes } = buildPattern(id, { style, kit: KIT, content: { ...CONTENT, photo }, width, height, measure })
      const layer = nodes.photo
      const fill = layer?.type === 'graphic' ? layer.props.fills[0] : undefined
      if (!layer && height <= 100) continue
      if (!layer || fill?.type !== 'image' || !fill.crop)
        throw new Error(`${id} ${style} ${width}x${height} has no cropped photo`)
      const scale = layer.props.width / fill.crop.width
      const subject = {
        x: layer.props.x + (photo.look.subject.x - fill.crop.x) * scale,
        y: layer.props.y + (photo.look.subject.y - fill.crop.y) * scale,
        width: photo.look.subject.width * scale,
        height: photo.look.subject.height * scale,
      }
      expect(within(subject, layer.props), `${id} ${style} ${width}×${height}`).toBe(true)
      const mark = nodes.logo?.props
      if (mark) expect(meets(mark, subject), `${id} ${style} ${width}×${height}`).toBe(false)
    }

    const widePhoto = { ...picture, look: { subject: { x: 200, y: 300, width: 1200, height: 350 }, inks: [] } }
    for (const [id, style] of [
      ['photo-band', 'bold'],
      ['photo-band', 'minimal'],
      ['split', 'playful'],
      ['split', 'premium'],
    ] as const) {
      const { nodes } = buildPattern(id, {
        style,
        kit: KIT,
        content: { ...CONTENT, photo: widePhoto },
        width: 1280,
        height: 720,
        measure,
      })
      const headline = nodes.headline
      const button = nodes.button
      const words = nodes.words
      if (headline?.type !== 'text' || !button || !words) continue
      if (button.props.x < headline.props.x + headline.props.width) continue
      const look = STYLES[style]
      const setting = {
        style: look,
        palette: paletteOf(KIT, look),
        frame: frameRoom(1280, 720, look.margin),
        measure,
      }
      const stacked = stackWords(treeBuilder(), setting, {
        parts: usualWords(CONTENT),
        button: CONTENT.button ?? '',
        room: words.props,
        surface: '#FFFFFFFF',
      })
      expect(headline.props.style.fontSize).toBeGreaterThanOrEqual(stacked.size)
    }
  })
})
