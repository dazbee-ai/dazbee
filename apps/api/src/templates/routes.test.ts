// Template routes against Postgres & S3: brand/workspace scope, fresh ids, cross-brand asset cloning, and validation.
import { describe, expect, it } from 'vitest'

import {
  AssetSummary,
  type Design,
  DesignSummary,
  parseDesign,
  readImageHeader,
  SignedLink,
  TemplateSummary,
} from '@dazbee/schema'

import { renderCover } from '../drawing/render.ts'
import { brand, call, db, otherBrand, run, SHORT_ID, sibling, storage, uploadImage, workspace } from '../test-api.ts'
import { png } from '../test-files.ts'
import { storedDesign } from '../workspace/designs.ts'

describe('templates (#54)', { timeout: 60_000 }, () => {
  const square = (assetId: string) => ({
    photo: {
      type: 'graphic',
      parentId: 'sq',
      link: 'photo',
      index: 'a0',
      name: 'Photo',
      props: {
        x: 20,
        y: 20,
        width: 200,
        height: 150,
        shape: { kind: 'rect' },
        fills: [{ type: 'image', assetId, fit: 'fill' }],
      },
    },
    words: {
      type: 'text',
      parentId: 'sq',
      link: 'words',
      index: 'a1',
      name: 'Words',
      props: {
        x: 20,
        y: 250,
        width: 360,
        height: 80,
        text: 'Fresh roast',
        style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#14213DFF' },
      },
    },
  })

  const content = (assetId: string) => {
    const layers = square(assetId)
    const background = [{ type: 'solid', color: '#FFF6E8FF' }]
    return {
      meta: { designId: 'any', name: 'Sale' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        sq: {
          pageId: 'p1',
          name: 'Square',
          width: 400,
          height: 400,
          x: 0,
          y: 0,
          fills: background,
          order: 'a0',
          sectionId: 's1',
          starred: true,
        },
        wide: { pageId: 'p1', name: 'Wide', width: 800, height: 400, x: 600, y: 0, fills: background, order: 'a1' },
      },
      nodes: {
        ...layers,
        ...Object.fromEntries(
          Object.entries(layers).map(([id, layer]) => [`wide-${id}`, { ...layer, parentId: 'wide', link: id }]),
        ),
      },
      sections: { s1: { pageId: 'p1', title: 'Ads', order: 'a0' } },
      connectors: { c1: { pageId: 'p1', from: 's1', to: 'wide', order: 'a0' } },
    }
  }

  const designOf = async (designId: string) => {
    const design = await storedDesign(db, designId)
    if (!design) throw new Error('no stored design')
    return design
  }

  const ids = (d: Design) => [
    ...Object.keys(d.pages),
    ...Object.keys(d.frames),
    ...Object.keys(d.nodes),
    ...Object.values(d.nodes).map((node) => node.link),
  ]

  it('saves a brand template with thumbnail and starts a design with fresh ids, links, sections/connectors, and matching pixels', async () => {
    const photo = (await uploadImage('a', brand.id, png(64, 48, `${run}-template`))).asset
    const saved = await call('a', 'POST', `/brands/${brand.id}/templates`, {
      name: 'Sale square',
      scope: 'brand',
      content: content(photo.id),
    })
    expect(saved.status).toBe(201)
    const template = TemplateSummary.parse(saved.json)
    expect(template.id).toMatch(SHORT_ID)
    const link = SignedLink.parse(
      (await call('a', 'GET', `/brands/${brand.id}/templates/${template.id}/thumbnail`)).json,
    )
    expect(readImageHeader(new Uint8Array(await (await fetch(link.url)).arrayBuffer()))).toEqual({
      contentType: 'image/png',
      width: 320,
      height: 320,
    })

    const started = await call('a', 'POST', `/brands/${brand.id}/templates/${template.id}/designs`, {})
    expect(started.status).toBe(201)
    const copy = await designOf(DesignSummary.parse(started.json).id)
    const original = parseDesign(content(photo.id))
    if (!original.success) throw new Error(original.errors.join('\n'))
    expect(ids(copy).filter((id) => ids(original.design).includes(id))).toEqual([])
    expect(new Set(Object.values(copy.nodes).map((node) => node.link)).size).toBe(2)
    expect(Object.keys(copy.sections)).toHaveLength(1)
    expect(Object.keys(copy.connectors)).toHaveLength(1)
    const [a, b] = await Promise.all([
      renderCover(db, storage, workspace.id, brand.id, original.design),
      renderCover(db, storage, workspace.id, brand.id, copy),
    ])
    expect(Buffer.from(b.pixels).equals(Buffer.from(a.pixels))).toBe(true)

    // Rename & delete with cross-brand 404
    expect((await call('a', 'PATCH', `/brands/${sibling.id}/templates/${template.id}`, { name: 'No' })).status).toBe(
      404,
    )
    expect((await call('a', 'PATCH', `/brands/${brand.id}/templates/${template.id}`, { name: 'Renamed' })).status).toBe(
      200,
    )
    expect((await call('a', 'DELETE', `/brands/${sibling.id}/templates/${template.id}`)).status).toBe(404)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/templates/${template.id}`)).status).toBe(204)
  })

  it('scopes workspace vs brand templates and clones workspace-template assets into target brands', async () => {
    const photo = (await uploadImage('a', brand.id, png(64, 48, `${run}-crossing`))).asset
    const mine = TemplateSummary.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/templates`, {
          name: 'Mine',
          scope: 'brand',
          content: content(photo.id),
        })
      ).json,
    )
    const shared = TemplateSummary.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/templates`, {
          name: 'Agency',
          scope: 'workspace',
          content: content(photo.id),
        })
      ).json,
    )

    const siblingListed = TemplateSummary.array()
      .parse((await call('a', 'GET', `/brands/${sibling.id}/templates`)).json)
      .map((t) => t.id)
    expect(siblingListed).toContain(shared.id)
    expect(siblingListed).not.toContain(mine.id)
    expect((await call('a', 'POST', `/brands/${sibling.id}/templates/${mine.id}/designs`, {})).status).toBe(404)
    expect((await call('b', 'POST', `/brands/${otherBrand.id}/templates/${shared.id}/designs`, {})).status).toBe(404)

    const design = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/templates/${shared.id}/designs`, { name: 'For A2' })).json,
    )
    const copy = await designOf(design.id)
    expect(JSON.stringify(copy)).not.toContain(photo.id)
    const cloned = AssetSummary.array()
      .parse((await call('a', 'GET', `/brands/${sibling.id}/assets`)).json)
      .find((x) => x.sha256 === photo.sha256)
    expect(cloned?.id).toMatch(SHORT_ID)
    expect(JSON.stringify(copy)).toContain(cloned?.id)
  })

  it('refuses cross-brand assets, invalid designs, frameless designs, and blank names', async () => {
    const theirs = (await uploadImage('a', sibling.id, png(8, 8, `${run}-not-mine`))).asset
    expect(
      (
        await call('a', 'POST', `/brands/${brand.id}/templates`, {
          name: 'Bad',
          scope: 'brand',
          content: content(theirs.id),
        })
      ).json,
    ).toEqual({ error: `The design is not valid: the asset "${theirs.id}" is not an asset of this brand` })
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/templates`, { name: 'Bad', scope: 'brand', content: { meta: {} } }))
        .status,
    ).toBe(400)
    expect(
      (
        await call('a', 'POST', `/brands/${brand.id}/templates`, {
          name: 'Empty',
          scope: 'brand',
          content: {
            meta: { designId: 'any', name: 'Empty' },
            pages: { p1: { name: 'P', order: 'a0' } },
            frames: {},
            nodes: {},
          },
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await call('a', 'POST', `/brands/${brand.id}/templates`, {
          name: '',
          scope: 'brand',
          content: content(theirs.id),
        })
      ).status,
    ).toBe(400)
  })
})
