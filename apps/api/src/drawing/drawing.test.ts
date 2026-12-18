// Consolidated drawing, cover/thumbnail, draft-picture, and brand-resource rendering tests against Postgres & S3.
import { describe, expect, it } from 'vitest'

import { brands, newId } from '@dazbee/db'
import {
  briefDesignOf,
  DesignCover,
  DesignSummary,
  DesignThumbnail,
  parseDesign,
  planRound,
  readImageHeader,
} from '@dazbee/schema'

import {
  addPicture,
  addTeam,
  ask,
  keyOf,
  madePicture,
  makeCall,
  seedDesignRound,
  type Team,
} from '../ai/test-ai-api.ts'
import { replaceFace } from '../fonts/fonts.ts'
import { uploadedFontKey } from '../storage-keys.ts'
import { brand, call, db, run, sibling, storage, uploadImage, workspace } from '../test-api.ts'
import { fontFile, png, sha256 } from '../test-files.ts'
import { appendAccepted } from '../workspace/test-journal.ts'
import { drawCover } from './design-thumbnails.ts'
import { brandResourcesFor, renderCover } from './render.ts'
import { uploadHugeFamily } from './test-huge-family.ts'

const story = (color: string) => ({
  meta: { designId: 'ignored', name: 'Story' },
  pages: { p1: { name: 'Empty', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
  frames: {
    sq: {
      pageId: 'p2',
      name: 'Square',
      width: 1080,
      height: 1080,
      x: 1280,
      y: 0,
      fills: [{ type: 'solid', color }],
      order: 'a1',
    },
    st: {
      pageId: 'p2',
      name: 'Story',
      width: 1080,
      height: 1920,
      x: 0,
      y: 0,
      fills: [{ type: 'solid', color }],
      order: 'a0',
    },
  },
  nodes: {},
})

function logoDesign(assetId: string) {
  const parsed = parseDesign({
    meta: { designId: 'd', name: 'Logo' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 100, height: 100, x: 0, y: 0, order: 'a0' } },
    nodes: {
      logo: {
        type: 'graphic',
        parentId: 'sq',
        link: 'logo',
        index: 'a0',
        name: 'Logo',
        role: 'logo',
        bindings: { image: 'brand:logo' },
        props: {
          x: 0,
          y: 0,
          width: 40,
          height: 40,
          shape: { kind: 'rect' },
          fills: [{ type: 'image', assetId, fit: 'fit' }],
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

function wordsIn(family: string) {
  const parsed = parseDesign({
    meta: { designId: 'd', name: 'Words' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 300, height: 80, x: 0, y: 0, order: 'a0' } },
    nodes: {
      t: {
        type: 'text',
        parentId: 'sq',
        link: 't',
        index: 'a0',
        name: 'Words',
        props: {
          x: 10,
          y: 10,
          width: 280,
          height: 60,
          text: 'Big sale',
          style: { fontFamily: family, fontSize: 40, color: '#000000FF' },
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

async function briefed(team: Team) {
  let made = 0
  const plan = planRound(() => `f${++made}-${team.design}`)
  const content = briefDesignOf(
    { designId: 'ignored', name: 'Coffee' },
    { ...plan, words: 'Harbour Coffee', size: { width: 1080, height: 1080 }, draftName: (n) => `Draft ${n + 1}` },
  )
  const { json } = await ask(team, team.editor, 'POST', '/designs', { name: 'Coffee', content })
  const design = DesignSummary.parse(json).id
  const { job } = await seedDesignRound(team, { designId: design, sectionId: plan.sectionId, frames: plan.frames })
  return { design, frames: plan.frames.map((frame) => frame.frameId), job }
}

async function storedPicture(team: Team, seed: string): Promise<string> {
  const id = await addPicture(team)
  await storage.put(await keyOf(team, id), png(64, 64, seed), 'image/png')
  return id
}

describe('design thumbnails and cover', { timeout: 30_000 }, () => {
  const keyOfUrl = (url: string) => new URL(url).pathname

  it('draws the cover frame <=640px once per version and invalidates on unfolded journal edits', async () => {
    const { json } = await call('a', 'POST', `/brands/${brand.id}/designs`, {
      name: 'Story',
      content: story('#FF48B0FF'),
    })
    const design = DesignSummary.parse(json)
    const first = DesignThumbnail.parse(
      (await call('a', 'GET', `/brands/${brand.id}/designs/${design.id}/thumbnail`)).json,
    )
    expect([first.width, first.height]).toEqual([1080, 1920])
    expect((await call('a', 'GET', `/brands/${brand.id}/designs/${design.id}/cover`)).json).toEqual({
      width: 1080,
      height: 1920,
    })
    const bytes = new Uint8Array(await (await fetch(first.url)).arrayBuffer())
    expect(readImageHeader(bytes)).toEqual({ contentType: 'image/png', width: 360, height: 640 })
    const again = DesignThumbnail.parse(
      (await call('a', 'GET', `/brands/${brand.id}/designs/${design.id}/thumbnail`)).json,
    )
    expect(keyOfUrl(again.url)).toBe(keyOfUrl(first.url))

    await appendAccepted(db, design.id, [
      { op: 'set', value: { part: 'frame', id: 'st', key: 'fills' }, to: [{ type: 'solid', color: '#3D6BFFFF' }] },
    ])
    const changed = DesignThumbnail.parse(
      (await call('a', 'GET', `/brands/${brand.id}/designs/${design.id}/thumbnail`)).json,
    )
    expect(keyOfUrl(changed.url)).not.toBe(keyOfUrl(first.url))
  })

  it('transfers font bytes to the drawing thread, isolates thumbnails by brand/workspace, and 404s frameless designs', async () => {
    const parsed = parseDesign(story('#FF48B0FF'))
    if (!parsed.success) throw new Error('the story fixture is a design')
    const font = { family: 'Noto Sans', bytes: fontFile('NotoSans-Regular.ttf') }
    const out = await drawCover(parsed.design, { frameId: 'st', width: 1080, height: 1920 }, 64, {
      fonts: [font],
      fallbackFamilies: [],
      images: {},
    })
    expect(readImageHeader(out)).toMatchObject({ contentType: 'image/png', height: 64 })
    expect(font.bytes.byteLength).toBe(0)

    const mine = DesignSummary.parse((await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Mine' })).json)
    expect((await call('a', 'GET', `/brands/${sibling.id}/designs/${mine.id}/thumbnail`)).status).toBe(404)
    expect((await call('b', 'GET', `/brands/${brand.id}/designs/${mine.id}/thumbnail`)).status).toBe(404)

    const empty = DesignSummary.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/designs`, {
          name: 'Empty',
          content: {
            meta: { designId: 'ignored', name: 'Empty' },
            pages: { p1: { name: 'Page 1', order: 'a0' } },
            frames: {},
            nodes: {},
          },
        })
      ).json,
    )
    expect((await call('a', 'GET', `/brands/${brand.id}/designs/${empty.id}/thumbnail`)).status).toBe(404)
    expect((await call('a', 'GET', `/brands/${brand.id}/designs/${empty.id}/cover`)).status).toBe(404)
  })
})

describe('brandResourcesFor and renderCover', { timeout: 30_000 }, () => {
  const EMPTY_KIT = { colors: [], fonts: [], voice: '' }
  const SVG = new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><!-- ${run} --><rect width="10" height="10"/></svg>`,
  )

  it('substitutes raster kit logos for bound images and keeps design picture when kit logo is SVG', async () => {
    const { asset: stored } = await uploadImage('a', brand.id, png(12, 12, `${run}-stored`))
    const { asset: logo } = await uploadImage('a', brand.id, png(16, 8, `${run}-kit-logo`))
    await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...EMPTY_KIT, logoAssetId: logo.id })
    const raster = await brandResourcesFor(db, storage, workspace.id, brand.id, logoDesign(stored.id))
    expect(raster.variables).toEqual({ 'brand:logo': logo.id })
    expect(Object.keys(raster.images)).toEqual([logo.id])

    const { asset: stored2 } = await uploadImage('a', sibling.id, png(12, 12, `${run}-stored-svg`))
    const { asset: svgLogo } = await uploadImage('a', sibling.id, SVG, 'Logo', 'image/svg+xml')
    await call('a', 'PUT', `/brands/${sibling.id}/kit`, { ...EMPTY_KIT, logoAssetId: svgLogo.id })
    const svgRes = await brandResourcesFor(db, storage, workspace.id, sibling.id, logoDesign(stored2.id))
    expect(svgRes.variables).toEqual({})
    expect(Object.keys(svgRes.images)).toEqual([stored2.id])
  })

  it('reads only the font faces used by design texts and prefers brand uploads over shipped fonts', async () => {
    const family = `Faces ${run}`
    const keys = await uploadHugeFamily(storage, workspace.id, brand.id, family, 0)
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'Faces' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { sq: { pageId: 'p1', name: 'Square', width: 100, height: 100, x: 0, y: 0, order: 'a0' } },
      nodes: {
        t: {
          type: 'text',
          parentId: 'sq',
          link: 't',
          index: 'a0',
          name: 'Words',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 40,
            text: 'Big sale',
            style: { fontFamily: family, fontSize: 20, color: '#000000FF' },
            runs: [{ start: 0, end: 3, style: { fontWeight: 700 } }],
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const resources = await brandResourcesFor(db, storage, workspace.id, brand.id, parsed.design)
    expect(resources.fonts.map((font) => uploadedFontKey(workspace.id, sha256(font.bytes)))).toEqual([
      keys.get('400 normal'),
      keys.get('700 normal'),
    ])

    const addBrand = async () => {
      const added = { id: `brand-fonts-${newId()}`, workspaceId: workspace.id, name: 'Brand Fonts' }
      await db.insert(brands).values(added)
      return added
    }
    const uploadAs = async (brandId: string, name: string, bytes: Uint8Array) => {
      const hash = sha256(bytes)
      await storage.put(uploadedFontKey(workspace.id, hash), bytes, 'font/ttf')
      await replaceFace(db, {
        id: newId(),
        workspaceId: workspace.id,
        brandId,
        source: 'upload',
        family: name,
        weight: 400,
        weightMin: null,
        weightMax: null,
        style: 'normal',
        category: null,
        sha256: hash,
        byteSize: bytes.length,
      })
    }
    const [own, other] = await Promise.all([addBrand(), addBrand()])
    const upload = fontFile('NotoSans-Bold.ttf')
    await uploadAs(own.id, 'Noto Naskh Arabic', upload)
    await uploadAs(other.id, `Own Sans ${run}`, upload)
    const drawn = async (brandId: string, name: string) =>
      Buffer.from((await renderCover(db, storage, workspace.id, brandId, wordsIn(name))).pixels)
    const uploaded = await drawn(own.id, 'Noto Naskh Arabic')
    expect(uploaded.equals(await drawn(other.id, `Own Sans ${run}`))).toBe(true)
    expect(uploaded.equals(await drawn(other.id, 'Noto Naskh Arabic'))).toBe(false)
  })
})

describe('design draft picture before tab write', { timeout: 30_000 }, () => {
  const coverOf = async (team: Team, design: string) =>
    DesignCover.parse((await ask(team, team.editor, 'GET', `/designs/${design}/cover`)).json)
  const pictureOf = async (team: Team, design: string) => {
    const link = DesignThumbnail.parse((await ask(team, team.editor, 'GET', `/designs/${design}/thumbnail`)).json)
    return { key: new URL(link.url).pathname, bytes: new Uint8Array(await (await fetch(link.url)).arrayBuffer()) }
  }

  it('serves the cover draft picture until a tab marks it written, falling back to earliest draft and skipping non-AI covers', async () => {
    const team = await addTeam()
    const { design, frames, job } = await briefed(team)
    expect(await coverOf(team, design)).toEqual({ width: 1080, height: 1080 })
    const waiting = await pictureOf(team, design)

    // Out-of-order arrival: second draft shows until first arrives
    const second = await storedPicture(team, 'draft-2')
    await makeCall(job, 2, { output: madePicture(team, second) })
    expect((await coverOf(team, design)).draftAssetId).toBe(second)

    const first = await storedPicture(team, 'draft-1')
    await makeCall(job, 1, { output: madePicture(team, first) })
    expect(await coverOf(team, design)).toEqual({ width: 1080, height: 1080, draftAssetId: first })
    const shown = await pictureOf(team, design)
    expect(shown.key).not.toBe(waiting.key)
    expect(readImageHeader(shown.bytes)).toEqual({ contentType: 'image/png', width: 640, height: 640 })
    expect((await pictureOf(team, design)).key).toBe(shown.key)

    const written = await ask(team, team.editor, 'POST', `/designs/${design}/ai/frames/${frames[0]}/written`, {
      jobId: job,
      callIndex: 1,
    })
    expect(written.status).toBe(204)
    expect(await coverOf(team, design)).toEqual({ width: 1080, height: 1080 })
    expect((await pictureOf(team, design)).key).toBe(waiting.key)

    // Non-AI cover frame ignores drafts
    const nonAi = await addTeam()
    const seeded = await seedDesignRound(nonAi)
    await makeCall(seeded.job, 1, { output: madePicture(nonAi, await storedPicture(nonAi, 'draft-nonai')) })
    expect((await coverOf(nonAi, nonAi.design)).draftAssetId).toBeUndefined()
  })
})
