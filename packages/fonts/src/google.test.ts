import { describe, expect, it } from 'vitest'

import { GOOGLE_FONTS, googleFaces, googleFileUrl } from './google.ts'
import { googleFontList, parseMetadata, scriptCodes, subsetScripts } from './google-metadata.ts'
import { FONT_FACES } from './index.ts'
import { SCRIPT_FONTS } from './scripts.ts'
import { SHIPPED_RANKS } from './shipped-ranks.ts'

const CATEGORIES = ['sans-serif', 'serif', 'display', 'handwriting', 'monospace']

const FAMILIES_IN_USE = [
  'Inter',
  'Roboto',
  'Open Sans',
  'Montserrat',
  'Poppins',
  'Lato',
  'Oswald',
  'Raleway',
  'Nunito',
  'Work Sans',
  'DM Sans',
  'Space Grotesk',
  'Rubik',
  'Bebas Neue',
  'Anton',
  'Archivo Black',
  'Playfair Display',
  'Merriweather',
  'Lora',
  'DM Serif Display',
  'Abril Fatface',
  'Lobster',
  'Pacifico',
  'Dancing Script',
  'Caveat',
  'Permanent Marker',
  'Space Mono',
  'Cairo',
  'Tajawal',
  'Hind',
]

const ALIASES = `# PropertyValueAliases.txt
sc ; Arab                             ; Arabic
sc ; Cyrl                             ; Cyrillic
sc ; Latn                             ; Latin
sc ; Ital                             ; Old_Italic
gc ; L                                ; Letter
`

function metadata(name: string, license: string, fonts: string[], extra = ''): string {
  const files = fonts
    .map((font) => {
      const [filename, style = 'normal', weight = '400'] = font.split(' ')
      return `fonts {\n  name: "${name}"\n  style: "${style}"\n  weight: ${weight}\n  filename: "${filename}"\n}`
    })
    .join('\n')
  return `name: "${name}"\nlicense: "${license}"\ncategory: "SANS_SERIF"\n${files}\nsubsets: "latin"\nsubsets: "menu"\n${extra}`
}

const treeOf = (...paths: string[]) => paths.map((path, i) => ({ path, sha: String(i).padStart(40, 'a'), size: 100 }))

const listed = (family: string, popularity: number, defaultSort = popularity, category = 'Sans Serif') => ({
  family,
  category,
  popularity,
  defaultSort,
})

describe('GOOGLE_FONTS catalog & helpers', () => {
  const names = GOOGLE_FONTS.map((f) => f.family)
  const nameSet = new Set(names)

  it('has ~1,900 unique families across all categories with valid licences, paths, faces, and storage budget', () => {
    expect(names.length).toBeGreaterThanOrEqual(1800)
    expect(nameSet.size).toBe(names.length)
    expect(new Set(GOOGLE_FONTS.map((f) => f.category))).toEqual(new Set(CATEGORIES))

    const bad = GOOGLE_FONTS.filter(
      (f) =>
        !CATEGORIES.includes(f.category) ||
        !['OFL', 'Apache-2.0', 'UFL'].includes(f.licence) ||
        !/^(ofl|apache|ufl)\/[a-z0-9]+$/.test(f.path) ||
        f.faces.length === 0,
    )
    expect(bad.map((f) => f.family)).toEqual([])

    const bytes = GOOGLE_FONTS.flatMap((f) => f.faces).reduce((sum, face) => sum + face.bytes, 0)
    expect(bytes).toBeGreaterThan(1.5e9)
    expect(bytes).toBeLessThan(2.5e9)
  })

  it('orders ranks contiguously with shipped fonts, excludes shipped families, and keeps script & in-use families', () => {
    const places = [...GOOGLE_FONTS.map((f) => f.rank), ...Object.values(SHIPPED_RANKS)].sort((a, b) => a - b)
    expect(places).toEqual(places.map((_, i) => i + 1))
    expect(GOOGLE_FONTS.map((f) => f.rank)).toEqual(GOOGLE_FONTS.map((f) => f.rank).sort((a, b) => a - b))
    expect(Object.keys(SHIPPED_RANKS).sort()).toEqual([...new Set(FONT_FACES.map((f) => f.family))].sort())

    expect(names.filter((name) => FONT_FACES.some((f) => f.family === name))).toEqual([])
    expect(SCRIPT_FONTS.filter((f) => !nameSet.has(f.family)).map((f) => f.family)).toEqual([])
    expect(FAMILIES_IN_USE.filter((name) => !nameSet.has(name))).toEqual([])
  })

  it('validates per-face weight/style/sha uniqueness and ISO 15924 script codes', () => {
    const badFaces = GOOGLE_FONTS.filter(({ faces }) =>
      faces.some(
        (face, i) =>
          !Number.isInteger(face.weight) ||
          face.weight < 1 ||
          face.weight > 1000 ||
          !['normal', 'italic'].includes(face.style) ||
          !/^[0-9a-f]{40}$/.test(face.blob) ||
          face.bytes <= 0 ||
          faces.findIndex((other) => other.weight === face.weight && other.style === face.style) !== i,
      ),
    )
    expect(badFaces.map((f) => f.family)).toEqual([])

    expect(
      GOOGLE_FONTS.filter((f) => f.scripts.some((code) => !/^[A-Z][a-z]{3}$/.test(code))).map((f) => f.family),
    ).toEqual([])
    expect(GOOGLE_FONTS.find((f) => f.family === 'Noto Sans JP')?.scripts).toContain('Jpan')
    expect(GOOGLE_FONTS.find((f) => f.family === 'Cairo')?.scripts).toEqual(expect.arrayContaining(['Arab', 'Latn']))
  })

  it('builds pinned googleFileUrl and resolves variable vs static googleFaces', () => {
    expect(googleFileUrl({ path: 'ofl/inter' }, { file: 'Inter[opsz,wght].ttf' })).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/google\/fonts\/[0-9a-f]{40}\/ofl\/inter\/Inter%5Bopsz%2Cwght%5D\.ttf$/,
    )

    const roboto = GOOGLE_FONTS.find((f) => f.family === 'Roboto')
    const abeezee = GOOGLE_FONTS.find((f) => f.family === 'ABeeZee')
    if (!roboto || !abeezee) throw new Error('Roboto or ABeeZee left the list')
    expect(googleFaces(roboto).map(({ style, weight, weights }) => ({ style, weight, weights }))).toEqual([
      { style: 'normal', weight: 400, weights: { min: 100, max: 900 } },
      { style: 'italic', weight: 400, weights: { min: 100, max: 900 } },
    ])
    expect(googleFaces(abeezee).every((face) => face.weights === undefined)).toBe(true)
  })
})

describe('google-metadata', () => {
  const list = (input: Partial<Parameters<typeof googleFontList>[0]>) =>
    googleFontList({ metadata: [], tree: [], listing: [], aliases: ALIASES, shipped: new Set(), ...input })

  it('parses METADATA.pb fields and UTF-8 octal/quote escapes, and rejects invalid metadata', () => {
    const text = `# The family's metadata.
name: "Vary Sans"
designer: "Someone"
license: "OFL"
fonts {
  name: "Vary Sans"
  style: "normal"
  weight: 400
  filename: "VarySans[wght].ttf"
  copyright: "Copyright 2020 "
    "The Vary Sans Authors"
}
subsets: "arabic"
subsets: "latin"
axes {
  tag: "wght"
  min_value: 100.0
  max_value: 900.0
}
primary_script: "Arab"
source {
  files {
    source_file: "a.ttf"
  }
}
`
    expect(parseMetadata(text)).toEqual({
      name: 'Vary Sans',
      license: 'OFL',
      fonts: [{ style: 'normal', weight: 400, filename: 'VarySans[wght].ttf' }],
      subsets: ['arabic', 'latin'],
      axes: [{ tag: 'wght', min: 100, max: 900 }],
      primaryScript: 'Arab',
    })
    expect(parseMetadata('name: "Caf\\303\\251 \\"Sans\\""\nlicense: "OFL"').name).toBe('Café "Sans"')
    expect(() => parseMetadata('name: "A"\nlicense: "OFL"\nfonts {')).toThrow()
    expect(() => parseMetadata('license: "OFL"')).toThrow(/names no family/)
  })

  it('maps Unicode script aliases and subsets to ISO 15924 codes and rejects unknown subsets', () => {
    const codes = scriptCodes(ALIASES)
    expect(codes.get('arabic')).toBe('Arab')
    expect(codes.get('old-italic')).toBe('Ital')
    expect(codes.has('letter')).toBe(false)

    expect(subsetScripts(['latin', 'latin-ext', 'vietnamese', 'menu', 'cyrillic-ext', 'old-italic'], codes)).toEqual([
      'Latn',
      'Cyrl',
      'Ital',
    ])
    expect(subsetScripts(['japanese', 'korean', 'chinese-hongkong', 'emoji', 'math'], codes)).toEqual([
      'Jpan',
      'Kore',
      'Hant',
      'Zsye',
      'Zmth',
    ])
    expect(() => subsetScripts(['klingon'], codes)).toThrow(/klingon/)
  })

  it('builds listed families with axes/scripts, filters licences, and ranks shipped & tiebreaks', () => {
    const { families: single, leftOut: singleLeft } = list({
      metadata: [
        {
          path: 'ofl/varysans',
          text: metadata(
            'Vary Sans',
            'OFL',
            ['VarySans-Italic[wght].ttf italic', 'VarySans[wght].ttf'],
            'subsets: "arabic"\naxes {\n  tag: "wght"\n  min_value: 100\n  max_value: 900\n}\nprimary_script: "Arab"',
          ),
        },
      ],
      tree: treeOf('ofl/varysans/VarySans[wght].ttf', 'ofl/varysans/VarySans-Italic[wght].ttf'),
      listing: [listed('Vary Sans', 7, 7, 'Display')],
    })
    expect(singleLeft).toEqual([])
    expect(single).toEqual([
      {
        family: 'Vary Sans',
        category: 'display',
        rank: 1,
        licence: 'OFL',
        path: 'ofl/varysans',
        scripts: ['Arab', 'Latn'],
        axes: [{ tag: 'wght', min: 100, max: 900 }],
        faces: [
          { file: 'VarySans[wght].ttf', blob: treeOf('', '')[0]?.sha, bytes: 100, weight: 400, style: 'normal' },
          { file: 'VarySans-Italic[wght].ttf', blob: treeOf('', '')[1]?.sha, bytes: 100, weight: 400, style: 'italic' },
        ],
      },
    ])

    const { families: licenced, leftOut: badLic } = list({
      metadata: [
        { path: 'ofl/one', text: metadata('One', 'OFL', ['One.ttf']) },
        { path: 'apache/two', text: metadata('Two', 'APACHE2', ['Two.ttf']) },
        { path: 'ufl/three', text: metadata('Three', 'UFL', ['Three.ttf']) },
        { path: 'ofl/four', text: metadata('Four', 'PROPRIETARY', ['Four.ttf']) },
      ],
      tree: treeOf('ofl/one/One.ttf', 'apache/two/Two.ttf', 'ufl/three/Three.ttf', 'ofl/four/Four.ttf'),
      listing: [listed('One', 1), listed('Two', 2), listed('Three', 3), listed('Four', 4)],
    })
    expect(licenced.map((f) => [f.family, f.licence])).toEqual([
      ['One', 'OFL'],
      ['Two', 'Apache-2.0'],
      ['Three', 'UFL'],
    ])
    expect(badLic).toEqual([{ family: 'Four', reason: 'its licence is PROPRIETARY' }])

    const rankNames = ['Cee', 'Bee', 'Noto Sans', 'Ay', 'Dee']
    const { families: ranked, shipped } = list({
      metadata: rankNames.map((name, i) => ({ path: `ofl/f${i}`, text: metadata(name, 'OFL', ['F.ttf']) })),
      tree: treeOf(...rankNames.map((_, i) => `ofl/f${i}/F.ttf`)),
      listing: [
        listed('Cee', 2, 1),
        listed('Bee', 2, 1),
        listed('Noto Sans', 2, 3),
        listed('Ay', 2, 5),
        listed('Dee', 1, 9),
      ],
      shipped: new Set(['Noto Sans']),
    })
    expect(ranked.map((f) => [f.family, f.rank])).toEqual([
      ['Dee', 1],
      ['Bee', 2],
      ['Cee', 3],
      ['Ay', 5],
    ])
    expect(shipped).toEqual([{ family: 'Noto Sans', rank: 4 }])
  })

  it('filters unlisted, missing, duplicate-folder, and duplicate-face families, and prefers variable over static faces', () => {
    const { families, leftOut } = list({
      metadata: [
        { path: 'ofl/unlisted', text: metadata('Unlisted', 'OFL', ['U.ttf']) },
        { path: 'ofl/notosans', text: metadata('Noto Sans', 'OFL', ['N.ttf']) },
        { path: 'ofl/lost', text: metadata('Lost', 'OFL', ['Gone.ttf']) },
        { path: 'ofl/kept', text: metadata('Kept', 'OFL', ['K.ttf']) },
        { path: 'apache/kept', text: metadata('Kept', 'APACHE2', ['K.ttf']) },
        { path: 'ofl/twice', text: metadata('Twice', 'OFL', ['A.ttf', 'B.ttf']) },
      ],
      tree: treeOf(
        'ofl/unlisted/U.ttf',
        'ofl/notosans/N.ttf',
        'ofl/kept/K.ttf',
        'apache/kept/K.ttf',
        'ofl/twice/A.ttf',
        'ofl/twice/B.ttf',
      ),
      listing: [
        listed('Noto Sans', 1),
        listed('Lost', 2),
        listed('Kept', 3),
        listed('Elsewhere', 4),
        listed('Twice', 5),
      ],
      shipped: new Set(['Noto Sans']),
    })
    expect(families.map((f) => [f.family, f.path])).toEqual([['Kept', 'apache/kept']])
    expect(leftOut).toEqual([
      { family: 'Elsewhere', reason: 'google/fonts has no METADATA.pb for it' },
      { family: 'Kept', reason: 'another folder holds it too, so ofl/kept is left out' },
      { family: 'Lost', reason: 'google/fonts has no file Gone.ttf' },
      { family: 'Noto Sans', reason: 'we ship it' },
      { family: 'Twice', reason: 'two files have the weight 400 and style normal' },
      { family: 'Unlisted', reason: 'Google Fonts does not serve it' },
    ])

    const varFiles = [
      'M[wght].ttf',
      'M-Italic[wght].ttf italic',
      'M-Regular.ttf',
      'M-Bold.ttf normal 700',
      'M-Black.ttf normal 900',
    ]
    const { families: varFam } = list({
      metadata: [
        {
          path: 'ofl/mono',
          text: metadata('Mono', 'OFL', varFiles, 'axes {\n  tag: "wght"\n  min_value: 300\n  max_value: 800\n}'),
        },
      ],
      tree: treeOf(...varFiles.map((file) => `ofl/mono/${file.split(' ')[0]}`)),
      listing: [listed('Mono', 1)],
    })
    expect(varFam[0]?.faces.map((face) => [face.file, face.weight, face.style])).toEqual([
      ['M[wght].ttf', 400, 'normal'],
      ['M-Italic[wght].ttf', 400, 'italic'],
    ])
  })
})
