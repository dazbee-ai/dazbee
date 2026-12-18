// SSRF, redirect, size/zip-bomb, encoding, and timeout invariants for safeFetch (shared local server).
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { pngHeader } from '@dazbee/svg/test-pictures'

import { safeFetch } from './safe-fetch.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from './test-sites.ts'

const LIMITS = { maxBytes: 1024 * 1024, timeoutMs: 5_000 }

let sites: TestSites

beforeAll(async () => {
  sites = await testSites()
})
beforeEach(() => {
  sites.reset()
})
afterAll(() => sites.close())

const fetchFrom = (link: string, limits: Partial<typeof LIMITS> = {}) =>
  safeFetch(link, { ...LIMITS, ...limits }, sites.settings)

async function refusalOf(link: string, limits: Partial<typeof LIMITS> = {}): Promise<string> {
  try {
    await fetchFrom(link, limits)
  } catch (error) {
    return (error as Error).message
  }
  throw new Error(`${link} was fetched`)
}

function redirect(host: string, path: string, to: string, status = 302) {
  sites.resolveTo(host, [PUBLIC_ADDRESS])
  sites.serve(host, path, (_request, response) =>
    response.writeHead(status, { location: to, 'set-cookie': 'session=secret' }).end(),
  )
}

describe('safeFetch', () => {
  it('fetches public IPv4/IPv6 sites and pins the resolved address against DNS rebinding', async () => {
    const bytes = pngHeader(3, 3)
    sites.resolveTo('images.test', [PUBLIC_ADDRESS])
    sites.serve('images.test', '/shoe.png', (_req, res) =>
      res.writeHead(200, { 'content-type': 'image/png' }).end(bytes),
    )
    expect(await fetchFrom('https://images.test/shoe.png')).toEqual({
      bytes,
      contentType: 'image/png',
      url: 'https://images.test/shoe.png',
    })
    expect(sites.connected).toEqual([PUBLIC_ADDRESS])

    sites.reset()
    sites.resolveTo('shifty.test', [PUBLIC_ADDRESS], ['127.0.0.1'])
    sites.serve('shifty.test', '/a.png', (_req, res) => res.end(pngHeader(1, 1)))
    await fetchFrom('https://shifty.test/a.png')
    expect(sites.connected).toEqual([PUBLIC_ADDRESS])
    expect(sites.lookups.get('shifty.test')).toBe(1)

    sites.resolveTo('six.test', ['2606:2800:21f:cb07:6820:80da:af6b:8b2c'])
    sites.serve('six.test', '/a.png', (_req, res) => res.end(pngHeader(1, 1)))
    expect((await fetchFrom('https://six.test/a.png')).bytes).toEqual(pngHeader(1, 1))
  })

  it('blocks every private, loopback, link-local, multicast, IPv6, NAT64, and alternate-encoded SSRF target', async () => {
    const notPublic = [
      '127.0.0.1',
      '127.1.2.3',
      '0.0.0.0',
      '10.0.0.5',
      '172.31.255.1',
      '192.168.1.20',
      '169.254.169.254',
      '100.64.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.5',
      '64:ff9b::a00:5',
      '2002:a00:5::1',
    ]
    for (const address of notPublic) {
      sites.resolveTo('inside.test', [address])
      expect(await refusalOf('https://inside.test/a.png'), address).toBe(
        'Dazbee found no public website at inside.test; check the link, or ask the person for another',
      )
      const host = address.includes(':') ? `[${address}]` : address
      expect(await refusalOf(`https://${host}/a.png`), address).toMatch(
        /^Dazbee fetches only from public websites, and /,
      )
    }
    sites.resolveTo('mixed.test', [PUBLIC_ADDRESS, '10.0.0.5'])
    expect(await refusalOf('https://mixed.test/a.png')).toMatch(/^Dazbee found no public website at mixed\.test;/)

    for (const link of [
      'https://2130706433/a.png',
      'https://0x7f.1/a.png',
      'https://0177.0.0.1/a.png',
      'https://[::ffff:7f00:1]/a.png',
      'https://[0:0:0:0:0:ffff:a9fe:a9fe]/a.png',
    ]) {
      expect(await refusalOf(link), link).toMatch(
        /^Dazbee fetches only from public websites, and .* is a private or local address$/,
      )
    }
    expect(sites.connected).toEqual([])

    const resolve = vi.fn(() => Promise.resolve([{ address: '10.0.0.1', family: 4 }]))
    await expect(safeFetch('https://inside.test/a.png', LIMITS, { resolve })).rejects.toThrow(
      'Dazbee found no public website at inside.test; check the link, or ask the person for another',
    )
  })

  it('refuses non-https schemes, credentials, non-443 ports, and malformed URLs', async () => {
    expect(await refusalOf('https://user:pass@a.test/photo.png')).toBe(
      'Dazbee fetches no link with a user name or password in it',
    )
    expect(await refusalOf('https://a.test:8443/photo.png')).toBe(
      'Dazbee fetches https links only on their usual port (443)',
    )
    expect(await refusalOf('http://a.test/photo.png')).toBe('Dazbee fetches only https links; give the https link')
    expect(await refusalOf('file:///etc/passwd')).toBe('Dazbee fetches only https links; give the https link')
    expect(await refusalOf('not a link')).toBe('That is not a link')
    expect(sites.visits).toEqual([])
  })

  it('follows up to 3 redirects stripping cookies, and blocks 4th redirect, SSRF redirect, downgrade, or bad location', async () => {
    redirect('a.test', '/start', 'https://b.test/next', 301)
    redirect('b.test', '/next', '/again', 307)
    redirect('b.test', '/again', 'https://c.test/photo.jpg?size=large', 308)
    sites.resolveTo('c.test', [PUBLIC_ADDRESS])
    sites.serve('c.test', '/photo.jpg?size=large', (_req, res) => res.end(pngHeader(2, 2)))
    const fetched = await fetchFrom('https://a.test/start')
    expect(fetched.url).toBe('https://c.test/photo.jpg?size=large')
    for (const { headers } of sites.visits) {
      expect(headers.cookie).toBeUndefined()
      expect(headers.authorization).toBeUndefined()
    }

    sites.reset()
    redirect('a.test', '/1', 'https://a.test/2')
    redirect('a.test', '/2', 'https://a.test/3')
    redirect('a.test', '/3', 'https://a.test/4')
    redirect('a.test', '/4', 'https://a.test/5')
    expect(await refusalOf('https://a.test/1')).toBe(
      'The link redirects more than 3 times; give the link of the file itself',
    )

    redirect('a.test', '/to-meta', 'https://169.254.169.254/latest/meta-data/')
    expect(await refusalOf('https://a.test/to-meta')).toMatch(/169\.254\.169\.254 is a private or local address$/)
    redirect('a.test', '/plain', 'http://a.test/photo.png')
    expect(await refusalOf('https://a.test/plain')).toBe('Dazbee fetches only https links; give the https link')
    sites.serve('a.test', '/nowhere', (_req, res) => res.writeHead(302).end())
    expect(await refusalOf('https://a.test/nowhere')).toBe(
      'a.test redirected without saying where; ask for another link',
    )
    redirect('a.test', '/odd', 'https://[nope/')
    expect(await refusalOf('https://a.test/odd')).toBe('That is not a link')
  })

  it('reports HTTP error statuses, unresolvable hosts, and dropped sockets cleanly', async () => {
    sites.resolveTo('a.test', [PUBLIC_ADDRESS])
    for (const [status, pattern] of [
      [403, /refused to give Dazbee this file \(403\)/],
      [404, /Nothing is at that link on a\.test \(404\)/],
      [429, /turning requests away for now \(429\)/],
      [503, /failed to answer \(503\)/],
      [418, /answered 418 instead of the file/],
    ] as const) {
      sites.serve('a.test', `/s${status}`, (_req, res) => res.writeHead(status).end('no'))
      expect(await refusalOf(`https://a.test/s${status}`)).toMatch(pattern)
      await expect(fetchFrom(`https://a.test/s${status}`)).rejects.toMatchObject({ status })
    }
    expect(await refusalOf('https://nowhere.test/a.png')).toMatch(/^Dazbee found no public website at nowhere\.test;/)
    sites.resolveTo('closed.test', [PUBLIC_ADDRESS])
    sites.serve('closed.test', '/a.png', (req) => req.socket.destroy())
    expect(await refusalOf('https://closed.test/a.png')).toMatch(/^closed\.test could not be reached;/)
  })

  it('enforces timeouts on silent, dripping, and slow-redirecting servers and closes sockets', async () => {
    sites.resolveTo('slow.test', [PUBLIC_ADDRESS])
    sites.serve('slow.test', '/silent.png', () => {})
    sites.serve('slow.test', '/dripping.png', (_req, res) => {
      res.writeHead(200)
      res.write('a')
    })
    for (const path of ['/silent.png', '/dripping.png']) {
      expect(await refusalOf(`https://slow.test${path}`, { timeoutMs: 120 })).toMatch(/^slow\.test took more than/)
      await vi.waitFor(() => expect(sites.openConnections()).toBe(0))
    }
    for (const n of [1, 2, 3]) {
      sites.serve('slow.test', `/${n}`, (_req, res) =>
        setTimeout(() => res.writeHead(302, { location: `/${n + 1}` }).end(), 70),
      )
    }
    sites.serve('slow.test', '/4', (_req, res) => res.end(pngHeader(1, 1)))
    expect(await refusalOf('https://slow.test/1', { timeoutMs: 120 })).toMatch(/^slow\.test took more than/)
  })

  it('enforces maxBytes on Content-Length, streaming bodies, and compressed zip bombs, and decodes gzip/deflate/br', async () => {
    sites.resolveTo('big.test', [PUBLIC_ADDRESS])
    const tooBig = 'The file at that link is larger than 1 MB, the most Dazbee takes; ask for a smaller one'
    sites.serve('big.test', '/said.png', (_req, res) =>
      res.writeHead(200, { 'content-length': String(2 * 1024 * 1024) }).end(),
    )
    expect(await refusalOf('https://big.test/said.png')).toBe(tooBig)

    let sent = 0
    sites.serve('big.test', '/endless.png', (_req, res) => {
      const more = () => {
        while (sent < 64 * 1024 * 1024 && res.write(Buffer.alloc(64 * 1024))) sent += 64 * 1024
      }
      res.on('drain', more)
      more()
    })
    expect(await refusalOf('https://big.test/endless.png')).toBe(tooBig)
    expect(sent).toBeLessThan(16 * 1024 * 1024)

    const bomb = gzipSync(Buffer.alloc(16 * 1024 * 1024))
    sites.serve('big.test', '/bomb.svg', (_req, res) => res.writeHead(200, { 'content-encoding': 'gzip' }).end(bomb))
    expect(await refusalOf('https://big.test/bomb.svg')).toBe(tooBig)

    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    )
    for (const [encoding, compress] of [
      ['gzip', gzipSync],
      ['deflate', deflateSync],
      ['br', brotliCompressSync],
    ] as const) {
      sites.serve('big.test', `/logo-${encoding}.svg`, (_req, res) =>
        res.writeHead(200, { 'content-encoding': encoding, 'content-type': 'image/svg+xml' }).end(compress(svg)),
      )
      expect((await fetchFrom(`https://big.test/logo-${encoding}.svg`)).bytes).toEqual(new Uint8Array(svg))
    }

    sites.serve('big.test', '/zstd.png', (_req, res) => res.writeHead(200, { 'content-encoding': 'zstd' }).end('????'))
    expect(await refusalOf('https://big.test/zstd.png')).toContain('an encoding Dazbee can’t read (zstd)')
    sites.serve('big.test', '/broken.png', (_req, res) =>
      res.writeHead(200, { 'content-encoding': 'gzip' }).end('nope'),
    )
    expect(await refusalOf('https://big.test/broken.png')).toContain('could not be read')
  })
})
