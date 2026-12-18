import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { paintsWith, swapAccent } from './accent.ts'
import { ARTWORK_SET_IDS, ARTWORK_SETS, artworkPinOf } from './artwork-sets.ts'
import { readArtworkFiles, readRepositoryArtwork, readZipArtwork } from './artwork-sources.ts'
import { readStickerPictures } from './fluent-archive.ts'
import { readIllustrationFiles, readRepositorySet } from './illustration-sources.ts'
import { SET_NOTICES } from './notices.ts'
import { patternTile } from './pattern-tile.ts'
import type { TarFile } from './read-tar.ts'
import { readZip } from './read-zip.ts'
import { paintsWithAny, recolour } from './recolour.ts'
import {
  ICON_SET_IDS,
  ICON_SETS,
  ILLUSTRATION_SET_IDS,
  ILLUSTRATION_SETS,
  pinOf,
  STICKER_SET_IDS,
  STICKER_SETS,
} from './sets.ts'
import { zipOf } from './test-zip.ts'

const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const noLinks = () => Promise.reject(new Error('no link is fetched'))
const tarArchive = (files: Record<string, string>) => async (_source: unknown, onFile: TarFile) => {
  for (const [path, text] of Object.entries(files)) await onFile(path, Buffer.from(text))
  await onFile('README.md', Buffer.from('not art'))
}

describe('zip and archive sources', () => {
  it('reads stored and deflated zip entries, skips directories, and refuses non-zip input', () => {
    const zip = zipOf([
      { path: 'pack/', text: '', method: 0 },
      { path: 'pack/arrows/arrow-1.svg', text: '<svg/>', method: 8 },
      { path: 'pack/README.txt', text: 'Thanks', method: 0 },
      { path: 'pack/empty.txt', text: '', method: 8 },
    ])
    expect(readZip(zip).map(({ path, bytes }) => [path, new TextDecoder().decode(bytes)])).toEqual([
      ['pack/arrows/arrow-1.svg', '<svg/>'],
      ['pack/README.txt', 'Thanks'],
      ['pack/empty.txt', ''],
    ])
    expect(() => readZip(new TextEncoder().encode('not a zip at all, just words'))).toThrow('not a zip archive')
  })

  it('reads pinned sticker archive files and refuses hash mismatch or missing entries', async () => {
    const makeEntry = (path: string, text: string) => {
      const bytes = Buffer.from(text)
      return { bytes, picture: { path, sha256: sha256(bytes), byteSize: bytes.length, width: 1, height: 1 } }
    }
    const stream =
      (...files: { picture: { path: string }; bytes: Buffer }[]) =>
      async (onFile: TarFile) => {
        for (const { picture, bytes } of files) await onFile(picture.path, bytes)
        await onFile('README.md', Buffer.from('not a picture'))
      }
    const rocket = makeEntry('assets/Rocket/3D/rocket_3d.png', 'rocket')
    const fire = makeEntry('assets/Fire/3D/fire_3d.png', 'fire')
    const told: string[] = []
    await readStickerPictures(
      [rocket.picture],
      async (picture, bytes) => {
        told.push(`${picture.path} ${Buffer.from(bytes).toString()}`)
      },
      stream(fire, rocket),
    )
    expect(told).toEqual(['assets/Rocket/3D/rocket_3d.png rocket'])

    const rejected: string[] = []
    await expect(
      readStickerPictures(
        [rocket.picture],
        async ({ path }) => void rejected.push(path),
        stream({ ...rocket, bytes: Buffer.from('another rocket') }),
      ),
    ).rejects.toThrow(/has SHA-256 .*, not the pinned/)
    expect(rejected).toEqual([])
    await expect(readStickerPictures([rocket.picture], async () => {}, stream())).rejects.toThrow(
      'the archive lacks assets/Rocket/3D/rocket_3d.png',
    )
  })

  it('reads artwork repos/patterns/links, verifies SHA-256 pins, and blocks disallowed links or traversal', async () => {
    const SHAPE = '<svg><path fill="white"/></svg>'
    const PATTERN = {
      title: 'Waves - 1',
      slug: 'waves-1',
      mode: 'stroke' as const,
      width: 20,
      height: 10,
      tags: ['waves'],
      path: "<path d='M0 5h20'/>",
    }
    const INDEX = `const index = ${JSON.stringify([PATTERN])}; export default index;`
    const tile = patternTile(PATTERN)

    const repoPaths: string[] = []
    await readRepositoryArtwork('coolshapes', async ({ path }) => void repoPaths.push(path), {
      archive: tarArchive({ 'public/shapes/svg/star_1.svg': SHAPE, 'public/other.svg': SHAPE }),
      link: noLinks,
    })
    expect(repoPaths).toEqual(['public/shapes/svg/star_1.svg'])

    const tiles: [string, string][] = []
    await readRepositoryArtwork(
      'pattern-monster',
      async ({ path, bytes }) => void tiles.push([path, new TextDecoder().decode(bytes)]),
      { archive: tarArchive({ 'src/routes/_index.js': INDEX }), link: noLinks },
    )
    expect(tiles).toEqual([['src/routes/_index.js#waves-1', tile]])

    const badZip = zipOf([{ path: 'dddoodle-pack/arrows/arrow-1.svg', text: '<svg/>', method: 8 }])
    await expect(readZipArtwork('dddoodle', { archive: tarArchive({}), link: async () => badZip })).rejects.toThrow(
      /not the pinned 4c1c07c/,
    )

    const link = 'https://pub-821312cfd07a4061bf7b99c1f23ed29b.r2.dev/v1/dynamic/color/rocket-dynamic-color.png'
    const told: string[] = []
    await readArtworkFiles(
      [
        { set: 'coolshapes', source: 'public/shapes/svg/star_1.svg', sha256: sha256(SHAPE) },
        { set: 'pattern-monster', source: 'src/routes/_index.js#waves-1', sha256: sha256(tile) },
        { set: '3dicons', source: link, sha256: sha256('png') },
      ],
      async ({ source }) => void told.push(source),
      {
        archive: tarArchive({ 'public/shapes/svg/star_1.svg': SHAPE, 'src/routes/_index.js': INDEX }),
        link: async (url) => (url === link ? new TextEncoder().encode('png') : Promise.reject(new Error(url))),
      },
    )
    expect(told).toEqual(['public/shapes/svg/star_1.svg', 'src/routes/_index.js#waves-1', link])

    const readers = { archive: tarArchive({ 'public/shapes/svg/star_1.svg': SHAPE }), link: noLinks }
    await expect(
      readArtworkFiles(
        [{ set: 'coolshapes', source: 'public/shapes/svg/star_1.svg', sha256: sha256('other') }],
        async () => {},
        readers,
      ),
    ).rejects.toThrow(/not the pinned/)
    await expect(
      readArtworkFiles(
        [{ set: 'coolshapes', source: 'public/shapes/svg/gone.svg', sha256: sha256(SHAPE) }],
        async () => {},
        readers,
      ),
    ).rejects.toThrow(/lack public\/shapes\/svg\/gone/)

    const fetched: string[] = []
    const base =
      'https://raw.githubusercontent.com/Poipoise/Deadly-Faith/ea19f5b3ce8c4c01027b2fb9389f82cf293779c1/kenney_smoke-particles/PNG/'
    for (const source of ['https://elsewhere.example/a.png', `${base}../../../other/a.png`])
      await expect(
        readArtworkFiles([{ set: 'kenney-smoke', source, sha256: '0' }], async () => {}, {
          archive: tarArchive({}),
          link: async (url) => (fetched.push(url), new Uint8Array()),
        }),
      ).rejects.toThrow(/not a link to kenney-smoke/)
    expect(fetched).toEqual([])
  })

  it('reads illustration repos/links, replaces accent CSS var, verifies pins and blocks disallowed URLs', async () => {
    const SCENE = '<svg fill="var(--primary-svg-color)"/>'
    const WRITTEN = '<svg fill="#6c63ff"/>'
    const repoFiles: [string, string][] = []
    await readRepositorySet(
      'undraw',
      async (path, bytes) => void repoFiles.push([path, new TextDecoder().decode(bytes)]),
      { archive: tarArchive({ 'svgs/delivery.svg': SCENE, 'svgs/notes.txt': 'no' }), link: noLinks },
    )
    expect(repoFiles).toEqual([['svgs/delivery.svg', WRITTEN]])
    await expect(readRepositorySet('manypixels-birdview', async () => {})).rejects.toThrow(/not taken from/)

    const link = 'https://cdn.prod.website-files.com/team.svg'
    const told: string[] = []
    await readIllustrationFiles(
      [
        { set: 'undraw', source: 'svgs/delivery.svg', sha256: sha256(WRITTEN) },
        { set: 'manypixels-chromablue', source: link, sha256: sha256('<svg/>') },
      ],
      async ({ source }) => void told.push(source),
      {
        archive: tarArchive({ 'svgs/delivery.svg': SCENE, 'svgs/other.svg': SCENE }),
        link: async (url) => (url === link ? new TextEncoder().encode('<svg/>') : Promise.reject(new Error(url))),
      },
    )
    expect(told).toEqual(['svgs/delivery.svg', link])

    const readers = { archive: tarArchive({ 'svgs/delivery.svg': SCENE }), link: noLinks }
    await expect(
      readIllustrationFiles(
        [{ set: 'undraw', source: 'svgs/delivery.svg', sha256: sha256(SCENE) }],
        async () => {},
        readers,
      ),
    ).rejects.toThrow(/not the pinned/)
    await expect(
      readIllustrationFiles(
        [{ set: 'undraw', source: 'svgs/gone.svg', sha256: sha256(WRITTEN) }],
        async () => {},
        readers,
      ),
    ).rejects.toThrow(/lack svgs\/gone\.svg/)

    const fetched: string[] = []
    await expect(
      readIllustrationFiles(
        [{ set: 'manypixels-birdview', source: 'https://elsewhere.example/a.svg', sha256: '0' }],
        async () => {},
        { archive: tarArchive({}), link: async (url) => (fetched.push(url), new TextEncoder().encode('<svg/>')) },
      ),
    ).rejects.toThrow(/not a link to manypixels-birdview/)
    expect(fetched).toEqual([])
  })
})

describe('accent swapping and recolouring', () => {
  it('swaps accents case-insensitively with exact hex boundaries and rejects non-#rrggbb', () => {
    const text =
      '<svg><style>.a{fill:#68E1FD}</style><rect fill="#68e1fd"/><stop stop-color="#68e1fd"/>' +
      '<rect fill="#68e1fda"/><rect fill="#68e1fe"/></svg>'
    expect(swapAccent(text, '#68e1fd', '#E4572E')).toBe(
      '<svg><style>.a{fill:#e4572e}</style><rect fill="#e4572e"/><stop stop-color="#e4572e"/>' +
        '<rect fill="#68e1fda"/><rect fill="#68e1fe"/></svg>',
    )
    expect(() => swapAccent('', '#6c63ff', 'red')).toThrow()
    expect(paintsWith('<rect fill="#6C63FF"/>', '#6c63ff')).toBe(true)
    expect(paintsWith('<rect fill="#6c63ff80"/>', '#6c63ff')).toBe(false)
  })

  it('recolours multi-tone, black/currentColor, firstAs overrides and checks paintsWithAny', () => {
    const PLUMP =
      '<svg><style>.a{fill:#2859C5}</style><path fill="#2859c5"/><path fill="#8fbffa"/><stop stop-color="#2859c5"/>' +
      '<path fill="#ffffff"/><path fill="#2859c5aa"/><path id="#2859c5"/></svg>'
    expect(recolour(PLUMP, ['#2859c5', '#8fbffa'], '#e4572e')).toBe(
      '<svg><style>.a{fill:#e4572e}</style><path fill="#e4572e"/><path fill="#f3b3a0"/><stop stop-color="#e4572e"/>' +
        '<path fill="#ffffff"/><path fill="#2859c5aa"/><path id="#2859c5"/></svg>',
    )
    expect(
      recolour(
        '<svg><path fill="#000"/><path stroke="black"/><path fill="currentColor"/><path fill="#fff"/></svg>',
        ['#000', 'black', 'currentColor'],
        '#1a2b3c',
      ),
    ).toBe('<svg><path fill="#1a2b3c"/><path stroke="#1a2b3c"/><path fill="#1a2b3c"/><path fill="#fff"/></svg>')
    expect(recolour('<a fill="#000"/><a fill="black"/>', ['#000', 'black'], '#1a2b3c', '#010203')).toBe(
      '<a fill="#010203"/><a fill="#010203"/>',
    )
    expect(recolour('<a fill="#2859c5"/><a fill="#8fbffa"/>', ['#2859c5', '#8fbffa'], '#e4572e', '#010203')).toBe(
      '<a fill="#010203"/><a fill="#f3b3a0"/>',
    )
    expect(() => recolour(PLUMP, ['#2859c5'], 'red')).toThrow()
    expect(paintsWithAny(PLUMP, ['#8fbffa'])).toBe(true)
    expect(paintsWithAny('<path fill="#2859c5aa"/>', ['#2859c5'])).toBe(false)
    expect(paintsWithAny(PLUMP, [])).toBe(false)
  })
})

describe('SET_NOTICES', () => {
  const PACKAGE = join(import.meta.dirname, '..')
  const read = (...path: string[]) => readFileSync(join(PACKAGE, ...path), 'utf8').replaceAll(/\r\n/g, '\n')
  const icons = SET_NOTICES.slice(0, ICON_SET_IDS.length)
  const stickers = SET_NOTICES.slice(ICON_SET_IDS.length, ICON_SET_IDS.length + STICKER_SET_IDS.length)
  const illustrations = SET_NOTICES.slice(
    ICON_SET_IDS.length + STICKER_SET_IDS.length,
    ICON_SET_IDS.length + STICKER_SET_IDS.length + ILLUSTRATION_SET_IDS.length,
  )
  const artwork = SET_NOTICES.slice(ICON_SET_IDS.length + STICKER_SET_IDS.length + ILLUSTRATION_SET_IDS.length)

  it('lists all icon, sticker, illustration and artwork sets in order with pinned versions and licence texts', () => {
    expect(SET_NOTICES.map(({ title }) => title)).toEqual([
      'Tabler Icons',
      'Phosphor Icons',
      'Fluent Emoji',
      'Open Peeps',
      'Humaaans',
      'Open Doodles',
      'unDraw',
      'ManyPixels Chromablue',
      'ManyPixels Birdview',
      'Streamline Kameleon',
      'Streamline Plump',
      'Streamline Freehand',
      'Streamline Stickies',
      '3dicons',
      'Coolshapes',
      'dddoodle',
      'Kenney Particle Pack',
      'Kenney Smoke Particles',
      'Pattern Monster',
    ])

    const pins = (JSON.parse(read('package.json')) as { devDependencies: Record<string, string> }).devDependencies
    for (const [i, id] of ICON_SET_IDS.entries()) {
      const { npm } = ICON_SETS[id]
      const installed = JSON.parse(read('node_modules', npm, 'package.json')) as { version: string; license: string }
      expect(icons[i]).toMatchObject({ version: pins[npm], licence: installed.license })
      expect(installed.version).toBe(pins[npm])
      expect(icons[i]?.text).toBe(read('node_modules', npm, 'LICENSE'))
      expect(icons[i]?.text).toBe(read('sets', id, 'LICENSE'))
    }

    for (const [i, id] of STICKER_SET_IDS.entries()) {
      const set = STICKER_SETS[id]
      expect(stickers[i]).toMatchObject({ version: pinOf(set), licence: set.licence, homepage: set.homepage })
      expect(stickers[i]?.text).toBe(read('sets', id, 'LICENSE'))
      if (set.licence === 'CC0-1.0') {
        const [first, ...rest] = stickers[i]?.paragraphs ?? []
        expect(first).toBe(set.dedication)
        expect(rest.slice(0, 2)).toEqual(['Creative Commons Legal Code', 'CC0 1.0 Universal'])
        expect(rest.join(' ')).toContain('Affirmer hereby overtly, fully, permanently, irrevocably and unconditionally')
      }
    }
    expect(stickers[0]?.paragraphs.slice(0, 2)).toEqual(['MIT License', 'Copyright (c) Microsoft Corporation.'])

    for (const [i, id] of ILLUSTRATION_SET_IDS.entries()) {
      const set = ILLUSTRATION_SETS[id]
      expect(illustrations[i]).toMatchObject({ version: pinOf(set), licence: set.licence.name, homepage: set.homepage })
      expect(illustrations[i]?.paragraphs[0]).toContain(`read at ${set.licence.url} on `)
      expect(illustrations[i]?.paragraphs.join(' ')).toContain('can be used for free')
    }

    for (const [i, id] of ARTWORK_SET_IDS.entries()) {
      const set = ARTWORK_SETS[id]
      expect(artwork[i]).toMatchObject({ version: artworkPinOf(set), licence: set.licence.name, creator: set.creator })
      expect(artwork[i]?.paragraphs[0]).toContain(
        `by ${set.creator.name} (${set.creator.url}). Used under ${set.licence.name}`,
      )
      const text = artwork[i]?.paragraphs.join(' ') ?? ''
      if (set.licence.spdx === 'CC-BY-4.0')
        expect(text).toContain('Creative Commons Attribution 4.0 International Public License')
      if (set.licence.spdx === 'CC0-1.0') expect(text).toContain('CC0 1.0 Universal')
      if (set.licence.spdx === 'MIT') expect(text).toContain('Permission is hereby granted, free of charge')
    }

    for (const { text, paragraphs } of SET_NOTICES) {
      expect(paragraphs.length).toBeGreaterThanOrEqual(4)
      for (const paragraph of paragraphs) expect(paragraph).not.toMatch(/\n/)
      expect(paragraphs.join(' ').split(' ')).toEqual(text.split(/\s+/).filter(Boolean))
    }
  })
})
