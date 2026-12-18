import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  brandCatalog,
  BrandKit,
  brandVariables,
  EMPTY_BRAND_KIT,
  faceWeights,
  type FontFamily,
  googleFacePaths,
  SaveBrandKit,
} from './api.ts'
import { BrandLooks, FullRead, hasLooksOn, MAX_LOOKS, PastAdScreen } from './brand-looks.ts'
import {
  brandRoleOf,
  brandRolesOf,
  freeToken,
  inBrandRoleOrder,
  kitIsFull,
  withBrandRole,
  withoutBrandRole,
} from './brand-roles.ts'
import { BrandScanProgress, ScanTile, StoredScanProgress } from './brand-scan-progress.ts'
import { type BrandTextStyle, brandTextStyleFamily, newBrandTextStyle, withoutKitFont } from './brand-text-styles.ts'
import { PAST_AD_SOURCES } from './past-ads.ts'
import { CreateProject, UpdateProject } from './project.ts'
import { NO_LETTER_SPACING } from './typography.ts'

const RED = '#E0262BFF'
const CREAM = '#FFF8E7FF'

const KIT_BEFORE = {
  colors: [{ token: 'primary', name: 'Primary', value: '#14213DFF' }],
  fonts: [{ token: 'heading', name: 'Heading', family: 'Lora' }],
  logoAssetId: null,
  voice: '',
}

const HEADLINE = {
  token: 'headline',
  name: 'Headline',
  font: { token: 'heading' },
  fontWeight: 700,
  fontStyle: 'normal',
  lineHeight: 1.1,
  letterSpacing: { unit: 'percent', value: -1 },
}

const ROLE_KIT: BrandKit = {
  ...EMPTY_BRAND_KIT,
  colors: [
    { token: 'sale-red', name: 'Sale red', value: RED },
    { token: 'primary', name: 'Primary', value: '#14213DFF' },
    { token: 'cream', name: 'Cream', value: CREAM },
  ],
  fonts: [
    { token: 'heading', name: 'Heading', family: 'Inter' },
    { token: 'text', name: 'Text', family: 'Noto Sans' },
  ],
}

const ENGLISH = (preset: string | null, n: number) =>
  preset ? `${preset[0]?.toUpperCase()}${preset.slice(1)}` : `Style ${n}`

function addStyles(kit: BrandKit, count: number): BrandKit {
  let next = kit
  for (let i = 0; i < count; i++) next = { ...next, textStyles: [...next.textStyles, newBrandTextStyle(next, ENGLISH)] }
  return next
}

describe('BrandKit, SaveBrandKit & brandVariables', () => {
  it('handles legacy kits without textStyles, enforces max 12 styles, strips fontSize, and validates font refs', () => {
    expect(BrandKit.parse(KIT_BEFORE).textStyles).toEqual([])
    expect(SaveBrandKit.parse(KIT_BEFORE).textStyles).toBeUndefined()
    expect(SaveBrandKit.parse({ ...KIT_BEFORE, textStyles: [] }).textStyles).toEqual([])

    const many = Array.from({ length: 13 }, (_, i) => ({ ...HEADLINE, token: `style-${i + 1}` }))
    expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: many.slice(0, 12) }).success).toBe(true)
    expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: many }).success).toBe(false)
    expect(BrandKit.parse({ ...KIT_BEFORE, textStyles: [{ ...HEADLINE, fontSize: 40 }] }).textStyles).toEqual([
      HEADLINE,
    ])
    expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: [{ ...HEADLINE, font: {} }] }).success).toBe(false)
    expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: [{ ...HEADLINE, font: 'Inter' }] }).success).toBe(false)
  })

  it('rejects colliding/reserved textStyle tokens and non-font references, while allowing font roles and kit fonts', () => {
    for (const token of ['primary', 'heading', 'body', 'accent', 'logo'])
      expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: [{ ...HEADLINE, token }] }).success, token).toBe(false)
    expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: [HEADLINE, HEADLINE] }).success).toBe(false)
    expect(SaveBrandKit.safeParse({ ...KIT_BEFORE, textStyles: [{ ...HEADLINE, token: 'primary' }] }).success).toBe(
      false,
    )

    const kit = { ...KIT_BEFORE, colors: [...KIT_BEFORE.colors, { token: 'red', name: 'Red', value: RED }] }
    const subhead = { ...HEADLINE, token: 'subhead', name: 'Subhead' }
    for (const token of ['red', 'primary', 'text', 'subhead', 'logo'])
      expect(
        BrandKit.safeParse({ ...kit, textStyles: [{ ...HEADLINE, font: { token } }, subhead] }).success,
        token,
      ).toBe(false)
    for (const token of ['heading', 'body', 'brand-serif'])
      expect(BrandKit.safeParse({ ...KIT_BEFORE, textStyles: [{ ...HEADLINE, font: { token } }] }).success, token).toBe(
        true,
      )
  })

  it('resolves brandVariables for colours, fonts, non-SVG logos (taking precedence over colour token), and textStyles', () => {
    const kit = BrandKit.parse({
      ...KIT_BEFORE,
      logoAssetId: 'logo-1',
      colors: [...KIT_BEFORE.colors, { token: 'logo', name: 'Logo', value: RED }],
      fonts: [...KIT_BEFORE.fonts, { token: 'script', name: 'Script', family: 'Pacifico' }],
      textStyles: [
        { ...HEADLINE, textCase: 'upper' },
        { ...HEADLINE, token: 'quote', name: 'Quote', font: { token: 'script' }, lineHeight: undefined },
        { ...HEADLINE, token: 'small', name: 'Small', font: { family: 'Inter' }, fontStyle: 'italic' },
        { ...HEADLINE, token: 'body-text', name: 'Body', font: { token: 'body' } },
      ],
    })
    const vars = brandVariables(kit, { id: 'logo-1', contentType: 'image/png' })
    expect(vars['brand:logo']).toBe('logo-1')
    expect(vars['brand:headline']).toMatchObject({ fontFamily: 'Lora', fontWeight: 700, textCase: 'upper' })
    expect(vars['brand:quote']).not.toHaveProperty('lineHeight')
    expect(vars['brand:small']).toMatchObject({ fontFamily: 'Inter', fontStyle: 'italic' })
    expect(vars['brand:body-text']).not.toHaveProperty('fontFamily')

    expect(brandVariables(kit, { id: 'logo-1', contentType: 'image/svg+xml' })['brand:logo']).toBe(RED)
    expect(brandVariables({ ...kit, colors: KIT_BEFORE.colors })['brand:logo']).toBeUndefined()
  })
})

describe('font catalog helpers', () => {
  const family = (name: string, source: 'google' | 'upload', id: string): FontFamily => ({
    family: name,
    source,
    category: source === 'google' ? 'serif' : null,
    faces: [{ id, family: name, weight: 400, style: 'normal', source, byteSize: 1 }],
  })

  it('expands variable faceWeights, builds googleFacePaths only for google faces, and merges brandCatalog', () => {
    expect(faceWeights({ weight: 700 })).toEqual([700])
    expect(faceWeights({ weight: 350, weights: { min: 250, max: 750 } })).toEqual([
      250, 300, 350, 400, 500, 600, 700, 750,
    ])
    expect(googleFacePaths({ id: 'k3v9', source: 'google' })).toEqual({
      file: '/fonts/google/faces/k3v9.ttf',
      preview: '/fonts/google/faces/k3v9.png',
      match: '/fonts/google/match/v1/k3v9.ttf',
    })
    expect([
      googleFacePaths({ id: 'k3v9', source: 'upload' }),
      googleFacePaths({ id: 'builtin', source: 'builtin' }),
    ]).toEqual([null, null])

    const google = [family('lora', 'google', 'g1'), family('Zilla', 'google', 'g2'), family('Égal', 'google', 'g3')]
    const catalog = brandCatalog(google, [family('lora', 'upload', 'u1'), family('Brand', 'upload', 'u2')])
    expect(catalog.map((f) => [f.family, f.source, f.faces[0]?.id])).toEqual([
      ['Brand', 'upload', 'u2'],
      ['Zilla', 'google', 'g2'],
      ['lora', 'upload', 'u1'],
      ['Égal', 'google', 'g3'],
    ])
  })
})

describe('brand-roles', () => {
  it('scopes roles by kind in brandRoleOf, inBrandRoleOrder, and brandRolesOf', () => {
    expect([brandRoleOf('color', 'primary'), brandRoleOf('font', 'primary'), brandRoleOf('color', 'sale-red')]).toEqual(
      ['primary', undefined, undefined],
    )
    const withAccent = { ...ROLE_KIT, colors: [...ROLE_KIT.colors, { token: 'accent', name: 'Accent', value: RED }] }
    expect(inBrandRoleOrder('color', withAccent.colors).map((c) => c.token)).toEqual([
      'primary',
      'accent',
      'sale-red',
      'cream',
    ])
    expect(brandRolesOf(ROLE_KIT, 'color').map((r) => r.role)).toEqual(['primary', 'secondary', 'accent', 'background'])
    expect(brandRolesOf(ROLE_KIT, 'font').map(({ role, entry }) => [role, entry?.family])).toEqual([
      ['heading', 'Inter'],
      ['body', undefined],
    ])
  })

  it('adds, updates, and removes roles with withBrandRole / withoutBrandRole while respecting kitIsFull and kind collisions', () => {
    expect(withBrandRole(ROLE_KIT, 'color', 'accent', RED).colors.at(-1)).toEqual({
      token: 'accent',
      name: 'Accent',
      value: RED,
    })
    const renamed = { ...ROLE_KIT, colors: ROLE_KIT.colors.map((c) => ({ ...c, name: 'Navy' })) }
    expect(withBrandRole(renamed, 'color', 'primary', RED).colors[1]).toEqual({
      token: 'primary',
      name: 'Navy',
      value: RED,
    })
    expect(withBrandRole(ROLE_KIT, 'color', 'text', RED)).toBe(ROLE_KIT)
    expect(withoutBrandRole(ROLE_KIT, 'color', 'text')).toBe(ROLE_KIT)
    expect(withoutBrandRole(ROLE_KIT, 'color', 'primary').colors.map((c) => c.token)).toEqual(['sale-red', 'cream'])

    const fonts = Array.from({ length: 7 }, (_, i) => ({ token: `font-${i}`, name: `F ${i}`, family: 'Inter' }))
    const full = { ...ROLE_KIT, fonts: [...fonts, { token: 'heading', name: 'Heading', family: 'Inter' }] }
    expect([kitIsFull(full, 'font'), kitIsFull(full, 'color')]).toEqual([true, false])
    expect(withBrandRole(full, 'font', 'body', 'Lora')).toBe(full)
    expect(withBrandRole(full, 'font', 'heading', 'Lora').fonts.at(-1)?.family).toBe('Lora')
  })

  it('generates freeToken avoiding existing tokens, reserved role/logo tokens, and textStyle or referenced font tokens', () => {
    expect([freeToken(ROLE_KIT, 'Colour 3'), freeToken(ROLE_KIT, 'Sale red'), freeToken(ROLE_KIT, '  ')]).toEqual([
      'colour-3',
      'sale-red-2',
      'token',
    ])
    expect([
      freeToken(EMPTY_BRAND_KIT, 'Primary'),
      freeToken(EMPTY_BRAND_KIT, 'Body'),
      freeToken(EMPTY_BRAND_KIT, 'Logo'),
    ]).toEqual(['primary-2', 'body-2', 'logo-2'])
    const withStyle: BrandKit = {
      ...ROLE_KIT,
      textStyles: [
        {
          token: 'headline',
          name: 'Headline',
          font: { token: 'brand-serif' },
          fontWeight: 700,
          fontStyle: 'normal',
          letterSpacing: NO_LETTER_SPACING,
        },
      ],
    }
    expect([freeToken(withStyle, 'Headline'), freeToken(withStyle, 'Brand serif')]).toEqual([
      'headline-2',
      'brand-serif-2',
    ])
  })
})

describe('brand-text-styles', () => {
  const KIT: BrandKit = {
    ...EMPTY_BRAND_KIT,
    fonts: [
      { token: 'heading', name: 'Heading', family: 'Lora' },
      { token: 'brand-serif', name: 'Brand serif', family: 'Playfair Display' },
    ],
  }

  it('creates Headline/Subhead/Body presets then numbered styles avoiding name and token collisions', () => {
    const kit = addStyles(KIT, 6)
    expect(kit.textStyles.map((s) => [s.token, s.name, s.font])).toEqual([
      ['headline', 'Headline', { token: 'heading' }],
      ['subhead', 'Subhead', { token: 'heading' }],
      ['body-text', 'Body', { token: 'body' }],
      ['style-4', 'Style 4', { token: 'body' }],
      ['style-5', 'Style 5', { token: 'body' }],
      ['style-6', 'Style 6', { token: 'body' }],
    ])
    const without4 = { ...kit, textStyles: kit.textStyles.filter((s) => s.name !== 'Style 4') }
    expect(newBrandTextStyle(without4, ENGLISH).name).toBe('Style 4')
    const withoutHeadline = { ...kit, textStyles: kit.textStyles.filter((s) => s.token !== 'headline') }
    expect(newBrandTextStyle(withoutHeadline, ENGLISH).name).toBe('Headline')
    expect(newBrandTextStyle({ ...KIT, colors: [{ token: 'headline', name: 'H', value: RED }] }, ENGLISH).name).toBe(
      'Subhead',
    )
  })

  it('resolves brandTextStyleFamily and detaches custom fonts on withoutKitFont while keeping role references', () => {
    const style = (font: BrandTextStyle['font']): BrandTextStyle => ({ ...newBrandTextStyle(KIT, ENGLISH), font })
    expect([
      brandTextStyleFamily(KIT, style({ token: 'heading' })),
      brandTextStyleFamily(KIT, style({ family: 'Inter' })),
      brandTextStyleFamily(KIT, style({ token: 'body' })),
    ]).toEqual(['Lora', 'Inter', undefined])

    const one = addStyles(KIT, 1)
    const custom = { ...one, textStyles: one.textStyles.map((s) => ({ ...s, font: { token: 'brand-serif' } })) }
    const detached = withoutKitFont(custom, 'brand-serif')
    expect(detached.fonts.map((f) => f.token)).toEqual(['heading'])
    expect(detached.textStyles.map((s) => s.font)).toEqual([{ family: 'Playfair Display' }])
    expect(withoutKitFont(one, 'heading').textStyles.map((s) => s.font)).toEqual([{ token: 'heading' }])
  })
})

describe('brand-looks, scan-progress & project', () => {
  const lab = JSON.parse(readFileSync(new URL('./fixtures/brand-looks-wholetruth.json', import.meta.url), 'utf8')) as {
    kit: BrandLooks
    screen: unknown
    read: unknown
  }

  it('validates real lab BrandLooks, PastAdScreen, FullRead, MAX_LOOKS cap, and hasLooksOn', () => {
    expect(BrandLooks.parse(lab.kit)).toEqual(lab.kit)
    expect(PastAdScreen.parse(lab.screen)).toEqual(lab.screen)
    expect(FullRead.parse(lab.read)).toEqual(lab.read)

    const six = Array.from({ length: MAX_LOOKS + 1 }, (_, i) => ({
      ...lab.kit.looks[i % lab.kit.looks.length],
      id: `look-${i}`,
    }))
    expect(BrandLooks.safeParse({ ...lab.kit, looks: six }).success).toBe(false)

    expect(hasLooksOn(lab.kit)).toBe(true)
    expect(hasLooksOn({ ...lab.kit, off: lab.kit.looks.map((l) => l.id) })).toBe(false)
    const empty = lab.kit.looks.map((l) => ({ ...l, layouts: l.layouts.map((ly) => ({ ...ly, pastAds: [] })) }))
    expect(hasLooksOn({ ...lab.kit, looks: empty })).toBe(false)
    expect(hasLooksOn(null)).toBe(false)
  })

  it('validates BrandScanProgress source alignment, strips stored pictures, and enforces CreateProject / UpdateProject', () => {
    expect(ScanTile.shape.source.options).toEqual([...PAST_AD_SOURCES])
    const stored = StoredScanProgress.parse({
      step: 'screening',
      colours: ['#7a2a4f'],
      logo: 0,
      looks: [],
      tiles: [{ key: 'meta:1', source: 'meta', picture: 1, pastAdId: null, setAside: false, lead: null, look: null }],
      pictures: ['workspaces/w/temporary/j/logo'],
    })
    expect(BrandScanProgress.parse(stored)).not.toHaveProperty('pictures')

    expect(CreateProject.parse({ name: '  Summer Drop  ' })).toEqual({
      name: 'Summer Drop',
      brief: '',
      attachmentAssetIds: [],
    })
    expect(CreateProject.safeParse({ name: '   ' }).success).toBe(false)
    expect(UpdateProject.safeParse({}).success).toBe(false)
    expect(UpdateProject.safeParse({ archived: true }).success).toBe(true)
  })
})
