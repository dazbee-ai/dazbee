// Consolidated Google Fonts import, match-copy, public serving, rate-limit, and brand font routes tests.
import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { fontFaces } from '@dazbee/db'
import { MATCH_COPY_VERSION } from '@dazbee/fonts'
import { matchCopy } from '@dazbee/fonts/match-copy'
import { emojiTestFont, variableTestFont } from '@dazbee/fonts/test-fonts'
import {
  brandCatalog,
  FontCatalogParts,
  FontFace,
  FontFamily,
  FontLink,
  FontUploadTicket,
  GOOGLE_MATCH_PATH,
  googleFacePaths,
  googleFontListPath,
} from '@dazbee/schema'

import { googleFontKey, googleMatchKey, googleSourceKey, previewKey } from '../storage-keys.ts'
import { app, brand, call, db, otherBrand, run, SHORT_ID, sibling, storage, workspace } from '../test-api.ts'
import { fakeGoogleFonts, fontFile, googleFamily, sha256 } from '../test-files.ts'
import { fontPreview, withoutSvgTable } from './font-file.ts'
import { fontFiles, lastGoogleFontList } from './fonts.ts'
import { copiedSources, facesWithoutMatchCopy, importGoogleFamily, makeMatchCopy } from './google.ts'
import { googleFontRoutes } from './routes.ts'

describe('fonts routes and Google import', { timeout: 60_000 }, () => {
  const regular = fontFile('NotoSans-Regular.ttf')
  const bold = fontFile('NotoSans-Bold.ttf')
  const google = googleFamily(`Test Sans ${run}`, [
    { file: 'TestSans-Regular.ttf', bytes: regular, weight: 400 },
    { file: 'TestSans-Bold.ttf', bytes: bold, weight: 700 },
  ])
  const cleanupFamilies = [google.family, 'Vary Sans']

  afterAll(async () => {
    await db.delete(fontFaces).where(inArray(fontFaces.family, cleanupFamilies))
  })

  async function upload(as: string, brandId: string, bytes: Uint8Array) {
    const ticket = FontUploadTicket.parse(
      (
        await call(as, 'POST', `/brands/${brandId}/fonts/uploads`, {
          sha256: sha256(bytes),
          byteSize: bytes.length,
          contentType: 'font/ttf',
        })
      ).json,
    )
    if (ticket.face) return { face: ticket.face, uploaded: false }
    expect(
      (await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })).status,
    ).toBe(200)
    const recorded = await call(as, 'POST', `/brands/${brandId}/fonts`, { sha256: sha256(bytes) })
    expect(recorded.status).toBe(201)
    return { face: FontFace.parse(recorded.json), uploaded: true }
  }

  async function catalogOf(as: string, brandId: string) {
    const answer = await call(as, 'GET', `/brands/${brandId}/fonts/catalog`)
    expect(answer.status).toBe(200)
    return FontCatalogParts.parse(answer.json)
  }

  async function googleFaceId(weight: number) {
    const [row] = await db
      .select({ id: fontFaces.id })
      .from(fontFaces)
      .where(and(eq(fontFaces.family, google.family), eq(fontFaces.weight, weight)))
    if (!row) throw new Error(`${google.family} ${weight} was not copied`)
    return row.id
  }

  const unsized = {
    ...storage,
    stream: async (key: string) => {
      const stored = await storage.stream(key)
      return stored && { ...stored, byteSize: null }
    },
  }

  it('imports a Google family idempotently with previews and match copies, lists it across brands, and filters by family', async () => {
    const fake = fakeGoogleFonts(google)
    expect(await importGoogleFamily(db, storage, google, { copied: new Map(), get: fake.get })).toMatchObject({
      copied: 2,
      upToDate: 0,
      failed: null,
    })
    fake.asked.length = 0
    expect(
      await importGoogleFamily(db, storage, google, { copied: await copiedSources(storage), get: fake.get }),
    ).toEqual({ copied: 0, bytes: 0, upToDate: 2, failed: null })
    expect(fake.asked).toEqual([])

    const catalog = FontFamily.array().parse((await call('b', 'GET', `/brands/${otherBrand.id}/fonts`)).json)
    expect(catalog.find((f) => f.family === google.family)).toMatchObject({
      source: 'google',
      category: 'sans-serif',
      faces: [
        { weight: 400, style: 'normal', source: 'google', byteSize: regular.length },
        { weight: 700, style: 'normal', source: 'google', byteSize: bold.length },
      ],
    })

    const query = new URLSearchParams([
      ['family', google.family],
      ['family', 'Not A Font'],
    ])
    const filtered = FontFamily.array().parse((await call('a', 'GET', `/brands/${brand.id}/fonts?${query}`)).json)
    expect(filtered.map((f) => f.family)).toEqual([google.family])
    const tooMany = new URLSearchParams(Array.from({ length: 101 }, (_, i): [string, string] => ['family', `F${i}`]))
    expect((await call('a', 'GET', `/brands/${brand.id}/fonts?${tooMany}`)).status).toBe(400)
  })

  it('handles Google import retries, checksum refusal, SVG-table stripping, commit replacement, and match copies', async () => {
    const oldBytes = new Uint8Array([...regular, ...new TextEncoder().encode(`upd-${run}`)])
    const before = googleFamily(`Updated Sans ${run}`, [{ file: 'U-Regular.ttf', bytes: oldBytes, weight: 400 }])
    cleanupFamilies.push(before.family)
    const copied = new Map<string, string>()
    await importGoogleFamily(db, storage, before, { copied, get: fakeGoogleFonts(before).get })
    expect(await storage.exists(googleMatchKey(sha256(oldBytes)))).toBe(true)

    // Backfill match copy check
    await storage.delete(googleMatchKey(sha256(oldBytes)))
    expect(await facesWithoutMatchCopy(db, storage)).toContain(sha256(oldBytes))
    expect(await makeMatchCopy(storage, sha256(oldBytes))).toMatchObject({ faceBytes: oldBytes.length, whole: false })
    expect(await makeMatchCopy(storage, sha256(new TextEncoder().encode(`missing-${run}`)))).toBeNull()

    // Commit replacement deletes old blobs
    const after = googleFamily(before.family, [{ file: 'U-Regular.ttf', bytes: bold, weight: 400 }])
    expect(await importGoogleFamily(db, storage, after, { copied, get: fakeGoogleFonts(after).get })).toMatchObject({
      copied: 1,
    })
    expect(await storage.exists(googleFontKey(sha256(oldBytes)))).toBe(false)
    expect(await storage.exists(previewKey(googleFontKey(sha256(oldBytes))))).toBe(false)
    expect(await storage.exists(googleMatchKey(sha256(oldBytes)))).toBe(false)
    expect(await storage.exists(googleSourceKey(before.faces[0]?.blob ?? '', sha256(oldBytes)))).toBe(false)

    // Checksum mismatch refused without recording
    const swapped = googleFamily(`Swapped Sans ${run}`, [{ file: 'S.ttf', bytes: regular, weight: 400 }])
    cleanupFamilies.push(swapped.family)
    const bad = await importGoogleFamily(db, storage, swapped, {
      copied: new Map(),
      get: (async () => new Response(bold.slice())) as typeof fetch,
    })
    expect(bad.failed).toMatch(/not google\/fonts' file/)

    // 503 halts after retries; emoji SVG table stripped on import
    const emoji = emojiTestFont()
    const kept = withoutSvgTable(emoji)
    const emojiFam = googleFamily(`Glyph Emoji ${run}`, [{ file: 'E.ttf', bytes: emoji, weight: 400 }])
    cleanupFamilies.push(emojiFam.family)
    const emojiDone = await importGoogleFamily(db, storage, emojiFam, {
      copied: new Map(),
      get: fakeGoogleFonts(emojiFam).get,
    })
    expect(emojiDone).toMatchObject({ copied: 1, bytes: kept.length })
    expect(await storage.get(googleFontKey(sha256(kept)))).toEqual(kept)
  })

  it('serves Google face files, previews, and match copies with immutable headers and closes HEAD streams', async () => {
    const id = await googleFaceId(400)
    const file = await app.request(`/fonts/google/faces/${id}.ttf`)
    expect(file.status).toBe(200)
    expect(Object.fromEntries(file.headers)).toMatchObject({
      'content-type': 'font/ttf',
      'content-length': String(regular.length),
      'cache-control': 'public, max-age=31536000, immutable',
      'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    })
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(regular)

    const preview = await app.request(`/fonts/google/faces/${id}.png`)
    expect(preview.status).toBe(200)
    expect(preview.headers.get('content-type')).toBe('image/png')

    const matchPath = googleFacePaths({ id, source: 'google' })?.match ?? ''
    const matchRes = await app.request(matchPath)
    expect(matchRes.status).toBe(200)
    expect(new Uint8Array(await matchRes.arrayBuffer())).toEqual(matchCopy(regular))
    const unsizedMatch = await googleFontRoutes({ db, storage: unsized }).request(matchPath)
    expect([unsizedMatch.status, unsizedMatch.headers.get('cache-control')]).toEqual([500, 'no-store'])

    const head = await app.request(`/fonts/google/faces/${id}.ttf`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
  })

  it('never serves brand uploads or malformed paths at public Google font endpoints and enforces per-IP/IPv6 rate limits', async () => {
    const { face } = await upload('b', otherBrand.id, regular)
    const google400 = await googleFaceId(400)
    const escaped = `%${google400.charCodeAt(0).toString(16)}${google400.slice(1)}`
    for (const path of [
      `/fonts/google/faces/${face.id}.ttf`,
      `/fonts/google/faces/${face.id}.png`,
      '/fonts/google/faces/nosuchface00.ttf',
      `/fonts/google/faces/${google400}.otf`,
      `/fonts/google/faces/${google400}.ttf?v=2`,
      `/fonts/google/faces/${escaped}.ttf`,
      `${GOOGLE_MATCH_PATH}${face.id}.ttf`,
      `/fonts/google/match/v${MATCH_COPY_VERSION + 1}/${google400}.ttf`,
    ]) {
      const refused = await app.request(path)
      expect({ path, status: refused.status }).toEqual({ path, status: 404 })
      expect(refused.headers.get('cache-control')).toBe('no-store')
    }

    const routes = googleFontRoutes({ db, storage, perAddressPerMinute: 1 })
    const ask = (address: string) =>
      routes.request(`/fonts/google/faces/${google400}.ttf`, { headers: { 'cf-connecting-ip': address } })
    expect((await ask('203.0.113.7')).status).toBe(200)
    const refused = await ask('203.0.113.7')
    expect([refused.status, refused.headers.get('cache-control')]).toEqual([429, 'no-store'])
    expect((await ask('203.0.113.8')).status).toBe(200)
    expect((await ask('2001:db8:1:2::1')).status).toBe(200)
    expect((await ask('2001:db8:1:2:ffff::9')).status).toBe(429)
    expect((await ask('2001:db8:1:3::1')).status).toBe(200)
  })

  it('uploads brand fonts with previews, isolates them per brand/workspace, and rejects non-fonts and WOFF2', async () => {
    const { face, uploaded } = await upload('a', brand.id, bold)
    expect(uploaded).toBe(true)
    expect(face.id).toMatch(SHORT_ID)
    expect(face).toMatchObject({ family: 'Noto Sans', weight: 700, style: 'normal', source: 'upload' })
    expect(await upload('a', brand.id, bold)).toEqual({ face, uploaded: false })

    const link = FontLink.parse((await call('a', 'GET', `/brands/${brand.id}/fonts/faces/${face.id}`)).json)
    expect(new Uint8Array(await (await fetch(link.url)).arrayBuffer())).toEqual(bold)
    expect(new Uint8Array(await (await fetch(link.previewUrl)).arrayBuffer())).toEqual(
      await fontPreview(bold, { family: 'Noto Sans', weight: 700, style: 'normal' }),
    )

    // Tenant & auth isolation
    expect((await call('a', 'GET', `/brands/${sibling.id}/fonts/faces/${face.id}`)).status).toBe(404)
    expect((await call('b', 'GET', `/brands/${brand.id}/fonts`)).status).toBe(404)
    expect((await call(null, 'GET', `/brands/${brand.id}/fonts`)).status).toBe(401)
    expect(
      await fontFiles(db, storage, workspace.id, sibling.id, [{ family: 'Noto Sans', weight: 400, style: 'normal' }]),
    ).toEqual([])

    // Invalid upload refusals
    const text = new TextEncoder().encode(`not a font ${run}`)
    const ticket = FontUploadTicket.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/fonts/uploads`, {
          sha256: sha256(text),
          byteSize: text.length,
          contentType: 'font/ttf',
        })
      ).json,
    )
    if (ticket.upload) await fetch(ticket.upload.url, { method: 'PUT', body: text, headers: ticket.upload.headers })
    expect((await call('a', 'POST', `/brands/${brand.id}/fonts`, { sha256: sha256(text) })).json).toEqual({
      error: 'The upload is not a TrueType or OpenType font',
    })
    expect((await call('a', 'POST', `/brands/${brand.id}/fonts`, { sha256: 'e'.repeat(64) })).status).toBe(400)
    expect(
      (
        await call('a', 'POST', `/brands/${brand.id}/fonts/uploads`, {
          sha256: 'a'.repeat(64),
          byteSize: 10,
          contentType: 'font/woff2',
        })
      ).status,
    ).toBe(400)
  })

  it('replaces static faces with a variable face in the same style without touching italic', async () => {
    const variable = variableTestFont()
    const staticBold = variableTestFont()
    const view = new DataView(staticBold.buffer)
    for (let i = 0; i < view.getUint16(4); i++) {
      const record = 12 + i * 16
      const tag = new TextDecoder().decode(staticBold.subarray(record, record + 4))
      if (tag === 'fvar') staticBold.set(new TextEncoder().encode('xvar'), record)
      if (tag === 'OS/2') view.setUint16(view.getUint32(record + 8) + 4, 700)
    }
    const italic = staticBold.slice()
    const italicView = new DataView(italic.buffer)
    for (let i = 0; i < italicView.getUint16(4); i++) {
      const record = 12 + i * 16
      if (new TextDecoder().decode(italic.subarray(record, record + 4)) === 'OS/2')
        italicView.setUint16(italicView.getUint32(record + 8) + 62, 0x1)
    }
    const facesOf = async (style: 'normal' | 'italic') =>
      FontFamily.array()
        .parse((await call('a', 'GET', `/brands/${brand.id}/fonts`)).json)
        .find((f) => f.family === 'Vary Sans')
        ?.faces.filter((f) => f.style === style)
        .map(({ weight, weights }) => ({ weight, weights }))

    await upload('a', brand.id, italic)
    await upload('a', brand.id, staticBold)
    expect(await facesOf('normal')).toEqual([{ weight: 700, weights: undefined }])
    await upload('a', brand.id, variable)
    expect(await facesOf('normal')).toEqual([{ weight: 400, weights: { min: 100, max: 900 } }])
    expect(await facesOf('italic')).toEqual([{ weight: 700, weights: undefined }])
  })

  it('serves the hashed immutable Google catalog list from memory without leaking brand uploads', async () => {
    await upload('a', brand.id, bold)
    const mine = await catalogOf('a', brand.id)
    const answer = await app.request(mine.google)
    expect(answer.status).toBe(200)
    const bytes = new Uint8Array(await answer.arrayBuffer())
    expect(mine.google).toBe(`/fonts/google/lists/${sha256(bytes).slice(0, 32)}.js`)
    const list = FontFamily.array().parse(JSON.parse(new TextDecoder().decode(bytes)))
    expect(list.every((f) => f.source === 'google' && f.faces.every((face) => face.source === 'google'))).toBe(true)
    const whole = FontFamily.array().parse((await call('a', 'GET', `/brands/${brand.id}/fonts`)).json)
    expect(brandCatalog(list, mine.uploads)).toEqual(whole)
    expect((await call('b', 'GET', `/brands/${brand.id}/fonts/catalog`)).status).toBe(404)
    expect((await call(null, 'GET', `/brands/${brand.id}/fonts/catalog`)).status).toBe(401)

    // Served from memory cache without hitting DB
    const last = await lastGoogleFontList()
    if (!last) throw new Error('no Google list built')
    let asked = 0
    const counted = new Proxy(db, {
      get: (target, key, receiver) => {
        if (key === 'select') asked += 1
        return Reflect.get(target, key, receiver) as unknown
      },
    })
    const routes = googleFontRoutes({ db: counted, storage })
    expect((await routes.request(googleFontListPath(last.hash))).status).toBe(200)
    expect(asked).toBe(0)
    const badList = await routes.request(`/fonts/google/lists/${'0'.repeat(32)}.js`)
    expect([badList.status, badList.headers.get('cache-control')]).toEqual([404, 'no-store'])
  })
})
