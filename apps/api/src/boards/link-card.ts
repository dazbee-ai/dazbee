// A link card's reading of a web page: its share title and site name, and its share picture saved as a brand asset
// the brand library leaves out, all fetched through the safe fetch. A page that can't be read still makes a card,
// named by its host.
import type { Db } from '@dazbee/db'
import {
  LINK_PICTURE_TAG,
  type LinkCard,
  MAX_LINK_SITE,
  MAX_LINK_TITLE,
  MAX_UPLOAD_BYTES,
  MAX_URL_LENGTH,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { InvalidUpload } from '../assets/assets.ts'
import { addingFromOutside, AddingFromUrlBusy, recordFetched } from '../assets/from-url.ts'
import { SvgBusy } from '../assets/svg-assets.ts'
import { readSitePage } from '../brand-kits/site-page.ts'
import { FetchRefused, safeFetch, type SafeFetchSettings } from '../fetch/safe-fetch.ts'

/** The largest page read for a card. */
const MAX_PAGE_BYTES = 2 * 1024 * 1024
/** How long the page and its picture may each take to come. */
const LINK_FETCH_MS = 8_000

/** A link the safe fetch would take: an https or http link. */
export class NotALink extends Error {
  constructor() {
    super('A link card needs a web address that starts with https:// or http://')
  }
}

/**
 * The card of the page at `link`: its share title (else its title, else its host), its site name (else its host),
 * and its share picture saved as an asset tagged `LINK_PICTURE_TAG`, or null when it has none or it can't be saved.
 * It throws `NotALink` for anything but an http or https link.
 */
export async function readLinkCard(
  db: Db,
  storage: Storage,
  outside: SafeFetchSettings,
  workspaceId: string,
  brandId: string,
  link: string,
): Promise<LinkCard> {
  const url = withScheme(link)
  const host = url.hostname.replace(/^www\./, '')
  const card: LinkCard = { url: url.href, title: host, site: host.slice(0, MAX_LINK_SITE), assetId: null }
  let page
  try {
    const file = await safeFetch(url.href, { maxBytes: MAX_PAGE_BYTES, timeoutMs: LINK_FETCH_MS }, outside)
    const mime = file.contentType?.split(';')[0]?.trim().toLowerCase() ?? ''
    if (mime && mime !== 'text/html' && mime !== 'application/xhtml+xml') return card
    page = readSitePage(new TextDecoder().decode(file.bytes), new URL(file.url))
  } catch (e) {
    if (e instanceof FetchRefused) return card
    throw e
  }
  card.title = (page.shareTitle ?? (page.title.trim() || host)).slice(0, MAX_LINK_TITLE)
  if (page.siteName) card.site = page.siteName.slice(0, MAX_LINK_SITE)
  if (page.shareImage)
    card.assetId = await savePicture(db, storage, outside, workspaceId, brandId, page.shareImage, card.title)
  return card
}

/** The link with https:// before it when it names no scheme; it throws `NotALink` for one that isn't http or https. */
function withScheme(link: string): URL {
  const trimmed = link.trim()
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    throw new NotALink()
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new NotALink()
  if (url.href.length > MAX_URL_LENGTH) throw new NotALink()
  return url
}

/** The asset of the page's share picture, or null when it can't be fetched or isn't a picture Dazbee takes. */
async function savePicture(
  db: Db,
  storage: Storage,
  outside: SafeFetchSettings,
  workspaceId: string,
  brandId: string,
  link: string,
  name: string,
): Promise<string | null> {
  try {
    return await addingFromOutside(async () => {
      const file = await safeFetch(link, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: LINK_FETCH_MS }, outside)
      const asset = await recordFetched(db, storage, workspaceId, brandId, file, {
        name: name.slice(0, 120),
        tags: [],
        initialTags: [LINK_PICTURE_TAG],
      })
      return asset.id
    })
  } catch (e) {
    // A card without its picture is still a card.
    if (
      e instanceof FetchRefused ||
      e instanceof InvalidUpload ||
      e instanceof AddingFromUrlBusy ||
      e instanceof SvgBusy
    )
      return null
    throw e
  }
}
