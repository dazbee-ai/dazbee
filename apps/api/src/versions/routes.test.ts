// Consolidated design version history routes and version thumbnail caching/isolation tests against Postgres.
import { describe, expect, it, vi } from 'vitest'

import { addVersion, designVersions, loadDesignRows } from '@dazbee/db'
import {
  type DesignInput,
  DesignSummary,
  type NewVersion,
  parseDesign,
  readImageHeader,
  SCHEMA_VERSION,
  VERSION_LIMITS,
  VersionSummary,
} from '@dazbee/schema'

import { app, authorization, brand, call, db, otherBrand, sibling, workspacePath } from '../test-api.ts'

const draws = vi.hoisted(() => ({ count: 0, wait: Promise.resolve() }))
vi.mock('../drawing/design-thumbnails.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../drawing/design-thumbnails.ts')>()
  return {
    ...real,
    drawCover: async (...args: Parameters<typeof real.drawCover>) => {
      draws.count++
      await draws.wait
      return real.drawCover(...args)
    },
  }
})

const content = (boxName = 'Box'): DesignInput => ({
  meta: { designId: 'ignored', name: 'ignored' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    sq: {
      pageId: 'p1',
      name: 'Square',
      width: 1080,
      height: 1920,
      x: 0,
      y: 0,
      fills: [{ type: 'solid', color: '#FF48B0FF' }],
      order: 'a0',
    },
  },
  nodes: {
    box: {
      type: 'graphic',
      parentId: 'sq',
      link: 'box',
      index: 'a0',
      name: boxName,
      props: { x: 10, y: 10, width: 100, height: 100, shape: { kind: 'rect' } },
    },
  },
})

const versions = (designId: string) => `/brands/${brand.id}/designs/${designId}/versions`

async function newDesign(name = 'Spring sale', boxName?: string) {
  const made = await call('a', 'POST', `/brands/${brand.id}/designs`, { name, content: content(boxName) })
  return DesignSummary.parse(made.json)
}

function parsed(input: DesignInput) {
  const result = parseDesign(input)
  if (!result.success) throw new Error(result.errors.join('\n'))
  return result.design
}

function auto(seq: number, records = parsed(content('Autosaved'))): NewVersion {
  return {
    kind: 'auto',
    name: '',
    description: '',
    savedBy: null,
    syncId: 'elsewhere',
    seq,
    schemaVersion: SCHEMA_VERSION,
    records,
    keep: null,
  }
}

const listOf = async (as: string, designId: string) =>
  VersionSummary.array().parse((await call(as, 'GET', versions(designId))).json)

async function picture(as: string, designId: string, versionId: string) {
  const path = `${workspacePath(as)}/brands/${brand.id}/designs/${designId}/versions/${versionId}/thumbnail`
  const response = await app.request(path, { headers: authorization(as) })
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    bytes: new Uint8Array(await response.arrayBuffer()),
  }
}

describe('design versions and thumbnails', { timeout: 30_000 }, () => {
  it('saves, lists, renames, deletes versions, skips unchanged autosave, and returns 409 when full', async () => {
    const design = await newDesign()
    const first = await call('a', 'POST', versions(design.id), { name: '' })
    expect(first.status).toBe(201)
    expect(VersionSummary.parse(first.json)).toMatchObject({ kind: 'named', name: 'Version 1', savedBy: 'Ann Archer' })

    const rows = await loadDesignRows(db, design.id)
    expect(await addVersion(db, design.id, { ...auto(rows?.saved.seq ?? -1), syncId: rows?.saved.syncId ?? '' })).toBe(
      'unchanged',
    )

    const added = await addVersion(db, design.id, auto(9))
    const autoId = typeof added === 'object' ? added.id : ''
    expect((await call('a', 'PATCH', `${versions(design.id)}/${autoId}`, { name: '   ' })).status).toBe(400)
    const renamed = await call('a', 'PATCH', `${versions(design.id)}/${autoId}`, {
      name: 'Good one',
      description: 'Why',
    })
    expect(VersionSummary.parse(renamed.json)).toMatchObject({ kind: 'named', name: 'Good one', description: 'Why' })
    expect((await call('a', 'DELETE', `${versions(design.id)}/${autoId}`)).status).toBe(204)
    expect((await call('a', 'DELETE', `${versions(design.id)}/${autoId}`)).status).toBe(404)

    // History full -> 409
    const fullDesign = await newDesign('Full')
    await db.insert(designVersions).values(
      Array.from({ length: VERSION_LIMITS.versions }, (_, n) => ({
        id: `${fullDesign.id}-${n}`,
        designId: fullDesign.id,
        kind: 'named' as const,
        name: `Named ${n}`,
        syncId: 'sync',
        seq: n,
        schemaVersion: SCHEMA_VERSION,
        state: new TextEncoder().encode('{}'),
      })),
    )
    expect((await call('a', 'POST', versions(fullDesign.id), { name: 'One more' })).status).toBe(409)
  })

  it('copies named, autosave (dropping invalid layers), and beforeAgent versions into new designs', async () => {
    const design = await newDesign('Spring sale', 'Then')
    const named = VersionSummary.parse((await call('a', 'POST', versions(design.id), { name: 'Sent' })).json)
    const records = parsed(content('Autosaved'))
    const broken = { ...records, nodes: { ...records.nodes, bad: { ...records.nodes.box, props: { x: 'left' } } } }
    const autoAdded = await addVersion(db, design.id, auto(4, broken as never))
    const autoId = typeof autoAdded === 'object' ? autoAdded.id : ''
    const agentAdded = await addVersion(db, design.id, { ...auto(5), kind: 'beforeAgent', name: 'Claude (agent)' })
    const agentId = typeof agentAdded === 'object' ? agentAdded.id : ''

    const fromNamed = DesignSummary.parse((await call('a', 'POST', `${versions(design.id)}/${named.id}/copy`, {})).json)
    const fromAuto = DesignSummary.parse((await call('a', 'POST', `${versions(design.id)}/${autoId}/copy`, {})).json)
    const fromAgent = DesignSummary.parse((await call('a', 'POST', `${versions(design.id)}/${agentId}/copy`, {})).json)
    expect(fromNamed.name).toBe('Spring sale (Sent)')
    expect(fromAuto.name).toBe('Spring sale (Autosave)')
    expect(fromAgent.name).toBe('Spring sale (Before Claude (agent))')
    const copied = (await loadDesignRows(db, fromAuto.id))?.saved.state
    expect(Object.keys(copied?.nodes ?? {})).toEqual(['box'])
    expect(await listOf('a', fromNamed.id)).toEqual([])
  })

  it('enforces Reviewer read-only (403) and cross-brand/workspace/design isolation (404) on every version route', async () => {
    const design = await newDesign()
    const id = VersionSummary.parse((await call('a', 'POST', versions(design.id), { name: 'Kept' })).json).id
    const other = await newDesign('Other')

    expect((await call('r', 'GET', versions(design.id))).status).toBe(200)
    for (const [method, path, body] of [
      ['POST', versions(design.id), { name: 'Mine' }],
      ['PATCH', `${versions(design.id)}/${id}`, { name: 'Mine' }],
      ['DELETE', `${versions(design.id)}/${id}`, undefined],
      ['POST', `${versions(design.id)}/${id}/copy`, {}],
    ] as const) {
      expect((await call('r', method, path, body)).status).toBe(403)
    }

    for (const [as, path] of [
      ['a', `/brands/${sibling.id}/designs/${design.id}/versions`],
      ['b', `/brands/${otherBrand.id}/designs/${design.id}/versions`],
    ] as const) {
      expect((await call(as, 'GET', path)).status).toBe(404)
      expect((await call(as, 'POST', path, { name: 'x' })).status).toBe(404)
      expect((await call(as, 'GET', `${path}/${id}/thumbnail`)).status).toBe(404)
    }
    expect((await call('a', 'PATCH', `${versions(other.id)}/${id}`, { name: 'x' })).status).toBe(404)
    expect((await call('a', 'DELETE', `${versions(other.id)}/${id}`)).status).toBe(404)
    expect((await call('a', 'GET', `${versions(other.id)}/${id}/thumbnail`)).status).toBe(404)
  })

  it('draws a version thumbnail once for concurrent requests (for Reviewer too), blocks cross-design leaks, and 404s frameless/deleted', async () => {
    const design = await newDesign('Thumb')
    const other = await newDesign('Other')
    const added = await addVersion(db, design.id, auto(1))
    const versionId = typeof added === 'object' ? added.id : ''
    const before = draws.count

    const [first, second] = await Promise.all([picture('a', design.id, versionId), picture('r', design.id, versionId)])
    expect([first.status, first.type, second.status]).toEqual([200, 'image/png', 200])
    expect(readImageHeader(first.bytes)).toEqual({ contentType: 'image/png', width: 180, height: 320 })
    expect(second.bytes).toEqual(first.bytes)
    expect(draws.count - before).toBe(1)
    expect((await picture('a', other.id, versionId)).status).toBe(404)

    const emptyAdded = await addVersion(db, design.id, auto(2, { ...parsed(content()), frames: {} }))
    const emptyId = typeof emptyAdded === 'object' ? emptyAdded.id : ''
    expect((await picture('a', design.id, emptyId)).status).toBe(404)
    await call('a', 'DELETE', `${versions(design.id)}/${versionId}`)
    expect((await picture('a', design.id, versionId)).status).toBe(404)
  })
})
