import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { download, isTimeout, readCapped } from './download.ts'
import { main, parseFigmaLink, record, redact } from './record.ts'

interface Seen {
  url: string
  headers: IncomingHttpHeaders
}

type Route = (url: URL) => { status: number; body: string | Uint8Array; headers?: Record<string, string> }

const TOKEN = 'figd_test-token-that-must-not-leak'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6])
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
const REF_A = 'a'.repeat(40)
const REF_B = 'b'.repeat(40)
const REF_C = 'c'.repeat(40)

/** Shared reusable HTTP servers so tests don't pay TCP bind/teardown cost per test case. */
let apiServer: Server
let cdnServer: Server
let apiBase = ''
let cdnBase = ''
let cdnHost = ''
let apiSeen: Seen[] = []
let cdnSeen: Seen[] = []
let apiOverrides: Partial<Record<'file' | 'images' | 'render', Route>> = {}
let rootDir = ''
let runIndex = 0

const figmaFile = () => ({
  name: 'Recipe',
  editorType: 'figma',
  thumbnailUrl: `${cdnBase}/thumbnail`,
  document: {
    id: '0:0',
    type: 'DOCUMENT',
    children: [
      {
        id: '0:1',
        type: 'CANVAS',
        name: 'Risks',
        children: [
          { id: '1:2', type: 'FRAME', name: 'Angular', children: [] },
          { id: '1:3', type: 'FRAME', name: 'Hidden', visible: false, children: [] },
          {
            id: '1:4',
            type: 'SECTION',
            name: 'Section',
            children: [{ id: '1:5', type: 'COMPONENT', name: 'Card', children: [] }],
          },
          { id: '1:6', type: 'RECTANGLE', name: 'Loose', children: [] },
        ],
      },
    ],
  },
})

const run = (out: string, nodeId?: string) =>
  record({
    apiBase,
    token: TOKEN,
    key: 'KEY123',
    ...(nodeId ? { nodeId } : {}),
    outDir: out,
    allowHttp: true,
  })

const nextOut = () => join(rootDir, `run-${++runIndex}`)

const allText = (root: string): string =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => readFileSync(join(e.parentPath, e.name), 'latin1'))
    .join('\n')

beforeAll(async () => {
  rootDir = mkdtempSync(join(tmpdir(), 'figma-record-suite-'))

  cdnServer = createServer((req, res) => {
    cdnSeen.push({ url: req.url ?? '', headers: req.headers })
    const hops = /^\/hop\/(\d+)$/.exec(req.url ?? '')
    if (hops) {
      const left = Number(hops[1])
      res.writeHead(302, { location: left === 0 ? '/img/a' : `/hop/${left - 1}` }).end()
      return
    }
    if (req.url === '/to-file') {
      res.writeHead(302, { location: 'file:///etc/hosts' }).end()
      return
    }
    const routes: Record<string, Uint8Array> = {
      '/img/a': PNG,
      '/img/b': JPEG,
      '/gif': GIF,
      '/webp': WEBP,
      '/text': new TextEncoder().encode('<html>not an image</html>'),
      '/big': new Uint8Array(5000).fill(0x89),
    }
    if (req.url?.startsWith('/render/')) {
      res.writeHead(200).end(PNG)
      return
    }
    const body = routes[req.url ?? '']
    if (body) res.writeHead(200).end(body)
    else if (req.url === '/nothing') res.writeHead(403).end()
    else res.writeHead(404).end('gone')
  })

  apiServer = createServer((req, res) => {
    apiSeen.push({ url: req.url ?? '', headers: req.headers })
    const url = new URL(req.url ?? '/', 'http://stub')
    let answer: { status: number; body: string | Uint8Array; headers?: Record<string, string> } = {
      status: 404,
      body: '',
    }
    if (/^\/v1\/files\/[^/]+$/.test(url.pathname))
      answer = apiOverrides.file?.(url) ?? { status: 200, body: JSON.stringify(figmaFile()) }
    else if (/^\/v1\/files\/[^/]+\/images$/.test(url.pathname))
      answer = apiOverrides.images?.(url) ?? {
        status: 200,
        body: JSON.stringify({
          error: false,
          status: 200,
          meta: {
            images: {
              [REF_A]: `${cdnBase}/img/a`,
              [REF_B]: `${cdnBase}/img/b`,
              [REF_C]: `${cdnBase}/missing`,
              '../escape': `${cdnBase}/img/a`,
              ['__proto__']: `${cdnBase}/img/a`,
            },
          },
        }),
      }
    else if (/^\/v1\/images\/[^/]+$/.test(url.pathname))
      answer = apiOverrides.render?.(url) ?? {
        status: 200,
        body: JSON.stringify({
          err: null,
          images: { '1:2': `${cdnBase}/render/1-2`, '1:5': `${cdnBase}/render/1-5` },
        }),
      }
    res.writeHead(answer.status, answer.headers ?? {})
    res.end(answer.body)
  })

  await Promise.all([
    new Promise<void>((done) => cdnServer.listen(0, '127.0.0.1', done)),
    new Promise<void>((done) => apiServer.listen(0, '127.0.0.1', done)),
  ])
  const cdnPort = (cdnServer.address() as AddressInfo).port
  const apiPort = (apiServer.address() as AddressInfo).port
  cdnHost = `127.0.0.1:${cdnPort}`
  cdnBase = `http://${cdnHost}`
  apiBase = `http://127.0.0.1:${apiPort}`
})

beforeEach(() => {
  apiSeen = []
  cdnSeen = []
  apiOverrides = {}
})

afterAll(async () => {
  await Promise.all([
    new Promise<void>((done) => cdnServer.close(() => done())),
    new Promise<void>((done) => apiServer.close(() => done())),
  ])
  rmSync(rootDir, { recursive: true, force: true })
})

describe('download, readCapped and isTimeout', () => {
  it('sniffs image extensions, rejects invalid/oversized/non-https responses, checks redirects, and sends no credentials', async () => {
    expect(await download(`${cdnBase}/img/a`, 100, true)).toMatchObject({ extension: 'png' })
    expect(await download(`${cdnBase}/gif`, 100, true)).toMatchObject({ extension: 'gif' })
    expect(await download(`${cdnBase}/webp`, 100, true)).toMatchObject({ extension: 'webp' })
    const headers = cdnSeen.at(-1)?.headers ?? {}
    expect([headers.authorization, headers.cookie, headers['x-figma-token']]).toEqual([undefined, undefined, undefined])

    expect(await download(`${cdnBase}/text`, 100, true)).toEqual({ reason: 'not a PNG, JPEG, GIF or WebP' })
    expect(await download(`${cdnBase}/nothing`, 100, true)).toEqual({ reason: 'Figma’s storage answered 403' })
    expect(await download(`${cdnBase}/big`, 4999, true)).toEqual({ reason: `larger than ${4999 / 1024 / 1024} MB` })
    expect(await download(null, 100, true)).toEqual({ reason: 'Figma gave no URL' })
    expect(await download('not a url', 100, true)).toEqual({ reason: 'not a URL' })

    const before = cdnSeen.length
    expect(await download(`${cdnBase}/img/a`, 100)).toEqual({ reason: 'not an https URL' })
    expect(cdnSeen.length).toBe(before)

    expect(await download(`${cdnBase}/hop/2`, 100, true)).toMatchObject({ extension: 'png' })
    expect(await download(`${cdnBase}/hop/3`, 100, true)).toEqual({ reason: 'more than 3 redirects' })
    expect(await download(`${cdnBase}/to-file`, 100, true)).toEqual({ reason: 'redirected to a URL that is not https' })

    expect((await readCapped(new Response(new Uint8Array(10)), 10)).byteLength).toBe(10)
    await expect(readCapped(new Response(new Uint8Array(11)), 10)).rejects.toThrow('too large')
    expect(isTimeout(new DOMException('late', 'TimeoutError'))).toBe(true)
    expect(isTimeout(new TypeError('fetch failed'))).toBe(false)
  })
})

describe('parseFigmaLink and redact', () => {
  it('parses file, design, branch and node-id URLs, rejects unsafe/invalid links, and redacts tokens', () => {
    expect(parseFigmaLink('https://www.figma.com/design/AbC123xyz/My-file')).toEqual({ key: 'AbC123xyz' })
    expect(parseFigmaLink('https://figma.com/file/AbC123xyz/My-file?t=1')).toEqual({ key: 'AbC123xyz' })
    expect(parseFigmaLink('https://www.figma.com/design/AbC123/branch/Br4nch/My-file')).toEqual({ key: 'Br4nch' })
    expect(parseFigmaLink('https://www.figma.com/design/AbC123/My-file?node-id=12-34&t=x')).toEqual({
      key: 'AbC123',
      nodeId: '12:34',
    })
    expect(parseFigmaLink('https://www.figma.com/design/AbC123/F?node-id=I1-2%3B3-4')).toEqual({
      key: 'AbC123',
      nodeId: 'I1:2;3:4',
    })
    for (const bad of [
      'https://evil.example/design/AbC123/F',
      'https://www.figma.com.evil.example/design/AbC123/F',
      'http://www.figma.com/design/AbC123/F',
      'https://www.figma.com/board/AbC123/F',
      'https://www.figma.com/design/',
      'https://www.figma.com/design/Ab..C/F',
      'https://www.figma.com/design/AbC123/F?node-id=1-2/../x',
      'not a link',
    ])
      expect(parseFigmaLink(bad)).toHaveProperty('error')

    expect(redact(`a ${TOKEN} b ${TOKEN}`, TOKEN)).toBe('a [FIGMA_TOKEN] b [FIGMA_TOKEN]')
    expect(redact('old figd_Another-Token_123 here', TOKEN)).toBe('old [FIGMA_TOKEN] here')
  })
})

describe('record', () => {
  it('fetches file/images/renders with token isolation, writes assets safely, records failures and strips secrets', async () => {
    const out = nextOut()
    const summary = await run(out)

    const paths = apiSeen.map((s) => new URL(s.url, 'http://stub'))
    expect(paths.map((u) => u.pathname)).toEqual(['/v1/files/KEY123', '/v1/files/KEY123/images', '/v1/images/KEY123'])
    expect(paths[0]?.searchParams.get('geometry')).toBe('paths')
    expect(paths[0]?.searchParams.has('ids')).toBe(false)
    expect(Object.fromEntries(paths[2]?.searchParams ?? [])).toEqual({
      ids: '1:2,1:5',
      format: 'png',
      scale: '1',
      use_absolute_bounds: 'true',
    })
    for (const s of apiSeen) {
      expect(s.headers['x-figma-token']).toBe(TOKEN)
      expect(s.url).not.toContain(TOKEN)
    }
    expect(cdnSeen.length).toBeGreaterThan(0)
    for (const s of cdnSeen) {
      expect(s.url).not.toContain(TOKEN)
      expect(JSON.stringify(s.headers)).not.toContain(TOKEN)
      expect(s.headers['x-figma-token']).toBeUndefined()
      expect(s.headers.authorization).toBeUndefined()
    }

    expect(readFileSync(join(out, 'images', `${REF_A}.png`))).toEqual(Buffer.from(PNG))
    expect(readFileSync(join(out, 'images', `${REF_B}.jpg`))).toEqual(Buffer.from(JPEG))
    expect(readFileSync(join(out, 'figma', '1-2.png'))).toEqual(Buffer.from(PNG))
    expect(readFileSync(join(out, 'figma', '1-5.png'))).toEqual(Buffer.from(PNG))
    const saved = allText(out)
    expect(saved).not.toContain(TOKEN)
    expect(saved).not.toContain(cdnBase)
    const file = JSON.parse(readFileSync(join(out, 'file.json'), 'utf8'))
    expect(file.thumbnailUrl).toBeUndefined()
    expect(file.recording.imageHosts).toEqual([cdnHost])
    expect(file.recording.renderHosts).toEqual([cdnHost])
    expect(file.recording.failedImages).toEqual([
      { imageRef: REF_C, reason: 'Figma’s storage answered 404' },
      { imageRef: '../escape', reason: 'not a name the recording can save' },
      { imageRef: '__proto__', reason: 'not a name the recording can save' },
    ])
    expect(summary).toMatchObject({ kind: 'file', images: 2, failedImages: 3, renders: 2 })
    expect(existsSync(join(rootDir, 'escape'))).toBe(false)
    expect(Object.prototype).not.toHaveProperty('imageRef')
  })

  it('handles top-level image maps, non-https/null URLs, and single-node link recording beside full recordings', async () => {
    apiOverrides = {
      images: () => ({ status: 200, body: JSON.stringify({ images: { [REF_A]: `${cdnBase}/img/a` } }) }),
    }
    const topOut = nextOut()
    await run(topOut)
    expect(readdirSync(join(topOut, 'images'))).toEqual([`${REF_A}.png`])

    apiOverrides = {
      images: () => ({ status: 200, body: JSON.stringify({ meta: { images: { [REF_A]: null } } }) }),
      render: () => ({
        status: 200,
        body: JSON.stringify({ err: null, images: { '1:2': null, '1:5': `${cdnBase}/missing` } }),
      }),
    }
    const httpsOut = nextOut()
    await record({ apiBase, token: TOKEN, key: 'KEY123', outDir: httpsOut })
    const httpsFile = JSON.parse(readFileSync(join(httpsOut, 'file.json'), 'utf8'))
    expect(httpsFile.recording.failedImages).toEqual([{ imageRef: REF_A, reason: 'Figma gave no URL' }])
    expect(httpsFile.recording.failedRenders).toEqual([
      { id: '1:2', name: 'Angular', reason: 'Figma gave no URL' },
      { id: '1:5', name: 'Card', reason: 'not an https URL' },
    ])

    apiOverrides = {}
    apiSeen = []
    const nodeOut = nextOut()
    mkdirSync(nodeOut)
    writeFileSync(join(nodeOut, 'file.json'), 'earlier')
    const nodeSummary = await run(nodeOut, '1:5')
    expect(apiSeen).toHaveLength(1)
    expect(new URL(apiSeen[0]?.url ?? '', 'http://stub').searchParams.get('ids')).toBe('1:5')
    expect(nodeSummary).toEqual({ kind: 'node', pageReturned: true })
    expect(readFileSync(join(nodeOut, 'file.json'), 'utf8')).toBe('earlier')
    expect(allText(nodeOut)).not.toContain(TOKEN)

    await run(nodeOut)
    expect(JSON.parse(readFileSync(join(nodeOut, 'node-link.json'), 'utf8')).recording.nodeId).toBe('1:5')
    expect(existsSync(`${nodeOut}.partial`)).toBe(false)
  })

  it('redacts tokens on API errors, reports 429 retry info, refuses API redirects and non-design files', async () => {
    const out = nextOut()
    mkdirSync(out)
    writeFileSync(join(out, 'file.json'), 'earlier')
    apiOverrides = {
      file: () => ({ status: 403, body: JSON.stringify({ status: 403, err: `Invalid token ${TOKEN}` }) }),
    }
    const err403 = (await run(out).catch((e: Error) => e)) as Error
    expect(err403.message).toContain('403')
    expect(err403.message).toContain('Invalid token [FIGMA_TOKEN]')
    expect(err403.message).not.toContain(TOKEN)
    expect(readFileSync(join(out, 'file.json'), 'utf8')).toBe('earlier')
    expect(apiSeen).toHaveLength(1)

    const plainToken = 'plain-token-0123456789abcdef'
    apiOverrides = {
      file: () => ({ status: 400, body: JSON.stringify({ status: 400, err: `${'x'.repeat(190)}${plainToken}` }) }),
    }
    const err400 = (await record({ apiBase, token: plainToken, key: 'KEY123', outDir: nextOut() }).catch(
      (e: Error) => e,
    )) as Error
    expect(err400.message).toContain('400')
    expect(err400.message).not.toContain(plainToken.slice(0, 10))

    apiSeen = []
    apiOverrides = {
      file: () => ({ status: 429, body: '{}', headers: { 'retry-after': '120', 'x-figma-rate-limit-type': 'low' } }),
    }
    const err429 = (await run(nextOut()).catch((e: Error) => e)) as Error
    expect(err429.message).toContain('429')
    expect(err429.message).toContain('120 s')
    expect(err429.message).toContain('View and Collab')
    expect(apiSeen).toHaveLength(1)

    cdnSeen = []
    apiOverrides = { file: () => ({ status: 302, body: '', headers: { location: `${cdnBase}/elsewhere` } }) }
    await expect(run(nextOut())).rejects.toThrow()
    expect(cdnSeen).toHaveLength(0)

    apiOverrides = { file: () => ({ status: 200, body: JSON.stringify({ ...figmaFile(), editorType: 'figjam' }) }) }
    await expect(run(nextOut())).rejects.toThrow('not a Figma design file')
  })
})

describe('main', () => {
  it('enforces FIGMA_TOKEN presence, rejects CRLF tokens, scrubs env token, and refuses disabled TLS checks', async () => {
    const missing: string[] = []
    expect(await main(['https://www.figma.com/design/AbC123/F'], {}, (l) => missing.push(l))).toBe(1)
    expect(missing.join('\n')).toContain('FIGMA_TOKEN')

    const badHeader: string[] = []
    expect(
      await main(['https://www.figma.com/design/AbC123/F'], { FIGMA_TOKEN: 'bad token\r\nX-Other: 1' }, (l) =>
        badHeader.push(l),
      ),
    ).toBe(1)
    expect(badHeader.join('\n')).not.toContain('bad token')

    const env: Record<string, string | undefined> = { FIGMA_TOKEN: TOKEN }
    const scrubbed: string[] = []
    expect(await main(['https://evil.example/design/AbC123/F'], env, (l) => scrubbed.push(l))).toBe(1)
    expect(env.FIGMA_TOKEN).toBeUndefined()
    expect(scrubbed.join('\n')).not.toContain(TOKEN)

    const tls: string[] = []
    expect(
      await main(
        ['https://www.figma.com/design/AbC123/F'],
        { FIGMA_TOKEN: TOKEN, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
        (l) => tls.push(l),
      ),
    ).toBe(1)
    expect(tls.join('\n')).toContain('NODE_TLS_REJECT_UNAUTHORIZED')
  })
})
