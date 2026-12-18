// Consolidated matcher file storage & public serving route tests against S3 storage.
import { describe, expect, it } from 'vitest'

import type { ReleaseFile } from '@dazbee/matchers/release-files'
import type { Storage } from '@dazbee/storage'

import { matcherFileKey } from '../storage-keys.ts'
import { app, run, storage } from '../test-api.ts'
import { sha256 } from '../test-files.ts'
import { storeMatcherFiles } from './matcher-files.ts'
import { matcherFileRoutes } from './routes.ts'

const bytes = new TextEncoder().encode(`a stand-in matcher file ${run}`)
const sha = sha256(bytes)
const unlisted = new TextEncoder().encode(`a matcher file no release lists ${run}`)
const listed = new Map([[sha, bytes.length]])
await storage.put(matcherFileKey(sha), bytes, 'application/octet-stream')
await storage.put(matcherFileKey(sha256(unlisted)), unlisted, 'application/octet-stream')

const KEPT_FOR_GOOD = {
  'content-type': 'application/octet-stream',
  'content-length': String(bytes.length),
  'cache-control': 'public, max-age=31536000, immutable',
  'cross-origin-resource-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
}

function storageOf(body: Uint8Array, byteSize: number | null = body.length): Storage {
  return { stream: async () => ({ body: new Blob([body]).stream(), byteSize }) } as unknown as Storage
}

describe('matchers', () => {
  it('stores missing release files with SHA-256 verification and skips existing ones', async () => {
    const mk = (mark: string): ReleaseFile & { bytes: Uint8Array } => {
      const b = new TextEncoder().encode(`matcher file ${mark} ${run}`)
      return { name: `text-${mark}.bin`, sha256: sha256(b), size: b.length, bytes: b }
    }
    const files = [mk('a'), mk('b')]
    const asked: string[] = []
    const download = async ({ name }: ReleaseFile) => {
      asked.push(name)
      return files.find((each) => each.name === name)?.bytes ?? new Uint8Array()
    }
    expect(await storeMatcherFiles(storage, files, download)).toEqual({ stored: 2, already: 0 })
    expect(await storeMatcherFiles(storage, files, download)).toEqual({ stored: 0, already: 2 })
    expect(asked).toEqual(['text-a.bin', 'text-b.bin'])

    const wanted = mk('c')
    await expect(storeMatcherFiles(storage, [wanted], async () => mk('d').bytes)).rejects.toThrow(
      /^text-c\.bin as downloaded from the release matchers-\w+ is not the file release\.json lists$/,
    )
    expect(await storage.exists(matcherFileKey(wanted.sha256))).toBe(false)
  })

  it('serves listed files with immutable headers (GET/HEAD) and is mounted on the API', async () => {
    const file = await matcherFileRoutes({ storage, listed }).request(`/matchers/${sha}.bin`)
    expect(file.status).toBe(200)
    expect(Object.fromEntries(file.headers)).toMatchObject(KEPT_FOR_GOOD)
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes)

    const unsized = await matcherFileRoutes({ storage: storageOf(bytes, null), listed }).request(`/matchers/${sha}.bin`)
    expect(unsized.headers.get('content-length')).toBe(String(bytes.length))

    const head = await matcherFileRoutes({ storage, listed }).request(`/matchers/${sha}.bin`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    const mounted = await app.request(`/matchers/${'0'.repeat(64)}.bin`)
    expect(mounted.status).toBe(404)
    expect(mounted.headers.get('cache-control')).toBe('no-store')
  })

  it('rejects unlisted/malformed paths (404 no-store) and size-mismatch/storage failures (500 no-store)', async () => {
    const routes = matcherFileRoutes({ storage, listed })
    for (const path of [
      `/matchers/${sha256(unlisted)}.bin`,
      `/matchers/${sha}.onnx`,
      `/matchers/${sha.toUpperCase()}.bin`,
      `/matchers/${sha}.bin?v=2`,
      `/matchers//${sha}.bin`,
      `/matchers/${sha}.bin%00`,
      '/matchers/',
    ]) {
      const refused = await routes.request(path)
      expect({ path, status: refused.status }).toEqual({ path, status: 404 })
      expect(refused.headers.get('cache-control')).toBe('no-store')
    }

    const missing = sha256(new TextEncoder().encode(`not stored ${run}`))
    const notYet = await matcherFileRoutes({ storage, listed: new Map([[missing, 10]]) }).request(
      `/matchers/${missing}.bin`,
    )
    expect([notYet.status, notYet.headers.get('cache-control')]).toEqual([404, 'no-store'])

    const short = await matcherFileRoutes({ storage: storageOf(bytes.subarray(1)), listed }).request(
      `/matchers/${sha}.bin`,
    )
    expect([short.status, short.headers.get('cache-control')]).toEqual([500, 'no-store'])

    const broken = { stream: () => Promise.reject(new Error('storage is down')) } as unknown as Storage
    const failed = await matcherFileRoutes({ storage: broken, listed }).request(`/matchers/${sha}.bin`)
    expect([failed.status, failed.headers.get('cache-control')]).toEqual([500, 'no-store'])
  })

  it('rate-limits at 600 requests/min per IPv4 and per IPv6 /64', async () => {
    const routes = matcherFileRoutes({ storage: storageOf(bytes), listed })
    const ask = (address: string) =>
      routes.request(`/matchers/${sha}.bin`, { headers: { 'cf-connecting-ip': address } })
    for (let i = 0; i < 600; i++) expect((await ask('203.0.113.7')).status).toBe(200)
    const refused = await ask('203.0.113.7')
    expect([refused.status, refused.headers.get('cache-control')]).toEqual([429, 'no-store'])
    expect((await ask('203.0.113.8')).status).toBe(200)
    for (let i = 0; i < 600; i++) await ask(`2001:db8:1:2::${i.toString(16)}`)
    expect((await ask('2001:db8:1:2:ffff::9')).status).toBe(429)
  })
})
