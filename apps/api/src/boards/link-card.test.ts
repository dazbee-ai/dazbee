// Reading a web page for a Board link card, through the route, against Postgres and storage from Docker Compose and
// stand-in sites for the outside.
import { afterAll, describe, expect, it } from 'vitest'

import { AssetSummary, LinkCard, UploadTicket } from '@dazbee/schema'

import { createApp } from '../app.ts'
import { PUBLIC_ADDRESS, testSites } from '../fetch/test-sites.ts'
import { sessionOfRequest } from '../sign-in/session.ts'
import { authorization, brand, db, run, sessionSecret, storage, syncSecret, workspace } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'

const sites = await testSites()
const app = createApp({
  db,
  storage,
  sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
  syncSecret,
  build: 'test-build',
  outsideFetch: sites.settings,
})

afterAll(async () => {
  await sites.close()
})

/** Serves `body` at https://`host``path`, as `contentType`. */
function serve(host: string, path: string, body: Uint8Array | string, contentType: string) {
  sites.resolveTo(host, [PUBLIC_ADDRESS])
  sites.serve(host, path, (_request, response) => response.writeHead(200, { 'content-type': contentType }).end(body))
}

async function readCard(url: string) {
  const response = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/boards/link-card`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authorization('a') },
    body: JSON.stringify({ url }),
  })
  return { status: response.status, json: (await response.json()) as unknown }
}

describe('POST /brands/:brandId/boards/link-card', { timeout: 30_000 }, () => {
  it('reads a page’s share title, site name and picture, saved as an asset the library leaves out', async () => {
    serve(
      'cards.test',
      '/story',
      `<html><head><title>Plain</title><meta property="og:title" content="Summer &amp; lunches">
       <meta property="og:site_name" content="Table Stories"><meta property="og:image" content="/share.png"></head></html>`,
      'text/html',
    )
    serve('cards.test', '/share.png', png(4, 3, `${run}-card`), 'image/png')
    const { status, json } = await readCard('https://cards.test/story')
    expect(status).toBe(200)
    const card = LinkCard.parse(json)
    expect(card).toMatchObject({ url: 'https://cards.test/story', title: 'Summer & lunches', site: 'Table Stories' })
    expect(card.assetId).not.toBeNull()

    const library = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets`, {
      headers: authorization('a'),
    })
    const assets = AssetSummary.array().parse(await library.json())
    expect(assets.map((asset) => asset.id)).not.toContain(card.assetId)
  })

  it('makes a card named by its host for a page that can’t be read, and a link with no scheme is https', async () => {
    const { status, json } = await readCard('www.nowhere.test/gone')
    expect(status).toBe(200)
    expect(LinkCard.parse(json)).toEqual({
      url: 'https://www.nowhere.test/gone',
      title: 'nowhere.test',
      site: 'nowhere.test',
      assetId: null,
    })
  })

  it('refuses a link that isn’t a web address, or that runs past the longest link once it is written out', async () => {
    expect((await readCard('ftp://files.test/a')).status).toBe(400)
    expect((await readCard(`cards.test/${'é'.repeat(1000)}`)).status).toBe(400)
  })

  it('keeps an existing Brand Library asset visible, resolves post-redirect og:image, and skips non-HTML responses', async () => {
    // First upload a picture into Brand Library directly
    const bytes = png(5, 4, `${run}-existing-brand-card`)
    const hash = sha256(bytes)
    const ticketRes = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/uploads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authorization('a') },
      body: JSON.stringify({ sha256: hash, byteSize: bytes.length, contentType: 'image/png' }),
    })
    const ticket = UploadTicket.parse(await ticketRes.json())
    if (ticket.upload) await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
    const recRes = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authorization('a') },
      body: JSON.stringify({ sha256: hash, name: 'Keep in library' }),
    })
    const existing = AssetSummary.parse(await recRes.json())

    // Redirect from /go -> https://redir.test/blog/post with relative og:image pointing to same bytes
    sites.resolveTo('redir.test', [PUBLIC_ADDRESS])
    sites.serve('redir.test', '/go', (_req, res) =>
      res.writeHead(302, { location: 'https://redir.test/blog/post' }).end(),
    )
    serve(
      'redir.test',
      '/blog/post',
      '<html><head><meta property="og:title" content="Post"><meta property="og:image" content="hero.png"></head></html>',
      'text/html; charset=utf-8',
    )
    serve('redir.test', '/blog/hero.png', bytes, 'image/png')

    const { status, json } = await readCard('https://redir.test/go')
    expect(status).toBe(200)
    const card = LinkCard.parse(json)
    expect(card.assetId).toBe(existing.id)

    // Existing Brand Library asset must NOT gain LINK_PICTURE_TAG and must remain listed
    const library = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets`, {
      headers: authorization('a'),
    })
    const listed = AssetSummary.array().parse(await library.json())
    expect(listed.map((a) => a.id)).toContain(existing.id)

    // Non-HTML response falls back to host card without parsing body as HTML
    serve('cards.test', '/doc.pdf', '<title>Fake PDF</title>', 'application/pdf')
    const pdfCard = LinkCard.parse((await readCard('https://cards.test/doc.pdf')).json)
    expect(pdfCard).toEqual({
      url: 'https://cards.test/doc.pdf',
      title: 'cards.test',
      site: 'cards.test',
      assetId: null,
    })
  })
})
